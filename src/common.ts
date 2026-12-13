import type { FastifyRequest } from 'fastify';
import { getSessionUser } from './auth/store.js';

export async function sessionUser(request: FastifyRequest) {
  const header = request.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
  return token ? getSessionUser(token) : null;
}

export function kstDate(date: Date) {
  return new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}