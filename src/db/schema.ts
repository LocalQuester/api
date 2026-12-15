import { index, pgTable, text, timestamp, uuid, uniqueIndex, geometry, date, integer, doublePrecision } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  displayName: text('display_name'),
  nickname: text('nickname'),
  avatarUrl: text('avatar_url'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [uniqueIndex('users_nickname_unique').on(table.nickname)]);

export const identities = pgTable('identities', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  providerUserId: text('provider_user_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [uniqueIndex('identities_provider_user_unique').on(table.provider, table.providerUserId)]);

export const sessions = pgTable('sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [index('sessions_user_id_idx').on(table.userId)]);

export const loginTickets = pgTable('login_tickets', {
  challenge: text('challenge').notNull(),
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const places = pgTable('places', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  location: geometry('location', { type: 'point', mode: 'xy', srid: 4326 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [index('places_location_gist_idx').using('gist', table.location)]);

export const receiptStamps = pgTable('receipt_stamps', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  storeName: text('store_name'),
  bizNum: text('biz_num').notNull(),
  paidAt: text('paid_at').notNull(),
  address: text('address'),
  region: text('region'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [uniqueIndex('receipt_stamps_receipt_unique').on(table.bizNum, table.paidAt)]);

export const residentCards = pgTable('resident_cards', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  regionId: text('region_id').notNull(),
  region: text('region').notNull(),
  issuedAt: timestamp('issued_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [uniqueIndex('resident_cards_user_region_unique').on(table.userId, table.region)]);

export const passports = pgTable('passports', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  issuedOn: date('issued_on', { mode: 'string' }).notNull(),
  seq: integer('seq').notNull(),
}, (table) => [uniqueIndex('passports_day_seq_unique').on(table.issuedOn, table.seq)]);

export const passportStamps = pgTable('passport_stamps', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  regionId: text('region_id').notNull(),
  regionName: text('region_name').notNull(),
  collectedAt: timestamp('collected_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [uniqueIndex('passport_stamps_user_region_unique').on(table.userId, table.regionId)]);

export const guestbookMessages = pgTable('guestbook_messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  spot: text('spot').notNull(),
  text: text('text').notNull(),
  color: text('color').notNull(),
  angle: doublePrecision('angle').notNull(),
  radius: doublePrecision('radius').notNull(),
  height: doublePrecision('height').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('guestbook_messages_spot_created_idx').on(table.spot, table.createdAt),
  index('guestbook_messages_created_idx').on(table.createdAt),
]);