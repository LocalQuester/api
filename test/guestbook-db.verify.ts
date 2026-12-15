import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { Client } from 'pg';
import { buildApp } from '../src/app.js';
import { hashToken } from '../src/auth/store.js';
import { closeDb } from '../src/db/client.js';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const originalUrl = process.env.DATABASE_URL;
const databaseName = `lq_guestbook_verify_${randomBytes(6).toString('hex')}`;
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
    const userId = (await client.query('INSERT INTO users DEFAULT VALUES RETURNING id')).rows[0].id;
    await client.query("INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, '2999-01-01')", [userId, hashToken(token)]);
  }
  process.env.DATABASE_URL = temporaryUrl.toString();
  const auth = (token: string) => ({ authorization: `Bearer ${token}` });
  const write = (token: string, payload: object) => app.inject({ method: 'POST', url: '/guestbook', headers: auth(token), payload });
  const list = (token: string, query = '') => app.inject({ method: 'GET', url: `/guestbook${query}`, headers: auth(token) });
  const base = { spot: '32380', text: '또 올게요!', color: '#ffffff', angle: 10, radius: 1, height: 0 };

  const results = await Promise.all([1, 2, 3, 4].map(() => write('token-a', base)));
  assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 429, 429, 429]);
  assert.ok(results.filter((r) => r.statusCode === 429).every((r) => r.json().error === 'cooldown'));
  assert.equal((await write('token-a', { ...base, spot: '32400' })).json().error, 'cooldown');
  assert.equal((await write('token-b', base)).statusCode, 200);

  const mine = results.find((r) => r.statusCode === 200)!.json().message;
  assert.equal(mine.mine, true);
  for (let n = 0; n < 2; n++) await client.query(
    "INSERT INTO guestbook_messages (user_id, spot, text, color, angle, radius, height, created_at) SELECT user_id, spot, text, color, angle, radius, height, now() FROM guestbook_messages WHERE id = $1",
    [mine.id]);
  assert.equal((await write('token-a', base)).json().error, 'daily_limit');  
  const seenByB = (await list('token-b', '?spot=32380')).json().messages;
  assert.equal(seenByB.length, 4);
  assert.equal(seenByB.filter((m: { mine: boolean }) => m.mine).length, 1);
  assert.equal((await list('token-b')).statusCode, 400);
  const unknown = await list('token-b', '?spot=99999');
  assert.deepEqual([unknown.statusCode, unknown.json()], [400, { error: 'invalid_spot' }]);

  const edit = (token: string, payload: object) => app.inject({ method: 'PATCH', url: `/guestbook/${mine.id}`, headers: auth(token), payload });
  assert.equal((await edit('token-b', { text: '남의 글', color: '#000000' })).statusCode, 404);
  const edited = await edit('token-a', { text: '수정했어요', color: '#bde0f8' });
  assert.deepEqual([edited.json().message.text, edited.json().message.color], ['수정했어요', '#bde0f8']);

  assert.equal((await write('token-b', { ...base, text: '씨 발' })).json().error, 'unavailable_word');
  assert.equal((await edit('token-a', { text: 'FUCK', color: '#ffffff' })).json().error, 'unavailable_word');
  assert.equal((await app.inject({ method: 'GET', url: '/guestbook?spot=32380' })).statusCode, 401);
  for (const payload of [{ ...base, spot: 'Bad Spot' }, { ...base, spot: '99999' }, { ...base, spot: 'mokpo-station' }, { ...base, text: '' }, { ...base, text: 'x'.repeat(201) }, { ...base, color: 'red' }, { ...base, radius: 9 }]) {
    assert.equal((await write('token-b', payload)).statusCode, 400, JSON.stringify(payload));
  }
  await client.query(
    "INSERT INTO guestbook_messages (user_id, spot, text, color, angle, radius, height, created_at) SELECT user_id, s, text, color, angle, radius, height, now() FROM guestbook_messages, unnest($2::text[]) s WHERE user_id = (SELECT user_id FROM sessions WHERE token_hash = $1)",
    [hashToken('token-b'), ['32400', '32400', '32070', '32070', '32410', '32410', '32330', '32330']]);
  const capped = await write('token-b', { ...base, spot: '32350' });
  assert.deepEqual([capped.statusCode, capped.json()], [429, { error: 'daily_limit', limit: 9 }]);
  console.log('Guestbook daily limit, spot listing, ownership, profanity and body validation verified');
} finally {
  await app.close();
  await closeDb();
  process.env.DATABASE_URL = originalUrl;
  await client.end();
  if (created) await admin.query(`DROP DATABASE "${databaseName}"`);
  await admin.end();
}