import type { FastifyInstance, FastifyRequest } from 'fastify';
import { asc, eq } from 'drizzle-orm';
import { getSessionUser } from '../auth/store.js';
import { getDb } from '../db/client.js';
import { receiptStamps } from '../db/schema.js';
import { readReceipt } from './clova.js';

// Bearer 토큰으로 로그인한 사용자 찾기
async function sessionUser(request: FastifyRequest) {
  const header = request.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
  return token ? getSessionUser(token) : null;
}

// 한국 날짜 'YYYY-MM-DD' (UTC에 9시간을 더해서 날짜만 자른다)
function kstDate(date: Date) {
  return new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export async function receiptRoutes(app: FastifyInstance) {
  app.post<{ Querystring: { region?: string } }>('/receipts/scan', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    // 1) 로그인 확인 (닉네임 api와 같은 방식)
    const user = await sessionUser(request);
    if (!user) return reply.code(401).send({ ok: false, reason: 'unauthorized' });

    // 2) 사진 받기
    const file = await request.file();
    if (!file) return reply.code(400).send({ ok: false, reason: 'invalid-image' });
    const image = await file.toBuffer();

    // 3) OCR. 사업자번호·결제 일시를 못 읽으면 실패
    const receipt = await readReceipt(image, file.mimetype === 'image/png' ? 'png' : 'jpg').catch(() => null);
    if (!receipt?.bizNum || !receipt.paidAt) return reply.code(422).send({ ok: false, reason: 'unreadable' });
    const region = request.query.region?.trim();
    if (region && !receipt.address?.includes(region)) return reply.code(422).send({ ok: false, reason: 'out-of-region' });
    
    // 4) 저장. 같은 영수증이 이미 있으면 중복
    const [row] = await getDb().insert(receiptStamps).values({
      userId: user.id, storeName: receipt.storeName, bizNum: receipt.bizNum,
      paidAt: receipt.paidAt, address: receipt.address, region: region || null,
    }).onConflictDoNothing().returning({ id: receiptStamps.id, createdAt: receiptStamps.createdAt });
    if (!row) return reply.code(409).send({ ok: false, reason: 'duplicate' });

    // 5) 웹이 기다리는 모양으로 응답 (지역 시·군은 웹이 주소에서 읽는다)
    return {
      ok: true,
      stamp: { id: row.id, region: region ?? '', date: kstDate(row.createdAt) },
      ...receipt,
    };
  });
  // 내 스탬프 목록 (오래된 것부터)
  app.get('/stamps', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const user = await sessionUser(request);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const rows = await getDb().select({ id: receiptStamps.id, region: receiptStamps.region, createdAt: receiptStamps.createdAt })
      .from(receiptStamps).where(eq(receiptStamps.userId, user.id)).orderBy(asc(receiptStamps.createdAt));
    return { stamps: rows.map((r) => ({ id: r.id, region: r.region ?? '', date: kstDate(r.createdAt) })) };
  });
}