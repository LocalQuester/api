import type { FastifyInstance } from 'fastify';
import { and, count, desc, eq, gte, sql, max } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { guestbookMessages } from '../db/schema.js';
import { kstDate, sessionUser } from '../common.js';
import { forbiddenNicknameFragments } from '../nickname/policy.js';
import { regionNames } from '../passport/regions.js';

const DAILY_LIMIT = 3;
const USER_DAILY_LIMIT = 9;
const COOLDOWN_MS = 30_000;
const spot = { type: 'string', pattern: '^[a-z0-9-]{1,40}$' };
const text = { type: 'string', minLength: 1, maxLength: 200 };
const color = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' };
const createBody = {
  type: 'object', additionalProperties: false, required: ['spot', 'text', 'color', 'angle', 'radius', 'height'],
  properties: { spot, text, color, angle: { type: 'number', minimum: 0, maximum: 360 }, radius: { type: 'number', minimum: 0, maximum: 5 }, height: { type: 'number', minimum: -3, maximum: 3 } },
};
const editBody = { type: 'object', additionalProperties: false, required: ['text', 'color'], properties: { text, color } };

type Create = { spot: string; text: string; color: string; angle: number; radius: number; height: number };
type Row = typeof guestbookMessages.$inferSelect;

const hasForbiddenWord = (value: string) => {
  const word = value.normalize('NFC').toLowerCase().replace(/\s/g, '');
  return forbiddenNicknameFragments.some((fragment) => word.includes(fragment));
};
const toMessage = (row: Row, userId: string) => ({
  id: row.id, text: row.text, color: row.color, angle: row.angle, radius: row.radius, height: row.height, mine: row.userId === userId,
});

export async function guestbookRoutes(app: FastifyInstance) {

  app.get<{ Querystring: { spot: string } }>('/guestbook', { schema: { querystring: { type: 'object', required: ['spot'], properties: { spot } } } }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const user = await sessionUser(request);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    if (!Object.hasOwn(regionNames, request.query.spot)) return reply.code(400).send({ error: 'invalid_spot' });
    const rows = await getDb().select().from(guestbookMessages)
      .where(eq(guestbookMessages.spot, request.query.spot))
      .orderBy(desc(guestbookMessages.createdAt)).limit(50);
    return { messages: rows.map((row) => toMessage(row, user.id)) };
  });

  app.post<{ Body: Create }>('/guestbook', { schema: { body: createBody } }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const user = await sessionUser(request);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const body = request.body;
    if (!Object.hasOwn(regionNames, body.spot)) return reply.code(400).send({ error: 'invalid_spot' });
    const message = body.text.trim();
    if (!message) return reply.code(400).send({ error: 'empty_text' });
    if (hasForbiddenWord(message)) return reply.code(400).send({ error: 'unavailable_word' });

      const result = await getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`guestbook:${user.id}`}))`);
      const now = new Date();
      const since = new Date(`${kstDate(now)}T00:00:00+09:00`);
      const [{ value, total, last }] = await tx.select({
        value: count(sql`case when ${guestbookMessages.spot} = ${body.spot} and ${gte(guestbookMessages.createdAt, since)} then 1 end`),
        total: count(sql`case when ${gte(guestbookMessages.createdAt, since)} then 1 end`), last: max(guestbookMessages.createdAt),
      }).from(guestbookMessages).where(eq(guestbookMessages.userId, user.id));
      if (value >= DAILY_LIMIT) return 'daily_limit' as const;
      if (total >= USER_DAILY_LIMIT) return 'user_daily_limit' as const;
      if (last && now.getTime() - last.getTime() < COOLDOWN_MS) return 'cooldown' as const;
      const [created] = await tx.insert(guestbookMessages).values({ ...body, text: message, userId: user.id, createdAt: now }).returning();
      return created;
    });
    if (result === 'daily_limit') return reply.code(429).send({ error: 'daily_limit', limit: DAILY_LIMIT });
    if (result === 'user_daily_limit') return reply.code(429).send({ error: 'daily_limit', limit: USER_DAILY_LIMIT });
    if (result === 'cooldown') return reply.code(429).send({ error: 'cooldown' });
      return { message: toMessage(result, user.id) };
  });

  app.patch<{ Params: { id: string }; Body: { text: string; color: string } }>('/guestbook/:id', {
    schema: { params: { type: 'object', properties: { id: { type: 'string', format: 'uuid' } } }, body: editBody },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
  const user = await sessionUser(request);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const message = request.body.text.trim();
    if (!message) return reply.code(400).send({ error: 'empty_text' });
    if (hasForbiddenWord(message)) return reply.code(400).send({ error: 'unavailable_word' });
    const [row] = await getDb().update(guestbookMessages).set({ text: message, color: request.body.color })
      .where(and(eq(guestbookMessages.id, request.params.id), eq(guestbookMessages.userId, user.id))).returning();
    if (!row) return reply.code(404).send({ error: 'not_found' });
    return { message: toMessage(row, user.id) };
  });
}