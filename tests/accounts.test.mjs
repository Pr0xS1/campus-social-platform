import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { openDatabase } from '../server/database.mjs';
import { seedDemo } from '../database/demo-seed.mjs';
import { createAccounts } from '../server/accounts.mjs';

async function testClient(t, seed = false, prepare) {
  const db = openDatabase(':memory:');
  if (seed) await seedDemo(db);
  prepare?.(db);
  const server = createServer(await createAccounts(db, 'testAdmin123'));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); db.close(); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  async function call(path, data, cookie = '', status = 200, method = 'POST') {
    const response = await fetch(base + path, {
      method: data ? method : 'GET',
      headers: { cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await response.json();
    assert.equal(response.status, status, path + ' ' + JSON.stringify(result.error));
    return { data: result.data, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }
  return call;
}

test('关注与关注者列表按方向分页，时间相同也不重复，隐藏封禁账号和非公开资料', async t => {
  const call = await testClient(t, false, db => {
    const add = db.prepare("INSERT INTO users(id,studentId,nickname,passwordHash,banned) VALUES(?,?,?,'!',?)");
    const link = db.prepare('INSERT INTO follows(followerId,followeeId,createdAt) VALUES(?,?,?)');
    add.run('owner', '100000', '本人', 0);
    for (let i = 1; i <= 43; i++) {
      const id = 'p' + String(i).padStart(2, '0');
      add.run(id, String(100000 + i), '学生' + i, i === 43 ? 1 : 0);
      link.run(id, 'owner', i === 1 ? '2026-12-02T00:00:00Z' : '2026-12-01T00:00:00Z');
    }
    link.run('owner', 'p02', '2026-12-01T00:00:00Z');
  });
  const first = (await call('/users/owner/followers')).data;
  assert.equal(first.items.length, 20);
  assert.equal(first.items[0].id, 'p01');
  assert.deepEqual(Object.keys(first.items[0]).sort(), ['avatarUrl', 'id', 'nickname']);
  const second = (await call('/users/owner/followers?cursor=' + first.nextCursor)).data;
  const third = (await call('/users/owner/followers?cursor=' + second.nextCursor)).data;
  assert.equal(second.items.length, 20);
  assert.equal(third.items.length, 2);
  assert.equal(third.nextCursor, null);
  const all = [...first.items, ...second.items, ...third.items];
  assert.equal(new Set(all.map(row => row.id)).size, 42);
  assert.ok(!all.some(row => row.id === 'p43'));
  assert.deepEqual((await call('/users/owner/following')).data.items.map(row => row.id), ['p02']);
  assert.deepEqual((await call('/users/p01/followers')).data, { items: [], nextCursor: null });
  await call('/users/absent/following', undefined, '', 404);
  await call('/users/p43/followers', undefined, '', 404);
  await call('/users/owner/following?cursor=invalid', undefined, '', 400);
  await call('/users/me/following', undefined, '', 401);
});

test('账户注册、会话、权限、封禁和单次密码重置', async t => {
  const call = await testClient(t);
  const student = { studentId: '00123456', nickname: '小荔', password: 'student123' };
  await call('/auth/register', { ...student, studentId: 'a' }, '', 400);
  const user = await call('/auth/register', student);
  assert.equal(user.data.followingCount, 0);
  assert.equal(user.data.followerCount, 0);
  await call('/auth/register', student, '', 409);
  await call('/admin/users', undefined, user.cookie, 403);
  await call('/users/me', { bio: '运动', interests: ['跑步'], followingCount: 99, followerCount: 123 }, user.cookie, 200, 'PATCH');
  const me = (await call('/auth/me', undefined, user.cookie)).data;
  assert.equal(me.followingCount, 0);
  assert.equal(me.followerCount, 0);
  const publicData = (await call('/users/' + user.data.id)).data;
  assert.equal(publicData.bio, '运动');
  assert.equal(publicData.followingCount, 0);
  assert.equal(publicData.followerCount, 0);
  assert.equal(publicData.studentId, undefined);
  assert.equal(publicData.passwordHash, undefined);
  const admin = await call('/auth/login', { studentId: 'admin', password: 'testAdmin123' });
  const path = '/admin/users/' + user.data.id;
  await call(path + '/status', { banned: true }, admin.cookie, 200, 'PATCH');
  assert.equal((await call('/auth/me', undefined, user.cookie)).data, null);
  await call('/auth/login', student, '', 403);
  await call(path + '/status', { banned: false }, admin.cookie, 200, 'PATCH');
  const reset = await call(path + '/reset-profile', {}, admin.cookie);
  assert.equal(reset.data.bio, '');
  const { data: { code } } = await call(path + '/reset-code', {}, admin.cookie);
  const payload = { studentId: student.studentId, code, newPassword: 'newPassword123' };
  await call('/auth/password-reset', payload);
  await call('/auth/password-reset', payload, '', 400);
  await call('/auth/login', student, '', 401);
  const loggedIn = await call('/auth/login', { ...student, password: payload.newPassword });
  await call('/auth/logout', {}, loggedIn.cookie);
  assert.equal((await call('/auth/me', undefined, loggedIn.cookie)).data, null);
});

test('他人主页和关注接口按当前会话同步，重复请求、反向关注和越权操作互不干扰', async t => {
  const call = await testClient(t);
  const register = (studentId, nickname) => call('/auth/register', { studentId, nickname, password: 'student123' });
  const a = await register('100001', '甲');
  const b = await register('100002', '乙');
  const first = '/users/' + a.data.id;
  const second = '/users/' + b.data.id;
  const get = async (path, user) => (await call(path, undefined, user?.cookie)).data;
  const put = (path, user, status = 200) => call(path + '/follow', {}, user?.cookie, status, 'PUT');
  const remove = (path, user) => call(path + '/follow', {}, user.cookie, 200, 'DELETE');
  await put(second, null, 401);
  await put(first, a, 400);
  await put('/users/absent', a, 404);
  const added = await Promise.all([put(second, a), put(second, a)]);
  for (const response of added) {
    assert.deepEqual(response.data, { followingCount: 0, followerCount: 1, followedByMe: true });
  }
  assert.equal((await get(second, a)).followedByMe, true);
  assert.equal((await get(second)).followedByMe, false);
  assert.equal((await get('/auth/me', a)).followingCount, 1);
  assert.equal((await get('/auth/me', b)).followerCount, 1);
  assert.deepEqual((await get(first + '/following', a)).items.map(u => u.id), [b.data.id]);
  assert.deepEqual((await get(second + '/followers', a)).items.map(u => u.id), [a.data.id]);
  assert.deepEqual((await get('/users/me/following', a)).items.map(u => u.id), [b.data.id]);
  await put(first, b);
  await remove(second, a);
  await remove(second, a);
  assert.deepEqual(await get(second + '/follow-stats', a),
    { followingCount: 1, followerCount: 0, followedByMe: false });
  assert.equal((await get(first, b)).followedByMe, true);
  assert.equal((await get('/auth/me', a)).followingCount, 0);
  assert.deepEqual((await get('/users/me/following', a)).items, []);
  assert.deepEqual((await get(second + '/followers', b)).items, []);
  const admin = await call('/auth/login', { studentId: 'admin', password: 'testAdmin123' });
  await call('/admin' + second + '/status', { banned: true }, admin.cookie, 200, 'PATCH');
  await put(first, b, 401);
  await put(second, a, 404);
});

test('种子作者使用已有账号，关注和取关不重复创建用户', async t => {
  const call = await testClient(t, true);
  const viewer = await call('/auth/register', { studentId: '100001', nickname: '甲', password: 'student123' });
  const path = '/users/user-01';
  const profile = (await call(path, undefined, viewer.cookie)).data;
  assert.equal(profile.nickname, '阿橘');
  assert.equal(profile.followedByMe, false);
  assert.equal(profile.avatarUrl, '/mock/media/aju.svg');
  await call(path + '/follow', {}, viewer.cookie, 200, 'PUT');
  const followed = (await call(path, undefined, viewer.cookie)).data;
  assert.deepEqual(followed, { ...profile, followedByMe: true, followerCount: 1 });
  const demo = await call('/auth/login', { studentId: '90000001', password: 'litchiDemo123' });
  assert.equal(demo.data.followerCount, 1);
  const admin = await call('/auth/login', { studentId: 'admin', password: 'testAdmin123' });
  assert.equal((await call('/admin/users', undefined, admin.cookie)).data.items.length, 3);
  await call(path + '/follow', {}, viewer.cookie, 200, 'DELETE');
  assert.deepEqual((await call(path, undefined, viewer.cookie)).data, profile);
});
