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
  initializeDatabase(db);
  return db;
}

export function initializeDatabase(db) {
  db.exec('PRAGMA foreign_keys = ON; BEGIN IMMEDIATE');
  try {
    const columns = db.prepare('PRAGMA table_info(users)').all().map(column => column.name);
    if (columns.includes('followingCount') !== columns.includes('followerCount')) {
      throw new Error('users 的关注计数字段不完整，请检查数据库升级记录');
    }
    if (columns.length && !columns.includes('followingCount')) {
      db.exec(readFileSync(new URL('../database/migrations/001_add_follows.sql', import.meta.url), 'utf8'));
    }
    const commentColumns = db.prepare('PRAGMA table_info(comments)').all().map(column => column.name);
    const added = ['parentId', 'rootId', 'deletedAt'].filter(name => commentColumns.includes(name));
    if (commentColumns.length && !added.length) {
      db.exec(readFileSync(new URL('../database/migrations/002_comment_replies.sql', import.meta.url), 'utf8'));
    } else if (added.length && added.length !== 3) {
      throw new Error('comments 的回复和删除字段不完整，请检查数据库升级记录');
    }
    if (commentColumns.length && !commentColumns.includes('clientCommentId')) {
      db.exec(readFileSync(new URL('../database/migrations/003_comment_request_id.sql', import.meta.url), 'utf8'));
    }
    db.exec(schema);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
