import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { Client } from 'pg';
import { buildApp } from '../src/app.js';
import { hashToken } from '../src/auth/store.js';
import { closeDb } from '../src/db/client.js';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const originalUrl = process.env.DATABASE_URL;
const databaseName = `lq_members_verify_${randomBytes(6).toString('hex')}`;
const temporaryUrl = new URL(originalUrl);
temporaryUrl.pathname = `/${databaseName}`;
const admin = new Client({ connectionString: originalUrl });
const client = new Client({ connectionString: temporaryUrl.toString() });
const app = buildApp();
let created = false;
await admin.connect();
try {
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  created = true;
  await client.connect();
  const migrations = (await readdir(new URL('../drizzle/', import.meta.url))).filter((name) => name.endsWith('.sql')).sort();
  for (const name of migrations) {
    const sql = await readFile(new URL(`../drizzle/${name}`, import.meta.url), 'utf8');
    for (const statement of sql.split('--> statement-breakpoint')) if (statement.trim()) await client.query(statement);
  }
  for (const token of ['token-a', 'token-b']) {
    const userId = (await client.query("INSERT INTO users (display_name) VALUES ('provider name') RETURNING id")).rows[0].id;
    await client.query("INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, '2999-01-01')", [userId, hashToken(token)]);
  }
  process.env.DATABASE_URL = temporaryUrl.toString();
  const auth = (token: string) => ({ authorization: `Bearer ${token}` });
  const patch = (token: string, payload: object) => app.inject({ method: 'PATCH', url: '/members/me', headers: auth(token), payload });
  const me = async (token: string) => (await app.inject({ url: '/auth/me', headers: auth(token) })).json().user;
  const dataUrl = (type: string, bytes: Buffer) => `data:image/${type};base64,${bytes.toString('base64')}`;
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);

  const saved = await patch('token-a', { nickname: '가나다' });
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.headers['cache-control'], 'no-store');
  assert.equal(saved.json().user.nickname, '가나다');
  assert.equal(saved.json().user.displayName, 'provider name');
  assert.equal((await me('token-a')).nickname, '가나다');

  assert.equal((await patch('token-a', { nickname: '가나다' })).statusCode, 200);
  const taken = await patch('token-b', { nickname: '가나다' });
  assert.equal(taken.statusCode, 409);
  assert.deepEqual(taken.json(), { error: 'nickname_taken' });

  const forbidden = await patch('token-b', { nickname: '운영자' });
  assert.equal(forbidden.statusCode, 400);
  assert.deepEqual(forbidden.json(), { error: 'invalid_nickname', reason: 'unavailable-word' });
  const short = await patch('token-b', { nickname: '가' });
  assert.equal(short.statusCode, 400);
  assert.deepEqual(short.json(), { error: 'invalid_nickname', reason: 'too-short' });

  const avatar = dataUrl('jpeg', jpeg);
  const withAvatar = await patch('token-a', { avatarUrl: avatar });
  assert.equal(withAvatar.statusCode, 200);
  assert.equal((await me('token-a')).avatarUrl, avatar);
  assert.equal((await me('token-a')).nickname, '가나다');

  for (const avatarUrl of [dataUrl('jpeg', Buffer.from('not an image')), dataUrl('png', jpeg), dataUrl('jpeg', Buffer.concat([jpeg, Buffer.alloc(210 * 1024)])), 'https://example.com/a.jpg']) {
    const response = await patch('token-a', { avatarUrl });
    assert.equal(response.statusCode, 400);
    assert.deepEqual(response.json(), { error: 'invalid_avatar' });
  }
  assert.equal((await me('token-a')).avatarUrl, avatar);

  assert.equal((await patch('token-a', { role: 'admin' })).statusCode, 400);
  assert.equal((await patch('token-a', {})).statusCode, 400);
  assert.equal((await app.inject({ method: 'PATCH', url: '/members/me', payload: { nickname: '다라마' } })).statusCode, 401);
  console.log('Profile editing verified');
} finally {
  await app.close();
  await closeDb();
  process.env.DATABASE_URL = originalUrl;
  await client.end();
  if (created) await admin.query(`DROP DATABASE "${databaseName}"`);
  await admin.end();
}
