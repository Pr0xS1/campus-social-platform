import { createHash } from 'node:crypto';
import { HttpError } from './http.mjs';

export function sessionTokenHash(req) {
  const token = req.headers.cookie?.match(/(?:^|;\s*)sid=([a-f0-9]{64})/)?.[1];
  if (!token) return '';
  return createHash('sha256').update(token).digest('hex');
}

export function sessionUser(db, tokenHash) {
  if (!tokenHash) return null;
  return db.prepare(`SELECT users.* FROM users JOIN sessions ON users.id=sessions.userId
    WHERE tokenHash=? AND expires>? AND banned=0`).get(tokenHash, Date.now()) ?? null;
}

export function optionalUser(db, req) {
  return sessionUser(db, sessionTokenHash(req));
}

export function requireUser(db, req, message = '请先登录') {
  const user = optionalUser(db, req);
  if (!user) throw new HttpError(401, 'UNAUTHORIZED', message);
  return user;
}
