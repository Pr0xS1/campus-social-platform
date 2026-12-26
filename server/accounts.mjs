import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFileSync } from 'node:fs';

const derive = promisify(scrypt);
const digest = value => createHash('sha256').update(value).digest('hex');
const defaultAvatar = '/logo/litchi.svg';
const day = 86400000;

function requireValue(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}

async function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  requireValue(typeof password === 'string' && password.length >= 8 && password.length <= 128,
    '密码长度应为 8 至 128 位');
  const key = await derive(password, salt, 64);
  return salt + ':' + key.toString('hex');
}

function profile(data) {
  const { nickname, bio = '', interests = [], avatarUrl = defaultAvatar } = data;
  requireValue(typeof nickname === 'string' && nickname.trim() && nickname.length <= 24, '请填写 1 至 24 字的昵称');
  requireValue(typeof bio === 'string' && bio.length <= 160, '简介最多 160 字');
  requireValue(Array.isArray(interests) && interests.length <= 8 &&
    interests.every(tag => typeof tag === 'string' && tag.trim() && tag.length <= 16), '最多 8 个兴趣，每个限 16 字');
  requireValue(avatarUrl === defaultAvatar || (typeof avatarUrl === 'string' &&
    avatarUrl.length < 150000 && /^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(avatarUrl)), '请重新选择头像');
  return [nickname.trim(), bio.trim(), JSON.stringify([...new Set(interests.map(tag => tag.trim()))]), avatarUrl];
}

function view(row) {
  const { id, studentId, role, nickname, avatarUrl, bio, interests, banned } = row;
  return { id, studentId, role, nickname, avatarUrl, bio, interests: JSON.parse(interests), banned: Boolean(banned) };
}

async function readBody(req) {
  requireValue(req.headers['content-type']?.split(';')[0] === 'application/json', '仅接受 JSON', 415);
  requireValue(!req.headers.origin || req.headers.origin === 'http://' + req.headers.host, '来源无效', 403);
  let body = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    body += chunk;
    requireValue(body.length <= 160000, '请求过大', 413);
  }
  let data;
  try { data = JSON.parse(body); } catch { requireValue(false, '请求格式错误'); }
  requireValue(data && typeof data === 'object' && !Array.isArray(data), '请求格式错误');
  return data;
}

