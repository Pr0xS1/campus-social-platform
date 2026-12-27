import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { openDatabase } from '../server/database.mjs';
import { createAccounts } from '../server/accounts.mjs';
import { createSocial } from '../server/social.mjs';
import { seedDemo } from '../database/demo-seed.mjs';

function fixture(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const add = db.prepare("INSERT INTO users(id,studentId,nickname,passwordHash) VALUES(?,?,?,'!')");
  return { db, add: (...args) => add.run(...args), search: createSocial(db).searchUsers };
}

test('用户搜索按完整学号、同名、包含排序，保留前导零且同人只展示一次', t => {
  const { add, search } = fixture(t);
  add('z', '00123456', '00123456');
  add('a', '12345670', '00123456同学');
  add('b', '12345671', '00123456');
  add('c', '12345672', '小白');
  const query = { keyword: ' 00123456 ' };
  const result = search(query, 'z');
  assert.deepEqual(result.items.map(u => [u.id, u.matchType, u.isMe]), [
    ['z', 'studentId', true], ['b', 'nickname', false], ['a', 'nickname', false],
  ]);
  assert.equal(result.total, 3);
  assert.equal(search({ keyword: '123456' }, 'z').items.some(u => u.id === 'c'), false);
  assert.deepEqual(search(query).items.map(u => u.matchType), ['nickname', 'nickname', 'nickname']);
});

test('昵称忽略英文大小写，百分号和下划线按字面匹配，排除封禁、管理员、旧占位及简介', t => {
  const { db, add, search } = fixture(t);
  add('1', '90000001', '小YJJ');
  add('2', '90000002', 'YjJ');
  add('3', '90000003', 'yjj');
  add('4', 'demo:4', 'yjj');
  add('5', '90000005', 'yjj');
  add('6', 'admin', 'yjj');
  add('7', '90000007', '100%_');
  db.exec("UPDATE users SET banned=1 WHERE id='5'; UPDATE users SET role='admin' WHERE id='6'; UPDATE users SET bio='yjj' WHERE id='7'");
  assert.deepEqual(search({ keyword: 'yjj' }).items.map(u => u.id), ['2', '3', '1']);
  for (const keyword of ['%', '_']) assert.deepEqual(search({ keyword }).items.map(u => u.id), ['7']);
  assert.equal(search({ keyword: '90000005' }, '1').total, 0);
  assert.equal(search({ keyword: '不存在' }).total, 0);
});

test('大量重名用户按优先级及 ID 分页，无重复漏项，拒绝无效输入和游标', t => {
  const { add, search } = fixture(t);
  for (let n = 0; n < 43; n++) add('u' + n, String(80000000 + n), n < 28 ? '林夏' : '林夏同学');
  const keyword = '林夏';
  const first = search({ keyword });
  const second = search({ keyword, cursor: first.nextCursor });
  const last = search({ keyword, cursor: second.nextCursor });
  assert.deepEqual([first, second, last].map(p => [p.items.length, p.total]), [[20, 43], [20, 43], [3, 43]]);
  assert.equal(last.nextCursor, null);
  const rows = [...first.items, ...second.items, ...last.items];
  assert.equal(new Set(rows.map(u => u.id)).size, 43);
  assert.ok(rows.slice(0, 28).every(u => u.nickname === '林夏'));
  for (const invalid of [{ keyword: ' ' }, { keyword: 123 }, { keyword: 'x'.repeat(25) },
    { limit: 21 }, { limit: 0 }, { cursor: 1 }, { cursor: 'bad' },
    { cursor: Buffer.from('[99,"u1"]').toString('base64url') }]) {
    assert.throws(() => search({ keyword, ...invalid }), { status: 400 });
  }
});

test('搜索接口按真实会话开放学号匹配，不查动态、不泄漏资料，游客数字提示与学号是否存在无关', async t => {
  const { db, add } = fixture(t);
  await seedDemo(db);
  add('numeric', '90000003', '90000002');
  db.exec("INSERT INTO follows VALUES('user-01','user-02','2026-01-01')");
  const server = createServer(await createAccounts(db));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const post = (path, body, cookie = '') => fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body),
  });
  async function search(keyword, cookie) {
    const res = await post('users/search', { keyword, viewerId: 'user-01' }, cookie);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
    return (await res.json()).data;
  }
  const guest = await search('90000002');
  assert.deepEqual(guest.items.map(u => u.id), ['numeric']);
  assert.equal(guest.loginForStudentId, true);
  assert.equal((await search('99999999')).loginForStudentId, true);
  assert.equal((await search('南区操场')).total, 0);
  const login = await post('auth/login', { studentId: '90000001', password: 'litchiDemo123' });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const result = await search('90000002', cookie);
  assert.deepEqual(result.items.map(u => u.id), ['user-02', 'numeric']);
  assert.deepEqual(Object.keys(result.items[0]).sort(),
    ['avatarUrl','bio','followedByMe','id','interests','isMe','matchType','nickname']);
  assert.equal(result.items[0].followedByMe, true);
  assert.equal(result.loginForStudentId, false);
  assert.equal((await search('90000001', cookie)).items[0].isMe, true);
  await post('auth/logout', {}, cookie);
  assert.deepEqual(await search('90000002', cookie), guest);
  assert.equal((await post('users/search', {})).status, 400);
});
