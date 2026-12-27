import { randomBytes, randomUUID, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { openDatabase } from './database.mjs';
import { sessionTokenHash, sessionUser } from './auth.mjs';
import { createMessages } from './messages.mjs';
import { createSocial } from './social.mjs';

const derive = promisify(scrypt);
const digest = value => createHash('sha256').update(value).digest('hex');
const defaultAvatar = '/logo/litchi.svg';
const demoAvatars = new Set([defaultAvatar, '/mock/media/aju.svg', '/mock/media/linxia.svg']);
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
  requireValue(demoAvatars.has(avatarUrl) || (typeof avatarUrl === 'string' &&
    avatarUrl.length < 150000 && /^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(avatarUrl)), '请重新选择头像');
  return [nickname.trim(), bio.trim(), JSON.stringify([...new Set(interests.map(tag => tag.trim()))]), avatarUrl];
}

function publicProfile(row) {
  const { id, nickname, avatarUrl, bio, interests, followingCount, followerCount } = row;
  return { id, nickname, avatarUrl, bio, interests: JSON.parse(interests), followingCount, followerCount };
}

function view(row) {
  return { ...publicProfile(row), studentId: row.studentId, role: row.role, banned: Boolean(row.banned) };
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
  const db = typeof filename === 'string' || filename instanceof URL ? openDatabase(filename) : filename;
  const social = createSocial(db);
  const messages = createMessages(db);
  const byId = db.prepare('SELECT * FROM users WHERE id=?');
  // 旧版 demo: 占位作者不可登录。种子脚本创建的真实演示账号使用数字学号。
  const byNumber = db.prepare("SELECT * FROM users WHERE studentId=? AND studentId NOT LIKE 'demo:%'");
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
    if (/^\/me\/(?:conversations|unread-counts|notifications|share-targets|chats)(?:\/|$)/.test(path)) {
      return messages(req, path);
    }
    const key = req.method + ' ' + path;
    const follow = path.match(/^\/users\/([\w-]+)\/follow$/);
    const data = req.method === 'GET' || follow ? {} : await readBody(req);
    const tokenHash = sessionTokenHash(req);
    const me = sessionUser(db, tokenHash);
    const { studentId, password } = data;
    if (key === 'GET /auth/me') return me ? view(me) : null;
    if (key === 'POST /auth/logout') {
      db.prepare('DELETE FROM sessions WHERE tokenHash=?').run(tokenHash);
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
    if (key === 'POST /users/search') return social.searchUsers(data, me?.id);
    if (/^GET \/users\/[\w-]+$/.test(key)) {
      const row = social.author(path.split('/')[2], me?.id);
      return { ...publicProfile(row), followedByMe: Boolean(row.followedByMe) };
    }
    if (/^GET \/users\/[\w-]+\/follow-stats$/.test(key)) {
      return social.stats(path.split('/')[2], me?.id);
    }
    const connections = key.match(/^GET \/users\/([\w-]+)\/(following|followers)$/);
    if (connections && connections[1] !== 'me') {
      const cursor = new URL(req.url, 'http://litchi.local').searchParams.get('cursor');
      return social.listConnections(connections[1], connections[2], cursor);
    }
    requireValue(me, '请先登录', 401);
    if (key === 'GET /users/me/following') {
      return { items: social.listFollowing(me.id), nextCursor: null };
    }
    if (follow) {
      requireValue(!req.headers.origin || req.headers.origin === 'http://' + req.headers.host, '来源无效', 403);
      requireValue(['PUT', 'DELETE'].includes(req.method), '请求方法错误', 405);
      return social.setFollow(me.id, follow[1], req.method === 'PUT');
    }
    if (key === 'PATCH /users/me') {
      db.prepare('UPDATE users SET nickname=?,bio=?,interests=?,avatarUrl=? WHERE id=?')
        .run(...profile({ ...view(me), ...data }), me.id);
      return view(byId.get(me.id));
    }
    requireValue(me.role === 'admin', '仅管理员可操作', 403);
    if (key === 'GET /admin/users') {
      return { items: db.prepare("SELECT * FROM users WHERE role='student' AND studentId NOT LIKE 'demo:%' ORDER BY rowid DESC").all().map(view), nextCursor: null };
    }
    const match = path.match(/^\/admin\/users\/([\w-]+)\/(status|reset-profile|reset-code)$/);
    requireValue(match, '接口不存在', 404);
    const [, id, action] = match;
    const target = byId.get(id);
    requireValue(target?.role === 'student' && !target.studentId.startsWith('demo:'), '学生不存在', 404);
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
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const data = await route(req, res);
      res.end(JSON.stringify({ data }));
    } catch (error) {
      const status = error.status || 500;
      if (status === 500) console.error(error);
      res.writeHead(status).end(JSON.stringify({ error: {
        code: error.status && error.code || 'HTTP_' + status, message: error.status ? error.message : '服务暂不可用'
      } }));
    }
  };
}
