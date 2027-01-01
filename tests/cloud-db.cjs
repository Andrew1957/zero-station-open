'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
exports.sandbox = async (url = 'https://squad.test') => {
  const { roomsAPI } = await import('../cloud/rooms.mjs');
  const sqlite = new DatabaseSync(':memory:');
  const dir = path.resolve(__dirname, '../cloud/drizzle');
  sqlite.exec('PRAGMA foreign_keys=ON');
  for (const file of fs
    .readdirSync(dir)
    .filter((x) => x.endsWith('.sql'))
    .sort())
    sqlite.exec(fs.readFileSync(path.join(dir, file), 'utf8'));
  const db = {
    prepare(sql) {
      const q = sqlite.prepare(sql);
      let values = [];
      return {
        bind(...args) {
          values = args;
          return this;
        },
        run() {
          return q.run(...values);
        },
        all() {
          return { results: q.all(...values) };
        },
      };
    },
    batch(commands) {
      sqlite.exec('BEGIN');
      try {
        const results = commands.map((c) => c.all());
        sqlite.exec('COMMIT');
        return results;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
    },
  };
  const meter = { calls: 0, offset: 0 };
  const fetch = async (input, init = {}) => {
    const parsed = new URL(input, url);
    if (parsed.origin !== url || parsed.pathname !== '/api/squad') throw Error('Unexpected URL');
    meter.calls++;
    return roomsAPI(new Request(parsed, init), db, Date.now() + meter.offset);
  };
  return { sqlite, db, fetch, meter, url };
};