export async function createAccounts(filename, adminPassword) {
  const db = new DatabaseSync(filename);
  db.exec(readFileSync(new URL('../database/schema.sql', import.meta.url), 'utf8'));
  const byId = db.prepare('SELECT * FROM users WHERE id=?');
  const byNumber = db.prepare('SELECT * FROM users WHERE studentId=?');
  if (adminPassword && !byNumber.get('admin')) {
    db.prepare("INSERT INTO users(id,studentId,passwordHash,role,nickname) VALUES(?, 'admin', ?, 'admin', '管理员')")
      .run(randomUUID(), await passwordHash(adminPassword));
  }

  function revoke(id) {
    db.prepare('DELETE FROM sessions WHERE userId=?').run(id);
    db.prepare('DELETE FROM reset_codes WHERE userId=?').run(id);
  }

  function signIn(res, user, remember) {
    const token = randomBytes(32).toString('hex');
    const ttl = remember ? 14 * day : day;
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), user.id, Date.now() + ttl);
    res.setHeader('Set-Cookie', 'sid=' + token + '; HttpOnly; Path=/; SameSite=Lax' +
      (remember ? '; Max-Age=' + ttl / 1000 : ''));
    return view(user);
  }

  async function route(req, res) {
    const path = req.url.split('?')[0].slice(4);
    const key = req.method + ' ' + path;
    const data = req.method === 'GET' ? {} : await readBody(req);
    const token = digest(req.headers.cookie?.match(/(?:^|;\s*)sid=([a-f0-9]{64})/)?.[1] || '');
    const me = db.prepare(`SELECT users.* FROM users JOIN sessions ON users.id=sessions.userId
      WHERE tokenHash=? AND expires>? AND banned=0`).get(token, Date.now());
    const { studentId, password } = data;
    if (key === 'GET /auth/me') return me ? view(me) : null;
    if (key === 'POST /auth/logout') {
      db.prepare('DELETE FROM sessions WHERE tokenHash=?').run(token);
      res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
      return null;
    }
    if (key === 'POST /auth/register') {
      requireValue(typeof studentId === 'string' && /^\d{6,16}$/.test(studentId), '学号应为 6 至 16 位数字');
      const fields = profile(data);
      const hash = await passwordHash(password);
      const id = randomUUID();
      const result = db.prepare(`INSERT INTO users(id,studentId,passwordHash,nickname,bio,interests,avatarUrl)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(studentId) DO NOTHING`).run(id, studentId, hash, ...fields);
      requireValue(result.changes, '该学号已注册，请登录', 409);
      return signIn(res, byId.get(id), false);
    }
    if (key === 'POST /auth/login') {
      const user = typeof studentId === 'string' && byNumber.get(studentId);
      const hash = await passwordHash(password, user ? user.passwordHash.split(':')[0] : undefined);
      requireValue(user && timingSafeEqual(Buffer.from(hash), Buffer.from(user.passwordHash)) &&
        byId.get(user.id).passwordHash === hash, '学号或密码错误', 401);
      const current = byId.get(user.id);
      requireValue(!current.banned, '账号已封禁，请联系管理员', 403);
      return signIn(res, current, data.rememberMe === true);
    }
    if (key === 'POST /auth/password-reset') {
      const user = typeof studentId === 'string' && byNumber.get(studentId);
      const hash = await passwordHash(data.newPassword);
      requireValue(user && typeof data.code === 'string' && db.prepare(
        'SELECT 1 FROM reset_codes WHERE userId=? AND codeHash=? AND expires>?'
      ).get(user.id, digest(data.code), Date.now()), '验证码无效或已过期');
      db.prepare('UPDATE users SET passwordHash=? WHERE id=?').run(hash, user.id);
      revoke(user.id);
      return null;
    }
    if (/^GET \/users\/[\w-]+$/.test(key)) {
      const row = byId.get(path.split('/')[2]);
      requireValue(row && !row.banned, '用户不存在', 404);
      const { id, nickname, avatarUrl, bio, interests } = view(row);
      return { id, nickname, avatarUrl, bio, interests };
    }
    requireValue(me, '请先登录', 401);
    if (key === 'PATCH /users/me') {
      db.prepare('UPDATE users SET nickname=?,bio=?,interests=?,avatarUrl=? WHERE id=?')
        .run(...profile({ ...view(me), ...data }), me.id);
      return view(byId.get(me.id));
    }
    requireValue(me.role === 'admin', '仅管理员可操作', 403);
    if (key === 'GET /admin/users') {
      return { items: db.prepare("SELECT * FROM users WHERE role='student' ORDER BY rowid DESC").all().map(view), nextCursor: null };
    }
    const match = path.match(/^\/admin\/users\/([\w-]+)\/(status|reset-profile|reset-code)$/);
    requireValue(match, '接口不存在', 404);
    const [, id, action] = match;
    const target = byId.get(id);
    requireValue(target?.role === 'student', '学生不存在', 404);
    if (action === 'status' && req.method === 'PATCH') {
      requireValue(typeof data.banned === 'boolean', '请选择账号状态');
      db.prepare('UPDATE users SET banned=? WHERE id=?').run(Number(data.banned), id);
      if (data.banned) revoke(id);
    } else if (action === 'reset-profile' && req.method === 'POST') {
      db.prepare("UPDATE users SET nickname=?,avatarUrl=?,bio='',interests='[]' WHERE id=?")
        .run('荔友' + id.slice(0, 4), defaultAvatar, id);
    } else if (action === 'reset-code' && req.method === 'POST') {
      requireValue(!target.banned, '请先解封账号');
      const code = randomBytes(8).toString('hex');
      db.prepare('INSERT OR REPLACE INTO reset_codes VALUES(?,?,?)').run(id, digest(code), Date.now() + 600000);
      return { code };
    } else requireValue(false, '请求方法错误', 405);
    return view(byId.get(id));
  }

  return async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    try {
      const data = await route(req, res);
      res.end(JSON.stringify({ data }));
    } catch (error) {
      const status = error.status || 500;
      if (status === 500) console.error(error);
      res.writeHead(status).end(JSON.stringify({ error: {
        code: 'HTTP_' + status, message: error.status ? error.message : '服务暂不可用'
      } }));
    }
  };
}
