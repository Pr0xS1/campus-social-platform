import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { initializeDatabase } from '../server/database.mjs';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  initializeDatabase(db);
  const add = db.prepare('INSERT INTO users(id,studentId,passwordHash,nickname) VALUES(?,?,?,?)');
  const follow = db.prepare('INSERT INTO follows(followerId,followeeId) VALUES(?,?)');
  const unfollow = db.prepare('DELETE FROM follows WHERE followerId=? AND followeeId=?');
  const counts = db.prepare('SELECT followingCount, followerCount FROM users WHERE id=?');
  return {
    db,
    add: id => add.run(id, id, 'test', id),
    follow: (a, b) => follow.run(a, b),
    unfollow: (a, b) => unfollow.run(a, b),
    check: (id, outgoing, incoming) => assert.deepEqual(
      { ...counts.get(id) }, { followingCount: outgoing, followerCount: incoming }, id),
  };
}

test('双向关注、取消、重复启动与删除用户后人数一致', t => {
  const { db, add, follow, unfollow, check } = fixture(t);
  ['a', 'b', 'c'].forEach(add);
  follow('a', 'b');
  follow('b', 'a');
  follow('c', 'a');
  const { createdAt } = db.prepare('SELECT createdAt FROM follows LIMIT 1').get();
  assert.equal(new Date(createdAt).toISOString(), createdAt);
  initializeDatabase(db);
  check('a', 1, 2);
  check('b', 1, 1);
  check('c', 1, 0);
  unfollow('a', 'b');
  unfollow('a', 'b');
  check('a', 0, 2);
  check('b', 1, 0);
  follow('a', 'b');
  db.exec("DELETE FROM users WHERE id='a'");
  check('b', 0, 0);
  check('c', 0, 0);
  assert.equal(db.prepare('SELECT count(*) n FROM follows').get().n, 0);
});

test('重复关注、自我关注、无效用户和直接更换目标均不改变计数', t => {
  const { db, add, follow, check } = fixture(t);
  ['a', 'b', 'c'].forEach(add);
  follow('a', 'b');
  assert.throws(() => follow('a', 'b'), /UNIQUE/);
  assert.throws(() => follow('a', 'a'), /CHECK/);
  assert.throws(() => follow('a', 'unknown'), /FOREIGN KEY/);
  assert.throws(() => db.exec("UPDATE follows SET followeeId='c'"), /旧关注关系/);
  check('a', 1, 0);
  check('b', 0, 1);
  check('c', 0, 0);
});

test('第 1001 次关注整体回滚，取关后可再关注，关注者可超过 1000', t => {
  const { db, add, follow, unfollow, check } = fixture(t);
  add('a');
  for (let i = 1; i <= 1001; i++) {
    add(String(i));
    follow(String(i), 'a');
    if (i <= 1000) follow('a', String(i));
  }
  assert.throws(() => follow('a', '1001'), /上限/);
  assert.throws(() => db.exec("INSERT OR IGNORE INTO follows(followerId,followeeId) VALUES('a','1001')"), /上限/);
  check('a', 1000, 1001);
  check('1001', 1, 0);
  unfollow('a', '1');
  follow('a', '1001');
  check('a', 1000, 1001);
  check('1001', 1, 1);
});

test('旧账号和会话原地升级，重复初始化不重置数据', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE users(id TEXT PRIMARY KEY, nickname TEXT);
    CREATE TABLE sessions(tokenHash TEXT PRIMARY KEY, userId TEXT, expires INTEGER);
    INSERT INTO users VALUES('a','小荔'),('b','小林');
    INSERT INTO sessions VALUES('hash','a',123);
  `);
  initializeDatabase(db);
  db.exec("INSERT INTO follows(followerId,followeeId) VALUES('a','b')");
  initializeDatabase(db);
  const row = db.prepare('SELECT nickname, followingCount, followerCount, tokenHash FROM users JOIN sessions ON users.id=sessions.userId').get();
  assert.deepEqual({ ...row }, { nickname: '小荔', followingCount: 1, followerCount: 0, tokenHash: 'hash' });
});
