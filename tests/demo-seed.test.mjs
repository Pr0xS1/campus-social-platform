import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seedDemo } from '../database/demo-seed.mjs';
import { openDatabase } from '../server/database.mjs';

test('演示数据只在新库写入一次，包含两位学生、三条动态和关联数据', async () => {
  const db = openDatabase(':memory:');
  try {
    const first = await seedDemo(db);
    assert.equal(first.seeded, true);
    assert.equal(first.users, 2);
    assert.equal(first.posts, 3);
    assert.equal(first.comments, 5);
    assert.equal(first.password, 'litchiDemo123');
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM users WHERE role='student'").get().count, 2);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM posts').get().count, 3);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM post_images').get().count, 2);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM comments').get().count, 5);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM likes').get().count, 3);
    assert.equal(db.prepare("SELECT nickname FROM users WHERE id='user-01'").get().nickname, '阿橘');

    const second = await seedDemo(db);
    assert.equal(second.seeded, false);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM posts').get().count, 3);
  } finally {
    db.close();
  }
});
