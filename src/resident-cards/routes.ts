import type { FastifyInstance } from 'fastify';
import { and, asc, count, eq } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { receiptStamps, residentCards } from '../db/schema.js';
import { kstDate, sessionUser } from '../common.js';

const STAMP_GOAL = 10;
const name = { type: 'string', minLength: 1, maxLength: 50 };
const body = { type: 'object', required: ['regionId', 'region'], additionalProperties: false, properties: { regionId: name, region: name } };

export async function residentCardRoutes(app: FastifyInstance) {

  app.get('/resident-cards', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const user = await sessionUser(request);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const rows = await getDb().select().from(residentCards)
      .where(eq(residentCards.userId, user.id)).orderBy(asc(residentCards.issuedAt));
    return { cards: rows.map((c) => ({ regionId: c.regionId, region: c.region, issuedAt: kstDate(c.issuedAt) })) };
  });

  app.post<{ Body: { regionId: string; region: string } }>('/resident-cards', { schema: { body } }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const user = await sessionUser(request);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const regionId = request.body.regionId.trim();
    const region = request.body.region.trim();
    if (!regionId || !region) return reply.code(400).send({ error: 'invalid_region' });

    const db = getDb();
    const [{ value: stamps }] = await db.select({ value: count() }).from(receiptStamps)
      .where(and(eq(receiptStamps.userId, user.id), eq(receiptStamps.region, region)));
    if (stamps < STAMP_GOAL) return reply.code(403).send({ error: 'not_enough_stamps', stamps });

    await db.insert(residentCards).values({ userId: user.id, regionId, region }).onConflictDoNothing();
    const [card] = await db.select().from(residentCards)
      .where(and(eq(residentCards.userId, user.id), eq(residentCards.region, region)));
    return { card: { regionId: card.regionId, region: card.region, issuedAt: kstDate(card.issuedAt) } };
  });
}