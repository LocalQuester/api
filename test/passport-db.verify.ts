import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { Client } from 'pg';
import { buildApp } from '../src/app.js';
import { hashToken } from '../src/auth/store.js';
import { closeDb } from '../src/db/client.js';
import { kstDate } from '../src/common.js';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const originalUrl = process.env.DATABASE_URL;
const databaseName = `lq_passport_verify_${randomBytes(6).toString('hex')}`;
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
  const stamp = (token: string, payload: unknown) => app.inject({ method: 'POST', url: '/passport/stamps', headers: { authorization: `Bearer ${token}` }, payload: payload as object });
  const goseong = { regionId: '32400', regionName: '강원 고성군' };

  const [a, b] = await Promise.all([stamp('token-a', goseong), stamp('token-b', goseong)]);
  assert.equal(a.statusCode, 200);
  assert.equal(b.statusCode, 200);
  const prefix = `KR-LOCAL-${kstDate(new Date()).slice(0, 4)}-${kstDate(new Date()).slice(5).replace('-', '')}-`;
  assert.deepEqual([a.json().number, b.json().number].sort(), [`${prefix}1`, `${prefix}2`]);

  const again = await stamp('token-a', goseong);
  assert.deepEqual(again.json(), a.json());
  const second = await stamp('token-a', { regionId: '32380', regionName: '아무 이름' });
  assert.equal(second.json().number, a.json().number);
  assert.equal(second.json().stamps.length, 2);
  assert.equal(second.json().stamps[1].regionName, '양구군');
  assert.equal((await stamp('token-a', { regionId: 'unknown-region', regionName: '가짜' })).statusCode, 400);

  assert.equal((await app.inject({ method: 'GET', url: '/passport' })).statusCode, 401);
  for (const payload of [{ regionId: 'a' }, { regionId: 'a', regionName: '', extra: 1 }, { regionId: 'a', regionName: 'x'.repeat(51) }]) {
    assert.equal((await stamp('token-a', payload)).statusCode, 400, JSON.stringify(payload));
  }
  console.log('Passport numbering, concurrent issuing, stamp dedup and body validation verified');
} finally {
  await app.close();
  await closeDb();
  process.env.DATABASE_URL = originalUrl;
  await client.end();
  if (created) await admin.query(`DROP DATABASE "${databaseName}"`);
  await admin.end();
}