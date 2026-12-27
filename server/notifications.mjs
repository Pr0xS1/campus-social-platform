import { HttpError } from './http.mjs';

// 列表、角标和已读操作使用相同的可见范围。父评论被删除时，子回复仍然有效。
const joins = `FROM notifications n
  JOIN posts p ON p.id=n.postId
  LEFT JOIN comments c ON c.id=n.commentId AND c.postId=p.id`;
const visible = `n.recipientId=$me AND (p.visibility='public' OR p.authorId=$me)
  AND (n.type='like' OR (c.id IS NOT NULL AND c.deletedAt IS NULL))`;

export function unreadNotifications(db, me) {
  return db.prepare(`SELECT COUNT(*) AS count ${joins} WHERE ${visible} AND n.readAt IS NULL`).get({ me }).count;
}

export function listNotifications(db, me, type, limit, cursor) {
  if (!['all', 'likes', 'comments'].includes(type)) {
    throw new HttpError(400, 'BAD_FILTER', '通知分类无效');
  }
  const filter = type === 'likes' ? "AND n.type='like'" : type === 'comments' ? "AND n.type IN ('comment','reply')" : '';
  // 快照上界跨分类，不能用当前筛选结果的第一条或客户端时间代替。
  const { throughId } = db.prepare(`SELECT COALESCE(MAX(n.id),0) AS throughId ${joins} WHERE ${visible}`).get({ me });
  const rows = db.prepare(`SELECT n.id,n.type,n.createdAt,n.readAt,n.actorId,u.nickname,u.avatarUrl,
      n.postId,substr(p.content,1,120) AS excerpt,
      (SELECT url FROM post_images WHERE postId=p.id ORDER BY position LIMIT 1) AS thumbnail,
      n.commentId,c.rootId,substr(c.content,1,160) AS content,
      c.parentId,parent.deletedAt AS parentDeleted,substr(parent.content,1,100) AS parentText
    ${joins}
    JOIN users u ON u.id=n.actorId
    LEFT JOIN comments parent ON parent.id=c.parentId AND parent.postId=p.id
    WHERE ${visible} ${filter} AND ($cursor IS NULL OR n.id<$cursor)
    ORDER BY n.id DESC LIMIT $size`).all({ me, cursor, size: limit + 1 });
  const items = rows.slice(0, limit).map(row => ({
    id: row.id, type: row.type, createdAt: row.createdAt, readAt: row.readAt,
    actor: { id: row.actorId, nickname: row.nickname, avatarUrl: row.avatarUrl },
    post: { id: row.postId, excerpt: row.excerpt, thumbnail: row.thumbnail },
    commentId: row.commentId, rootId: row.rootId, content: row.content,
    parent: row.parentId ? { deleted: !!row.parentDeleted, content: row.parentDeleted ? null : row.parentText } : null,
  }));
  return {
    items, nextCursor: rows.length > limit ? items.at(-1).id : null,
    throughId, unread: unreadNotifications(db, me),
  };
}

export function readNotification(db, me, id) {
  const item = db.prepare(`SELECT n.id ${joins} WHERE ${visible} AND n.id=$id`).get({ me, id });
  if (!item) throw new HttpError(404, 'NOT_FOUND', '通知不存在或已失效');
  db.prepare('UPDATE notifications SET readAt=? WHERE recipientId=? AND id=? AND readAt IS NULL')
    .run(new Date().toISOString(), me, id);
  return { unread: unreadNotifications(db, me) };
}

export function readAllNotifications(db, me, throughId) {
  if (!Number.isSafeInteger(throughId) || throughId < 0) {
    throw new HttpError(400, 'BAD_SNAPSHOT', '通知序号无效');
  }
  db.prepare(`UPDATE notifications SET readAt=$now WHERE id IN (
    SELECT n.id ${joins} WHERE ${visible} AND n.id<=$throughId AND n.readAt IS NULL
  )`).run({ me, throughId, now: new Date().toISOString() });
  return { unread: unreadNotifications(db, me) };
}
