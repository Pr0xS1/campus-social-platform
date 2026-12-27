import { listNotifications, readNotification, readAllNotifications, unreadNotifications } from './notifications.mjs';
import { requireUser } from './auth.mjs';
import { HttpError, readJson } from './http.mjs';

function check(ok, status, code, message) {
  if (!ok) throw new HttpError(status, code, message);
}

function positive(value) {
  check(/^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)), 400, 'BAD_CURSOR', '分页参数无效');
  return Number(value);
}

function pageSize(query) {
  const limit = positive(query.get('limit') ?? '20');
  check(limit <= 50, 400, 'BAD_CURSOR', '分页参数无效');
  return limit;
}

// 同一份权限判断供收件箱、未读统计、会话详情与每次写操作使用。
// 对发起人隐藏“忽略”，无论对方是否打开过请求都显示等待。
const stateSql = `CASE
  WHEN u.banned=1 THEN 'blocked'
  WHEN c.requestState='accepted' OR (
    EXISTS(SELECT 1 FROM follows WHERE followerId=$me AND followeeId=u.id)
    AND EXISTS(SELECT 1 FROM follows WHERE followerId=u.id AND followeeId=$me)
  ) THEN 'direct'
  WHEN c.id IS NULL THEN 'new'
  WHEN c.initiatorId=$me THEN 'waiting'
  WHEN c.requestState='ignored' THEN 'ignored'
  ELSE 'request' END`;

const mine = `WITH mine AS (
  SELECT c.id AS conversationId, u.id AS peerId, m.lastReadMessageId,
    ${stateSql} AS state,
    (SELECT MAX(id) FROM messages WHERE conversationId=c.id) AS lastId
  FROM conversation_members m JOIN conversations c ON c.id=m.conversationId
  JOIN users u ON u.id=CASE WHEN c.userLow=$me THEN c.userHigh ELSE c.userLow END
  WHERE m.userId=$me AND $me IN (c.userLow,c.userHigh)
)`;
const unreadSql = `(SELECT COUNT(*) FROM messages x WHERE x.conversationId=mine.conversationId
  AND x.senderId=mine.peerId AND x.id>mine.lastReadMessageId)`;
const fields = 'id, senderId, kind, text, postId, createdAt';

function describe(row) {
  const { conversationId, peerId, nickname, avatarUrl, state } = row;
  return {
    conversationId, peer: { id: peerId, nickname, avatarUrl }, state,
    canSendText: state !== 'waiting' && state !== 'blocked',
    canShare: state === 'direct',
    canHandleRequest: state === 'request' || state === 'ignored',
  };
}

