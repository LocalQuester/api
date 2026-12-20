import { readFile } from 'node:fs/promises';
import { and, eq } from 'drizzle-orm';
import { closeDb, getDb } from '../src/db/client.js';
import { guestbookMessages, identities, users } from '../src/db/schema.js';
import { forbiddenNicknameFragments } from '../src/nickname/policy.js';
import { regionNames } from '../src/passport/regions.js';

const spot = process.argv[2] ?? 'dev-11110';
const palette = ['#ffffff', '#fdb4c1', '#fbeae4', '#bde0f8', '#503942', '#7ed39c', '#f0e2a4', '#b3b3b3'];
const radii = [2.2, 3, 2.6, 3.4, 2.4, 3.2];
const heights = [0.3, -0.4, 0.6, 0, -0.2, 0.8];

if (!Object.hasOwn(regionNames, spot)) throw new Error(`알 수 없는 지역 번호예요: ${spot}. api의 DEMO_REGION_ID에 넣었는지 확인해 주세요`);
const entries: { text: string; color: string }[] = JSON.parse(await readFile(new URL('./guestbook-demo.json', import.meta.url), 'utf8'));
entries.forEach(({ text, color }, i) => {
  const word = text.normalize('NFC').toLowerCase().replace(/\s/g, '');
  if (!text.trim() || text.length > 200) throw new Error(`${i + 1}번째 글은 1~200자여야 해요`);
  if (!palette.includes(color)) throw new Error(`${i + 1}번째 글의 색이 목록에 없어요: ${color}`);
  if (forbiddenNicknameFragments.some((fragment) => word.includes(fragment))) throw new Error(`${i + 1}번째 글에 쓸 수 없는 단어가 있어요`);
});

const db = getDb();
const key = { provider: 'seed', providerUserId: 'guestbook-demo' };
let [identity] = await db.select({ userId: identities.userId }).from(identities)
  .where(and(eq(identities.provider, key.provider), eq(identities.providerUserId, key.providerUserId))).limit(1);
if (!identity) {
  const [user] = await db.insert(users).values({ displayName: 'LocalQuester' }).returning({ id: users.id });
  [identity] = await db.insert(identities).values({ userId: user.id, ...key }).returning({ userId: identities.userId });
}
await db.transaction(async (tx) => {
  await tx.delete(guestbookMessages).where(and(eq(guestbookMessages.userId, identity.userId), eq(guestbookMessages.spot, spot)));
  if (entries.length) {
    await tx.insert(guestbookMessages).values(entries.map(({ text, color }, i) => ({
      userId: identity.userId, spot, text: text.trim(), color,
      angle: (i * 360 / entries.length + 20) % 360, radius: radii[i % radii.length], height: heights[i % heights.length],
    })));
  }
});
console.log(`${regionNames[spot]}(${spot}) 방명록에 ${entries.length}개를 넣었어요`);
await closeDb();
