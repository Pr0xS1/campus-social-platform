function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

const pageSize = 20;

function decodeCursor(cursor, search = false) {
  if (!cursor) return null;
  if (cursor.length > 512 || !/^[\w-]+$/.test(cursor)) fail(400, '分页参数无效');
  let key;
  try {
    key = JSON.parse(Buffer.from(cursor, 'base64url').toString());
  } catch {
    fail(400, '分页参数无效');
  }
  if (!Array.isArray(key) || key.length !== 2 || typeof key[1] !== 'string' || !key[1] ||
      (search ? ![0, 1, 2].includes(key[0]) : typeof key[0] !== 'string' || !Number.isFinite(Date.parse(key[0])))) {
    fail(400, '分页参数无效');
  }
  return key;
}

export function createSocial(db) {
  const lookup = db.prepare(`
    SELECT id, nickname, avatarUrl, bio, interests, banned, followingCount, followerCount,
      EXISTS(SELECT 1 FROM follows WHERE followerId=? AND followeeId=users.id) AS followedByMe
    FROM users WHERE id=?`);
  const following = db.prepare(`
    SELECT u.id, u.nickname, u.avatarUrl FROM follows f JOIN users u ON u.id=f.followeeId
    WHERE f.followerId=? AND u.banned=0 ORDER BY f.createdAt DESC, f.followeeId`);
  const insert = db.prepare(`
    INSERT INTO follows(followerId,followeeId) VALUES(?,?)
    ON CONFLICT(followerId,followeeId) DO NOTHING`);
  const remove = db.prepare('DELETE FROM follows WHERE followerId=? AND followeeId=?');

  // 游客的学号参数始终为空。instr 按字面匹配昵称，% 和 _ 不会变成通配符。
  const search = db.prepare(`
    WITH matches AS (
      SELECT id, CASE WHEN studentId = $number THEN 0
                      WHEN nickname = $term COLLATE NOCASE THEN 1 ELSE 2 END AS priority
      FROM users WHERE role='student' AND banned=0 AND studentId NOT LIKE 'demo:%'
        AND (studentId = $number OR instr(lower(nickname), lower($term)) > 0)
    )
    SELECT u.id, u.nickname, u.avatarUrl, u.bio, u.interests, m.priority,
      EXISTS(SELECT 1 FROM follows WHERE followerId=$viewer AND followeeId=u.id) AS followedByMe,
      (SELECT count(*) FROM matches) AS total
    FROM matches m JOIN users u ON u.id=m.id
    WHERE (m.priority, m.id) > ($rank, $after)
    ORDER BY m.priority, m.id LIMIT $size`);

  function searchUsers({ keyword, cursor = null, limit = pageSize }, viewerId) {
    const term = typeof keyword === 'string' && keyword.trim();
    if (!term || term.length > 24 || term.includes('\0')) fail(400, '请输入 1 至 24 字的学号或昵称');
    if (!Number.isInteger(limit) || limit < 1 || limit > pageSize) fail(400, '分页大小无效');
    if (cursor !== null && (typeof cursor !== 'string' || !cursor)) fail(400, '分页参数无效');
    const [rank, after] = decodeCursor(cursor, true) ?? [-1, ''];
    const isNumber = /^\d{6,16}$/.test(term);
    const rows = search.all({
      term, number: viewerId && isNumber ? term : null, viewer: viewerId ?? null,
      rank, after, size: limit + 1,
    });
    const last = rows[limit - 1];
    return {
      items: rows.slice(0, limit).map(row => ({
        id: row.id, nickname: row.nickname, avatarUrl: row.avatarUrl, bio: row.bio,
        interests: JSON.parse(row.interests), followedByMe: Boolean(row.followedByMe),
        isMe: row.id === viewerId, matchType: row.priority === 0 ? 'studentId' : 'nickname',
      })),
      total: rows[0]?.total ?? 0,
      loginForStudentId: !viewerId && isNumber,
      nextCursor: rows.length > limit
        ? Buffer.from(JSON.stringify([last.priority, last.id])).toString('base64url') : null,
    };
  }

  function author(id, viewerId) {
    const row = lookup.get(viewerId ?? null, id);
    if (!row || row.banned) fail(404, '用户不存在或暂时无法访问');
    return row;
  }

  function stats(id, viewerId) {
    const { followingCount, followerCount, followedByMe } = author(id, viewerId);
    return { followingCount, followerCount, followedByMe: Boolean(followedByMe) };
  }

  function listConnections(id, kind, cursor) {
    if (!db.prepare('SELECT 1 FROM users WHERE id=? AND banned=0').get(id)) {
      fail(404, '用户不存在或暂时无法访问');
    }
    // 只在两个固定方向中选择列名。同一毫秒内的关系按对方 ID 稳定排序。
    const [owner, peer] = kind === 'following'
      ? ['followerId', 'followeeId'] : ['followeeId', 'followerId'];
    const key = decodeCursor(cursor);
    const after = key ? `AND (f.createdAt, f.${peer}) < (?, ?)` : '';
    const rows = db.prepare(`
      SELECT u.id, u.nickname, u.avatarUrl, f.createdAt
      FROM follows f JOIN users u ON u.id=f.${peer}
      WHERE f.${owner}=? AND u.banned=0 ${after}
      ORDER BY f.createdAt DESC, f.${peer} DESC LIMIT ?`)
      .all(id, ...(key ?? []), pageSize + 1);
    const last = rows[pageSize - 1];
    const nextCursor = rows.length > pageSize
      ? Buffer.from(JSON.stringify([last.createdAt, last.id])).toString('base64url') : null;
    const items = rows.slice(0, pageSize).map(({ id, nickname, avatarUrl }) => ({ id, nickname, avatarUrl }));
    return { items, nextCursor };
  }

  function setFollow(viewerId, id, follow) {
    if (id === viewerId) fail(400, '不能关注自己');
    db.exec('BEGIN IMMEDIATE');
    try {
      const target = author(id, viewerId);
      if (follow && !target.followedByMe) {
        const viewer = author(viewerId, viewerId);
        if (viewer.followingCount >= 1000) fail(409, '关注人数已达上限（1000人），请先取消部分关注');
        insert.run(viewerId, id);
      } else if (!follow) {
        remove.run(viewerId, id);
      }
      // 触发器已完成双方计数更新，在同一个事务内读取最终状态。
      const result = stats(id, viewerId);
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  return { author, stats, searchUsers, setFollow, listConnections, listFollowing: id => following.all(id) };
}