export function createMessages(db) {
  function chat(me, peer) {
    check(me !== peer, 400, 'SELF_CHAT', '不能给自己发送私信');
    const row = db.prepare(`SELECT c.id AS conversationId, u.id AS peerId, u.nickname, u.avatarUrl,
      c.initiatorId, c.requestState, ${stateSql} AS state
      FROM users u LEFT JOIN conversations c ON c.userLow=min($me,u.id) AND c.userHigh=max($me,u.id)
      WHERE u.id=$peer AND (u.banned=0 OR c.id IS NOT NULL)`).get({ me, peer });
    check(row, 404, 'NO_PEER', '用户不存在或暂时无法访问');
    return row;
  }

  function shareTargets(me, query) {
    const limit = pageSize(query);
    let last = null;
    let peer = '';
    if (query.has('cursor')) {
      const key = /^(\d+):([\w-]{1,100})$/.exec(query.get('cursor'));
      check(key && Number.isSafeInteger(Number(key[1])), 400, 'BAD_CURSOR', '分页参数无效');
      last = Number(key[1]);
      peer = key[2];
    }
    // 从已有会话和我关注的人中去重，再复用私信的直聊判断，包含还没聊过的互关好友。
    const rows = db.prepare(`${mine}, candidates AS (
      SELECT peerId FROM mine
      UNION SELECT followeeId FROM follows WHERE followerId=$me
    ), targets AS (
      SELECT u.id, u.nickname, u.avatarUrl, COALESCE(mine.lastId,0) AS latest
      FROM candidates k JOIN users u ON u.id=k.peerId
      LEFT JOIN mine ON mine.peerId=k.peerId
      LEFT JOIN conversations c ON c.id=mine.conversationId
      WHERE u.id<>$me AND (${stateSql})='direct'
    )
    SELECT * FROM targets WHERE $last IS NULL OR (latest,id)<($last,$peer)
    ORDER BY latest DESC,id DESC LIMIT $size`).all({ me, last, peer, size: limit + 1 });
    const end = rows[limit - 1];
    return {
      items: rows.slice(0, limit).map(({ id, nickname, avatarUrl }) => ({ id, nickname, avatarUrl })),
      nextCursor: rows.length > limit ? end.latest + ':' + end.id : null,
    };
  }

  // 仅在读取时生成缩略信息。不可见的记录不能携带旧的帖子 ID、摘要或图片。
  function withPreviews(items) {
    const ids = [...new Set(items.filter(item => item.kind === 'post' && item.postId).map(item => item.postId))];
    const posts = new Map();
    if (ids.length) {
      const rows = db.prepare(`SELECT p.id, u.nickname AS author,
          substr(p.content,1,120) AS excerpt,
          (SELECT url FROM post_images WHERE postId=p.id ORDER BY position LIMIT 1) AS thumbnail
        FROM posts p JOIN users u ON u.id=p.authorId
        WHERE p.visibility='public' AND p.id IN (${ids.map(() => '?').join(',')})`).all(...ids);
      for (const post of rows) posts.set(post.id, post);
    }
    return items.map(item => {
      if (item.kind !== 'post') return item;
      const post = posts.get(item.postId) ?? null;
      return { ...item, postId: post?.id ?? null, post };
    });
  }

  function counts(me) {
    const totals = db.prepare(`${mine} SELECT
      COALESCE(SUM(CASE WHEN state IN ('direct','blocked') THEN ${unreadSql} ELSE 0 END),0) AS messages,
      COUNT(*) FILTER (WHERE state='request') AS requests FROM mine`).get({ me });
    return { userId: me, ...totals, notifications: unreadNotifications(db, me) };
  }

  function conversations(me, query) {
    const box = query.get('box') ?? 'inbox';
    check(['inbox', 'requests'].includes(box), 400, 'BAD_BOX', '会话分类无效');
    const limit = pageSize(query);
    const cursor = query.has('cursor') ? positive(query.get('cursor')) : null;
    const filter = box === 'requests' ? "state='request'" : "state IN ('direct','waiting','blocked')";
    const rows = db.prepare(`${mine}
      SELECT mine.*, u.nickname, u.avatarUrl, msg.kind, msg.text, msg.createdAt, msg.senderId,
        CASE WHEN state IN ('direct','blocked') THEN ${unreadSql} ELSE 0 END AS unread
      FROM mine JOIN users u ON u.id=mine.peerId JOIN messages msg ON msg.id=mine.lastId
      WHERE ${filter} AND ($cursor IS NULL OR lastId<$cursor)
      ORDER BY lastId DESC LIMIT $size`).all({ me, cursor, size: limit + 1 });
    return {
      items: rows.slice(0, limit).map(row => ({
        ...describe(row), unread: row.unread,
        lastMessage: { id: row.lastId, kind: row.kind, text: row.text, createdAt: row.createdAt, senderId: row.senderId },
      })),
      nextCursor: rows.length > limit ? rows[limit - 1].lastId : null,
    };
  }

  function history(row, query) {
    const limit = pageSize(query);
    check(!(query.has('before') && query.has('after')), 400, 'BAD_CURSOR', '分页参数无效');
    const newer = query.has('after');
    const bound = newer ? 'after' : 'before';
    const cursor = query.has(bound) ? positive(query.get(bound)) : null;
    const rows = db.prepare(`SELECT ${fields} FROM messages WHERE conversationId=?
      AND (? IS NULL OR id ${newer ? '>' : '<'} ?) ORDER BY id ${newer ? 'ASC' : 'DESC'} LIMIT ?`)
      .all(row.conversationId, cursor, cursor, limit + 1);
    const items = rows.slice(0, limit);
    const nextCursor = rows.length > limit ? items.at(-1).id : null;
    if (!newer) items.reverse();
    // 增量请求也检查已加载区间，原帖失效不一定伴随新消息。
    const invalidated = [];
    if (newer && query.has('refreshFrom')) {
      const from = positive(query.get('refreshFrom'));
      const stale = db.prepare(`SELECT m.id FROM messages m
        LEFT JOIN posts p ON p.id=m.postId AND p.visibility='public'
        WHERE m.conversationId=? AND m.id BETWEEN ? AND ? AND m.kind='post' AND p.id IS NULL`)
        .all(row.conversationId, from, cursor);
      for (const entry of stale) invalidated.push(entry.id);
    }
    return { chat: describe(row), items: withPreviews(items), nextCursor, invalidated };
  }

  function advance(id, me, through) {
    db.prepare(`UPDATE conversation_members SET lastReadMessageId=max(lastReadMessageId,?)
      WHERE conversationId=? AND userId=?`).run(through, id, me);
  }

  function decide(id, me, action, now) {
    const accept = action === 'accept';
    db.prepare('UPDATE conversations SET requestState=?, acceptedAt=? WHERE id=?')
      .run(accept ? 'accepted' : 'ignored', accept ? now : null, id);
    // 处理请求时只自动确认首条，互关期间的其他消息按实际阅读位置推进。
    const first = db.prepare('SELECT MIN(id) AS id FROM messages WHERE conversationId=?').get(id);
    advance(id, me, first.id);
  }

  function send(me, row, data) {
    const { kind, clientMessageId } = data;
    const sharing = kind === 'post';
    check(sharing ? !Object.hasOwn(data, 'text') : kind === 'text' && !Object.hasOwn(data, 'postId'),
      400, 'BAD_KIND', '消息类型与内容不匹配');
    const text = !sharing && typeof data.text === 'string' ? data.text.trim() : null;
    const postId = sharing ? data.postId : null;
    if (sharing) {
      check(typeof postId === 'string' && /^[\w-]{1,100}$/.test(postId), 400, 'BAD_POST', '动态 ID 无效');
      check(row.state === 'direct', 403, 'SHARE_FORBIDDEN', '当前无法向该用户转发动态');
      // 当前可见性只有公开或仅本人可见，公开是双方均可读取的唯一情况。
      check(db.prepare("SELECT 1 FROM posts WHERE id=? AND visibility='public'").get(postId),
        404, 'POST_UNAVAILABLE', '原帖已删除或不可见');
    } else {
      check(text && !text.includes('\0') && [...text].length <= 500, 400, 'BAD_TEXT', '私信应为 1 至 500 个字');
    }
    check(typeof clientMessageId === 'string' && /^[\w-]{1,100}$/.test(clientMessageId),
      400, 'BAD_ID', '消息标识无效');
    let id = row.conversationId;
    const existing = db.prepare(`SELECT conversationId, ${fields} FROM messages
      WHERE senderId=? AND clientMessageId=?`).get(me, clientMessageId);
    if (existing) {
      check(existing.conversationId === id && existing.text === text && existing.kind === kind && existing.postId === postId,
        409, 'ID_CONFLICT', '消息标识冲突');
      const { conversationId, ...message } = existing;
      return message;
    }
    check(row.state !== 'waiting', 409, 'WAITING', '等待对方接受消息请求');
    check(row.state !== 'blocked', 403, 'BLOCKED', '当前无法向该用户发送消息');
    const now = new Date().toISOString();
    if (!id) {
      id = db.prepare(`INSERT INTO conversations(userLow,userHigh,initiatorId,createdAt,lastMessageAt)
        VALUES(min(?,?),max(?,?),?,?,?)`).run(me, row.peerId, me, row.peerId, me, now, now).lastInsertRowid;
      db.prepare('INSERT INTO conversation_members(conversationId,userId) VALUES(?,?),(?,?)')
        .run(id, me, id, row.peerId);
    } else if (row.initiatorId !== me && row.requestState !== 'accepted') {
      // 即便通过互关直接开始聊天，双方都发过言后仍保留会话同意。
      decide(id, me, 'accept', now);
    }
    const message = db.prepare(`INSERT INTO messages(conversationId,senderId,kind,text,postId,clientMessageId,createdAt)
      VALUES(?,?,?,?,?,?,?) RETURNING ${fields}`).get(id, me, kind, text, postId, clientMessageId, now);
    db.prepare('UPDATE conversations SET lastMessageAt=? WHERE id=?').run(now, id);
    return message;
  }

  function route(me, path, method, query, data) {
    if (path === '/me/notifications' && method === 'GET') {
      return listNotifications(db, me, query.get('type') ?? 'all', pageSize(query),
        query.has('cursor') ? positive(query.get('cursor')) : null);
    }
    if (path === '/me/notifications/read-all' && method === 'PUT') {
      return readAllNotifications(db, me, data.throughId);
    }
    const notice = path.match(/^\/me\/notifications\/(\d+)\/read$/);
    if (notice && method === 'PUT') return readNotification(db, me, positive(notice[1]));
    if (path === '/me/share-targets' && method === 'GET') return shareTargets(me, query);
    if (path === '/me/unread-counts' && method === 'GET') return counts(me);
    if (path === '/me/conversations' && method === 'GET') return conversations(me, query);
    const match = path.match(/^\/me\/chats\/([\w-]+)(?:\/(messages|request|read))?$/);
    check(match, 404, 'NOT_FOUND', '接口不存在');
    const [, peer, action] = match;
    const row = chat(me, peer);
    const id = row.conversationId;
    if (!action && method === 'GET') return describe(row);
    if (action === 'messages' && method === 'GET') return history(row, query);
    if (action === 'messages' && method === 'POST') {
      const message = send(me, row, data);
      return { message: withPreviews([message])[0], chat: describe(chat(me, peer)) };
    }
    if (action === 'request' && method === 'PUT') {
      check(['ignore', 'accept'].includes(data.action), 400, 'BAD_ACTION', '请求操作无效');
      check(row.state === 'request' || row.state === 'ignored', 403, 'NO_REQUEST', '没有可处理的消息请求');
      decide(id, me, data.action, new Date().toISOString());
      return describe(chat(me, peer));
    }
    if (action === 'read' && method === 'PUT') {
      const through = data.throughMessageId;
      check(Number.isSafeInteger(through) && db.prepare('SELECT 1 FROM messages WHERE conversationId=? AND id=?')
        .get(id, through), 404, 'NO_MESSAGE', '消息不存在或不可见');
      advance(id, me, through);
      return { ok: true };
    }
    throw new HttpError(405, 'METHOD_NOT_ALLOWED', '请求方法错误');
  }

  return async function handleMessages(req, path) {
    const write = req.method !== 'GET';
    const data = write ? await readJson(req, { maxBytes: 8192 }) : null;
    const query = new URL(req.url, 'http://localhost').searchParams;
    // 等待请求体结束后再取得写锁，双端首发、回复与重试按事务顺序判断。
    db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    try {
      const me = requireUser(db, req).id;
      const expected = req.headers['x-litchi-user'];
      check(!expected || expected === me, 401, 'SESSION_CHANGED', '登录账号已更换');
      const result = route(me, path, req.method, query, data);
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };
}
