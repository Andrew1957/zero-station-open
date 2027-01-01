import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// A room is a short, renewable lease. There is no user database or public lobby.
export const rooms = sqliteTable(
  'squad_rooms',
  {
    code: text('code').primaryKey(),
    owner: text('owner').notNull(),
    expires: integer('expires').notNull(),
  },
  (t) => [index('room_expiry').on(t.expires)]
);

export const links = sqliteTable(
  'squad_links',
  {
    id: text('id').primaryKey(),
    room: text('room')
      .notNull()
      .references(() => rooms.code, { onDelete: 'cascade' }),
    ticket: text('ticket').notNull(),
    expires: integer('expires').notNull(),
    offer: text('offer'),
    answer: text('answer'),
    toHost: text('to_host'),
    toPeer: text('to_peer'),
    hostSeq: integer('host_seq').notNull().default(0),
    peerSeq: integer('peer_seq').notNull().default(0),
    departed: integer('departed').notNull().default(0),
    reason: text('reason'),
  },
  (t) => [index('links_in_room').on(t.room, t.expires)]
);

export const quota = sqliteTable(
  'squad_quota',
  {
    bucket: text('bucket').primaryKey(),
    expires: integer('expires').notNull(),
    count: integer('count').notNull(),
  },
  (t) => [index('quota_expiry').on(t.expires)]
);
