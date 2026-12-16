import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { users } from '../db/schema.js';
import { sessionUser } from '../common.js';
import { normalizeNickname, validateNickname } from '../nickname/validation.js';

const avatarPattern = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/;
const signatures = { jpeg: [0xff, 0xd8, 0xff], png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] };

function validAvatar(value: string) {
  const match = avatarPattern.exec(value);
  if (!match) return false;
  const bytes = Buffer.from(match[2], 'base64');
  return bytes.length <= 200 * 1024 && signatures[match[1] as 'jpeg' | 'png'].every((byte, index) => bytes[index] === byte);
}

function isUniqueViolation(error: unknown) {
  const code = (error as { code?: string; cause?: { code?: string } } | null);
  return code?.code === '23505' || code?.cause?.code === '23505';
}

export async function memberRoutes(app: FastifyInstance) {
  app.patch<{ Body: { nickname?: string; avatarUrl?: string } }>('/members/me', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: { not: {} },
        minProperties: 1,
        properties: { nickname: { type: 'string' }, avatarUrl: { type: 'string', maxLength: 300000 } },
      },
    },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const user = await sessionUser(request);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });

    const { nickname, avatarUrl } = request.body;
    const changes: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (nickname !== undefined) {
      const validation = validateNickname(nickname);
      if (validation !== 'valid') return reply.code(400).send({ error: 'invalid_nickname', reason: validation });
      changes.nickname = normalizeNickname(nickname);
    }
    if (avatarUrl !== undefined) {
      if (!validAvatar(avatarUrl)) return reply.code(400).send({ error: 'invalid_avatar' });
      changes.avatarUrl = avatarUrl;
    }
    try {
      const rows = await getDb().update(users).set(changes).where(eq(users.id, user.id))
        .returning({ id: users.id, displayName: users.displayName, nickname: users.nickname, avatarUrl: users.avatarUrl });
      return { user: rows[0] };
    } catch (error) {
      if (isUniqueViolation(error)) return reply.code(409).send({ error: 'nickname_taken' });
      throw error;
    }
  });
}
