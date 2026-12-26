import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const schema = readFileSync(new URL('../database/schema.sql', import.meta.url), 'utf8');

export function defaultDatabasePath() {
  return process.env.LITCHI_DB || fileURLToPath(new URL('../database/campus.db', import.meta.url));
}

// 所有路由必须共用这个连接，确保 PRAGMA、外键和事务在同一份 SQLite 上生效。
export function openDatabase(location = defaultDatabasePath()) {
  const filename = location instanceof URL ? fileURLToPath(location) : location;
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  if (filename !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(schema);
  return db;
}
