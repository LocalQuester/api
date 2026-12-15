import type { FastifyInstance } from 'fastify';
import { asc, eq, max, sql } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { passports, passportStamps } from '../db/schema.js';
import { kstDate, sessionUser } from '../common.js';
import { regionNames } from './regions.js';

const name = { type: 'string', minLength: 1, maxLength: 50 };
const body = { type: 'object', required: ['regionId', 'regionName'], additionalProperties: false, properties: { regionId: name, regionName: name } };

async function passportOf(userId: string) {
  const db = getDb();
  const [p] = await db.select().from(passports).where(eq(passports.userId, userId));
  const stamps = await db.select().from(passportStamps)
    .where(eq(passportStamps.userId, userId)).orderBy(asc(passportStamps.collectedAt));
  return {
 
    number: p ? `KR-LOCAL-${p.issuedOn.slice(0, 4)}-${p.issuedOn.slice(5).replace('-', '')}-${p.seq}` : null,
    stamps: stamps.map((s) => ({ regionId: s.regionId, regionName: s.regionName, collectedAt: s.collectedAt.toISOString() })),
  };
}

export async function passportRoutes(app: FastifyInstance) {

  app.get('/passport', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const user = await sessionUser(request);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    return passportOf(user.id);
  });

  app.post<{ Body: { regionId: string; regionName: string } }>('/passport/stamps', { schema: { body } }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const user = await sessionUser(request);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const regionId = request.body.regionId.trim();
    if (!Object.hasOwn(regionNames, regionId)) return reply.code(400).send({ error: 'invalid_region' });
    const regionName = regionNames[regionId];

    await getDb().transaction(async (tx) => {
      await tx.insert(passportStamps).values({ userId: user.id, regionId, regionName }).onConflictDoNothing();
      const today = kstDate(new Date());
      
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'passport:' + today}))`);
      const [{ last }] = await tx.select({ last: max(passports.seq) }).from(passports).where(eq(passports.issuedOn, today));
      await tx.insert(passports).values({ userId: user.id, issuedOn: today, seq: (last ?? 0) + 1 }).onConflictDoNothing();
    });
    return passportOf(user.id);
  });
}