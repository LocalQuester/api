import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { Client } from 'pg';
import { buildApp } from '../src/app.js';
import { hashToken } from '../src/auth/store.js';
import { closeDb } from '../src/db/client.js';
import { inRegion } from '../src/receipts/routes.js';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const originalUrl = process.env.DATABASE_URL;
const databaseName = `lq_resident_cards_verify_${randomBytes(6).toString('hex')}`;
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
  const userId = (await client.query('INSERT INTO users DEFAULT VALUES RETURNING id')).rows[0].id;
  await client.query("INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, '2999-01-01')", [userId, hashToken('valid-token')]);
  process.env.DATABASE_URL = temporaryUrl.toString();
  const headers = { authorization: 'Bearer valid-token' };
  const issue = (payload: unknown) => app.inject({ method: 'POST', url: '/resident-cards', headers, payload: payload as object });
  const addStamp = (n: number) => client.query(
    "INSERT INTO receipt_stamps (user_id, biz_num, paid_at, region) VALUES ($1, '123-45-67890', $2, '강원 고성군')",
    [userId, `2026-01-01 00:${String(n).padStart(2, '0')}`]);

  for (let n = 0; n < 9; n++) await addStamp(n);
  const tooFew = await issue({ regionId: 'goseong-gw', region: '강원 고성군' });
  assert.equal(tooFew.statusCode, 403);
  assert.deepEqual(tooFew.json(), { error: 'not_enough_stamps', stamps: 9 });

  await addStamp(9);
  const first = await issue({ regionId: 'goseong-gw', region: '강원 고성군' });
  assert.equal(first.statusCode, 200);
  assert.equal(first.json().card.region, '강원 고성군');
  await addStamp(10);
  const again = await issue({ regionId: 'goseong-gw', region: '강원 고성군' });
  assert.equal(again.statusCode, 200);
  assert.deepEqual(again.json(), first.json());
  const otherId = await issue({ regionId: 'something-else', region: '강원 고성군' });
  assert.deepEqual(otherId.json(), first.json());
  assert.equal((await client.query('SELECT count(*)::int AS total FROM resident_cards')).rows[0].total, 1);

  for (const payload of [{ regionId: { a: 1 }, region: '강원 고성군' }, { regionId: 'a' }, { regionId: 'a', region: '', extra: 1 }, { regionId: 'a', region: 'x'.repeat(51) }]) {
    assert.equal((await issue(payload)).statusCode, 400, JSON.stringify(payload));
  }

  assert.ok(inRegion('강원특별자치도 고성군 토성면', '강원 고성군'));
  assert.ok(!inRegion('경상남도 고성군 고성읍', '강원 고성군'));
  assert.ok(inRegion('경상남도 고성군 고성읍', '경남 고성군'));
  assert.ok(inRegion('경남 고성군 고성읍', '경남 고성군'));
  assert.ok(!inRegion('대구광역시 서구 평리동', '부산 서구'));
  assert.ok(inRegion('강원특별자치도 양구군 양구읍', '양구군'));
  assert.ok(!inRegion('강원 고성군', '없는도 고성군'));
  assert.ok(!inRegion('서울특별시 강동구 천호대로 1', '동구'));
  assert.ok(!inRegion('서울특별시 강서구 공항대로 1', '서구'));
  assert.ok(inRegion('부산광역시 동구 중앙대로 1', '부산 동구'));
  assert.ok(!inRegion('대구광역시 동구 동대구로 1', '부산 동구'));
  console.log('Resident card issuing, region dedup, body validation and region matching verified');
} finally {
  await app.close();
  await closeDb();
  process.env.DATABASE_URL = originalUrl;
  await client.end();
  if (created) await admin.query(`DROP DATABASE "${databaseName}"`);
  await admin.end();
}
