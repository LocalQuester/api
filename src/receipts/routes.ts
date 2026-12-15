import type { FastifyInstance } from 'fastify';
import { asc, eq } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { receiptStamps } from '../db/schema.js';
import { kstDate, sessionUser } from '../common.js';
import { readReceipt } from './clova.js';

const provinces: Record<string, string[]> = {
  서울: ['서울'], 부산: ['부산'], 대구: ['대구'], 인천: ['인천'], 광주: ['광주'], 대전: ['대전'], 울산: ['울산'], 세종: ['세종'],
  경기: ['경기'], 강원: ['강원'], 충북: ['충청북도', '충북'], 충남: ['충청남도', '충남'], 전북: ['전라북도', '전북'],
  전남: ['전라남도', '전남'], 경북: ['경상북도', '경북'], 경남: ['경상남도', '경남'], 제주: ['제주'],
};

export function inRegion(address: string, region: string) {
  const [province, name] = region.includes(' ') ? region.split(/\s+/, 2) : [null, region];
  return address.split(/[\s,()]+/).includes(name) && (!province || !!provinces[province]?.some((p) => address.includes(p)));
}

const querystring = { type: 'object', properties: { region: { type: 'string', maxLength: 500 } } };

export async function receiptRoutes(app: FastifyInstance) {
  app.post<{ Querystring: { region?: string } }>('/receipts/scan', { schema: { querystring } }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');

    const user = await sessionUser(request);
    if (!user) return reply.code(401).send({ ok: false, reason: 'unauthorized' });

    const file = await request.file();
    if (!file) return reply.code(400).send({ ok: false, reason: 'invalid-image' });
    const image = await file.toBuffer();
    const format = image.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'jpg'
      : image.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'png' : null;
    if (!format) return reply.code(400).send({ ok: false, reason: 'invalid-image' });

    const receipt = await readReceipt(image, format).catch(() => null);
    if (!receipt?.bizNum || !receipt.paidAt) return reply.code(422).send({ ok: false, reason: 'unreadable' });
    const regions = request.query.region?.split(',').map((r) => r.trim()).filter(Boolean) ?? [];
    const region = regions.find((r) => r.length <= 50 && inRegion(receipt.address ?? '', r));
    if (regions.length && !region) return reply.code(422).send({ ok: false, reason: 'out-of-region' });

    const [row] = await getDb().insert(receiptStamps).values({
      userId: user.id, storeName: receipt.storeName, bizNum: receipt.bizNum,
      paidAt: receipt.paidAt, address: receipt.address, region: region || null,
    }).onConflictDoNothing().returning({ id: receiptStamps.id, createdAt: receiptStamps.createdAt });
    if (!row) return reply.code(409).send({ ok: false, reason: 'duplicate' });

    return {
      ok: true,
      stamp: { id: row.id, region: region ?? '', date: kstDate(row.createdAt) },
      ...receipt,
    };
  });

  app.get('/stamps', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const user = await sessionUser(request);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const rows = await getDb().select({ id: receiptStamps.id, region: receiptStamps.region, createdAt: receiptStamps.createdAt })
      .from(receiptStamps).where(eq(receiptStamps.userId, user.id)).orderBy(asc(receiptStamps.createdAt));
    return { stamps: rows.map((r) => ({ id: r.id, region: r.region ?? '', date: kstDate(r.createdAt) })) };
  });
}