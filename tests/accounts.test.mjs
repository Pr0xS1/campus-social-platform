import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createAccounts } from '../server/accounts.mjs';

test('账户注册、会话、权限、封禁和单次密码重置', async t => {
  const server = createServer(await createAccounts(':memory:', 'testAdmin123'));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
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
  const student = { studentId: '00123456', nickname: '小荔', password: 'student123' };
  await call('/auth/register', { ...student, studentId: 'a' }, '', 400);
  const user = await call('/auth/register', student);
  await call('/auth/register', student, '', 409);
  await call('/admin/users', undefined, user.cookie, 403);
  await call('/users/me', { bio: '运动', interests: ['跑步'] }, user.cookie, 200, 'PATCH');
  const publicData = (await call('/users/' + user.data.id)).data;
  assert.equal(publicData.bio, '运动');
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
