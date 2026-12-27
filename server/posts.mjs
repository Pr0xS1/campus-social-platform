import { readPreview } from './image-preview.mjs';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { optionalUser, requireUser } from './auth.mjs';
import {
  HttpError,
  assertSameOrigin,
  readJson,
  readRawBody,
  sendError,
  sendJson,
} from './http.mjs';

export const POST_LIMITS = Object.freeze({
  contentMaxLength: 2000,
  commentMaxLength: 500,
  maxImages: 9,
  maxImageBytes: 5 * 1024 * 1024,
  defaultPageSize: 20,
  maxPageSize: 50,
});

const EXTENSION_BY_MIME = Object.freeze({
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
});
const MIME_BY_EXTENSION = Object.freeze({
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
});

const POST_COLUMNS = `p.id, p.authorId, p.content, p.visibility, p.createdAt,
  u.nickname, u.avatarUrl,
  (SELECT COUNT(*) FROM likes lk WHERE lk.postId = p.id) AS likeCount,
  (SELECT COUNT(*) FROM comments cm WHERE cm.postId = p.id AND cm.deletedAt IS NULL) AS commentCount`;
// 操作栏取访问者状态，独立于动态作者及主页主人。游客绑定 null。
const VIEWER_FLAGS = `EXISTS(SELECT 1 FROM likes WHERE postId=p.id AND userId=?) AS likedByMe,
  EXISTS(SELECT 1 FROM bookmarks WHERE postId=p.id AND userId=?) AS bookmarkedByMe`;
const POST_SELECT = `SELECT ${POST_COLUMNS}, ${VIEWER_FLAGS}`;

// 仅引用直接上级，避免把整条回复链嵌套进每一条评论。
const REPLY_COLUMNS = `c.parentId, c.rootId, target.deletedAt AS targetDeletedAt,
  target.content AS targetContent, recipient.id AS targetAuthorId,
  recipient.nickname AS targetNickname, recipient.avatarUrl AS targetAvatarUrl`;
const REPLY_JOINS = `LEFT JOIN comments target ON target.id = c.parentId AND target.postId = c.postId
  LEFT JOIN users recipient ON recipient.id = target.authorId AND target.deletedAt IS NULL`;
const COMMENT_SELECT = `SELECT c.id, c.postId, c.content, c.createdAt, c.deletedAt,
    u.id AS authorId, u.nickname, u.avatarUrl, ${REPLY_COLUMNS}
  FROM comments c JOIN users u ON u.id = c.authorId ${REPLY_JOINS}`;

function commentContext(row) {
  const { parentId, rootId } = row;
  let replyTo = null;
  if (parentId !== null) {
    replyTo = { id: parentId, deletedAt: row.targetDeletedAt };
    if (row.targetDeletedAt === null) {
      replyTo.content = row.targetContent;
      replyTo.author = { id: row.targetAuthorId, nickname: row.targetNickname, avatarUrl: row.targetAvatarUrl };
    }
  }
  return { parentId, rootId, replyTo };
}

function commentFromRow(row) {
  return {
    id: row.id, author: authorFromRow(row), content: row.content,
    createdAt: row.createdAt, ...commentContext(row),
  };
}

function validation(message) {
  return new HttpError(400, 'VALIDATION_ERROR', message);
}

function isHttpImageUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname);
  } catch {
    return false;
  }
}

function detectImageType(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buffer.length >= 6) {
    const signature = buffer.subarray(0, 6).toString('ascii');
    if (signature === 'GIF87a' || signature === 'GIF89a') return 'image/gif';
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
      && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

function encodeCursor(row) {
  return Buffer.from(JSON.stringify({ createdAt: row.createdAt, id: row.id })).toString('base64url');
}

function decodeCursor(value) {
  if (!value) return null;
  if (typeof value !== 'string' || value.length > 512 || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw validation('分页游标无效');
  }
  let data;
  try {
    data = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    throw validation('分页游标无效');
  }
  if (!data || typeof data !== 'object' || typeof data.id !== 'string' || !data.id
      || typeof data.createdAt !== 'string' || Number.isNaN(Date.parse(data.createdAt))) {
    throw validation('分页游标无效');
  }
  return { createdAt: data.createdAt, id: data.id };
}

function parseLimit(searchParams) {
  const raw = searchParams.get('limit');
  if (raw === null) return POST_LIMITS.defaultPageSize;
  if (!/^\d+$/.test(raw)) throw validation(`limit 必须是 1 至 ${POST_LIMITS.maxPageSize} 的整数`);
  const limit = Number(raw);
  if (limit < 1 || limit > POST_LIMITS.maxPageSize) {
    throw validation(`limit 必须是 1 至 ${POST_LIMITS.maxPageSize} 的整数`);
  }
  return limit;
}

function isVisible(post, viewerId) {
  return post.visibility === 'public' || (viewerId != null && post.authorId === viewerId);
}

function authorFromRow(row) {
  return { id: row.authorId, nickname: row.nickname, avatarUrl: row.avatarUrl };
}

function normalizeDraft(db, user, data) {
  const { content = '', imageUrls = [], visibility = 'public' } = data;
  if (typeof content !== 'string') throw validation('动态正文格式不正确');
  const normalizedContent = content.trim();
  if (normalizedContent.length > POST_LIMITS.contentMaxLength) {
    throw validation(`动态正文不能超过 ${POST_LIMITS.contentMaxLength} 字`);
  }
  if (!Array.isArray(imageUrls)) throw validation('图片列表格式不正确');
  if (imageUrls.length > POST_LIMITS.maxImages) {
    throw validation(`最多添加 ${POST_LIMITS.maxImages} 张图片`);
  }
  if (!normalizedContent && imageUrls.length === 0) throw validation('请填写正文或添加图片');
  if (visibility !== 'public' && visibility !== 'private') throw validation('可见范围不正确');
  if (imageUrls.some((url) => typeof url !== 'string')) throw validation('图片地址格式不正确');

  const normalizedUrls = imageUrls.map((url) => url.trim());
  for (const url of normalizedUrls) {
    if (!url) throw validation('图片地址不能为空');
    if (url.startsWith('/uploads/')) {
      const upload = db.prepare('SELECT userId FROM uploads WHERE url=?').get(url);
      if (!upload || upload.userId !== user.id) {
        throw validation('图片不存在或不属于当前账号，请重新上传');
      }
    } else if (!isHttpImageUrl(url)) {
      throw validation('图片地址无效：只接受本站上传地址或 http/https 图片链接');
    }
  }
  return { content: normalizedContent, imageUrls: normalizedUrls, visibility };
}

function normalizeComment(content) {
  if (typeof content !== 'string') throw validation('评论格式不正确');
  const normalized = content.trim();
  if (!normalized) throw validation('评论内容不能为空');
  if (normalized.length > POST_LIMITS.commentMaxLength) {
    throw validation(`评论不能超过 ${POST_LIMITS.commentMaxLength} 字`);
  }
  return normalized;
}

export function createPosts(db, { uploadDir }) {
  if (!uploadDir) throw new Error('createPosts requires an upload directory');
  const uploadRoot = resolve(uploadDir);

  function findPost(postId) {
    return db.prepare('SELECT id, authorId, content, visibility, createdAt FROM posts WHERE id=?').get(postId) ?? null;
  }

  function readImageMap(postIds) {
    const map = new Map();
    if (!postIds.length) return map;
    const placeholders = postIds.map(() => '?').join(',');
    const rows = db.prepare(`SELECT postId, url FROM post_images
      WHERE postId IN (${placeholders}) ORDER BY postId, position`).all(...postIds);
    for (const row of rows) {
      if (!map.has(row.postId)) map.set(row.postId, []);
      map.get(row.postId).push(row.url);
    }
    return map;
  }

  function summaryFromRow(row, images, viewerId) {
    return {
      id: row.id,
      author: authorFromRow(row),
      content: row.content,
      imageUrls: images.get(row.id) ?? [],
      visibility: row.visibility,
      likeCount: Number(row.likeCount) || 0,
      commentCount: Number(row.commentCount) || 0,
      likedByMe: viewerId == null ? false : Boolean(row.likedByMe),
      bookmarkedByMe: Boolean(row.bookmarkedByMe),
      createdAt: row.createdAt,
    };
  }

  function listPosts({ followingOnly = false, viewerId = null, authorId = null, cursor = null, limit = POST_LIMITS.defaultPageSize }) {
    const params = [viewerId, viewerId];
    const where = [];
    if (followingOnly) {
      where.push("p.visibility = 'public' AND u.banned = 0");
      where.push('EXISTS (SELECT 1 FROM follows f WHERE f.followerId=? AND f.followeeId=p.authorId)');
      params.push(viewerId);
    } else if (viewerId == null) {
      where.push("p.visibility = 'public'");
    } else {
      where.push("(p.visibility = 'public' OR p.authorId = ?)");
      params.push(viewerId);
    }
    if (authorId != null) {
      where.push('p.authorId = ?');
      params.push(authorId);
    }
    if (cursor) {
      where.push('(p.createdAt < ? OR (p.createdAt = ? AND p.id < ?))');
      params.push(cursor.createdAt, cursor.createdAt, cursor.id);
    }
    const rows = db.prepare(`${POST_SELECT}
      FROM posts p JOIN users u ON u.id = p.authorId
      WHERE ${where.join(' AND ')}
      ORDER BY p.createdAt DESC, p.id DESC
      LIMIT ?`).all(...params, limit + 1);
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const images = readImageMap(pageRows.map((row) => row.id));
    return {
      items: pageRows.map((row) => summaryFromRow(row, images, viewerId)),
      nextCursor: hasMore ? encodeCursor(pageRows[pageRows.length - 1]) : null,
    };
  }

  function readThread(postId) {
    const rows = db.prepare(`${COMMENT_SELECT}
      WHERE c.postId=? ORDER BY c.createdAt ASC, c.id ASC`).all(postId);
    const comments = [];
    const removed = new Map();
    for (const row of rows) {
      if (row.deletedAt === null) {
        comments.push(commentFromRow(row));
      } else {
        const { id, parentId, rootId, createdAt, deletedAt } = row;
        removed.set(id, { id, parentId, rootId, createdAt, deletedAt });
      }
    }
    // 仅保留有效回复所需的已删除祖先。占位单独返回，不影响旧页面的评论数和作者链接。
    const needed = new Set();
    for (const comment of comments) {
      let parent = removed.get(comment.parentId);
      while (parent && !needed.has(parent.id)) {
        needed.add(parent.id);
        parent = removed.get(parent.parentId);
      }
    }
    const deletedComments = [...removed.values()].filter(row => needed.has(row.id));
    return { comments, deletedComments };
  }

  function getPostDetail(postId, viewerId) {
    const stored = findPost(postId);
    if (!stored || !isVisible(stored, viewerId)) return null;
    const params = [viewerId, viewerId, postId];
    const row = db.prepare(`${POST_SELECT}
      FROM posts p JOIN users u ON u.id = p.authorId WHERE p.id=?`).get(...params);
    if (!row) return null;
    const thread = readThread(postId);
    return {
      ...summaryFromRow(row, readImageMap([row.id]), viewerId),
      ...thread,
      commentCount: thread.comments.length,
    };
  }

  function getLikeState(postId) {
    const row = db.prepare('SELECT COUNT(*) AS likeCount FROM likes WHERE postId=?').get(postId);
    return Number(row.likeCount) || 0;
  }

  function activityCounts(ownerId, privateOwner) {
    const visible = "(p.visibility='public' OR p.authorId=?)";
    const count = (from, owner) => db.prepare(
      `SELECT COUNT(*) AS n FROM ${from} WHERE ${owner}=? AND ${visible}`
    ).get(ownerId, privateOwner).n;
    const { comments, replies } = db.prepare(`SELECT COUNT(*) AS comments, COUNT(c.parentId) AS replies
      FROM comments c JOIN posts p ON p.id=c.postId
      WHERE c.authorId=? AND c.deletedAt IS NULL AND ${visible}`).get(ownerId, privateOwner);
    const counts = {
      notes: count('posts p', 'p.authorId'), comments, replies,
      likes: count('likes l JOIN posts p ON p.id=l.postId', 'l.userId'),
    };
    if (privateOwner) counts.bookmarks = count('bookmarks b JOIN posts p ON p.id=b.postId', 'b.userId');
    return counts;
  }

  function listReactions({ ownerId, viewerId, privateOwner, cursor, limit }, bookmark) {
    const table = bookmark ? 'bookmarks' : 'likes';
    const params = [viewerId, viewerId, ownerId, privateOwner];
    let after = '';
    if (cursor) {
      after = ' AND (mine.createdAt < ? OR (mine.createdAt = ? AND p.id < ?))';
      params.push(cursor.createdAt, cursor.createdAt, cursor.id);
    }
    const rows = db.prepare(`${POST_SELECT}, mine.createdAt AS savedAt
      FROM ${table} mine JOIN posts p ON p.id = mine.postId JOIN users u ON u.id = p.authorId
      WHERE mine.userId=? AND (p.visibility='public' OR p.authorId=?)
      ${after}
      ORDER BY mine.createdAt DESC, p.id DESC
      LIMIT ?`).all(...params, limit + 1);
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const images = readImageMap(pageRows.map((row) => row.id));
    return {
      items: pageRows.map((row) => summaryFromRow(row, images, viewerId)),
      nextCursor: hasMore ? encodeCursor({ createdAt: pageRows[pageRows.length - 1].savedAt, id: pageRows[pageRows.length - 1].id }) : null,
    };
  }

  function listComments({ ownerId, viewerId, privateOwner, cursor, limit }, type) {
    if (!['all', 'post', 'reply'].includes(type)) throw validation('评论分类应为 all、post 或 reply');
    const category = type === 'post' ? 'AND c.parentId IS NULL'
      : type === 'reply' ? 'AND c.parentId IS NOT NULL' : '';
    const params = [viewerId, viewerId, ownerId, privateOwner];
    let after = '';
    if (cursor) {
      after = ' AND (c.createdAt < ? OR (c.createdAt = ? AND c.id < ?))';
      params.push(cursor.createdAt, cursor.createdAt, cursor.id);
    }
    const rows = db.prepare(`SELECT c.id AS commentId, c.content AS commentContent, c.createdAt AS commentCreatedAt,
        ${REPLY_COLUMNS}, ${POST_COLUMNS}, ${VIEWER_FLAGS}
      FROM comments c JOIN posts p ON p.id = c.postId JOIN users u ON u.id = p.authorId
      ${REPLY_JOINS}
      WHERE c.authorId=? AND c.deletedAt IS NULL AND (p.visibility='public' OR p.authorId=?)
        ${category} ${after}
      ORDER BY c.createdAt DESC, c.id DESC
      LIMIT ?`).all(...params, limit + 1);
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const images = readImageMap(pageRows.map((row) => row.id));
    return {
      items: pageRows.map((row) => ({
        id: row.commentId,
        content: row.commentContent,
        createdAt: row.commentCreatedAt,
        ...commentContext(row),
        post: summaryFromRow(row, images, viewerId),
      })),
      nextCursor: hasMore ? encodeCursor({ createdAt: pageRows[pageRows.length - 1].commentCreatedAt, id: pageRows[pageRows.length - 1].commentId }) : null,
    };
  }

  // 请求体已读完，持有写锁期间不等待网络。校验、写入和计数使用同一个事务。
  function writeComment(postId, viewerId, change) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const post = findPost(postId);
      if (!post || !isVisible(post, viewerId)) {
        throw new HttpError(404, 'NOT_FOUND', '动态不存在或不可见');
      }
      const result = change();
      const { commentCount } = db.prepare(`SELECT COUNT(*) AS commentCount FROM comments
        WHERE postId=? AND deletedAt IS NULL`).get(postId);
      db.exec('COMMIT');
      return { ...result, commentCount };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function addComment(postId, viewerId, data) {
    const content = normalizeComment(data.content);
    const { parentId = null, clientCommentId = null } = data;
    if (clientCommentId !== null && (typeof clientCommentId !== 'string' || !/^[\w-]{1,100}$/.test(clientCommentId))) {
      throw validation('评论标识无效');
    }
    if (parentId !== null && (typeof parentId !== 'string' || !parentId.trim() || parentId.length > 100)) {
      throw validation('回复目标 ID 格式不正确');
    }
    return writeComment(postId, viewerId, () => {
      if (clientCommentId !== null) {
        const previous = db.prepare(`${COMMENT_SELECT} WHERE c.authorId=? AND c.clientCommentId=?`)
          .get(viewerId, clientCommentId);
        if (previous) {
          if (previous.postId !== postId || previous.deletedAt || previous.content !== content || previous.parentId !== parentId) {
            throw new HttpError(409, 'COMMENT_CONFLICT', '评论标识冲突');
          }
          return { comment: commentFromRow(previous) };
        }
      }
      let rootId = null;
      if (parentId !== null) {
        const parent = db.prepare('SELECT id, rootId, deletedAt FROM comments WHERE postId=? AND id=?')
          .get(postId, parentId);
        if (!parent) throw new HttpError(404, 'NOT_FOUND', '回复目标不存在或不可见');
        if (parent.deletedAt !== null) throw new HttpError(409, 'COMMENT_DELETED', '该评论已删除，无法回复');
        rootId = parent.rootId ?? parent.id;
      }
      const id = randomUUID();
      db.prepare(`INSERT INTO comments(id, postId, authorId, content, createdAt, parentId, rootId, clientCommentId)
        VALUES(?,?,?,?,?,?,?,?)`).run(id, postId, viewerId, content, new Date().toISOString(), parentId, rootId, clientCommentId);
      const row = db.prepare(`${COMMENT_SELECT} WHERE c.id=?`).get(id);
      return { comment: commentFromRow(row) };
    });
  }

  function deleteComment(postId, viewerId, id) {
    return writeComment(postId, viewerId, () => {
      const row = db.prepare('SELECT authorId FROM comments WHERE postId=? AND id=? AND deletedAt IS NULL')
        .get(postId, id);
      if (!row) throw new HttpError(404, 'NOT_FOUND', '评论不存在或已删除');
      if (row.authorId !== viewerId) throw new HttpError(403, 'FORBIDDEN', '只能删除自己发表的评论');
      const deletedAt = new Date().toISOString();
      db.prepare("UPDATE comments SET content='', deletedAt=? WHERE id=?").run(deletedAt, id);
      return { id, deletedAt };
    });
  }

  async function uploadImage(req) {
    const user = requireUser(db, req, '请先登录后再上传图片');
    const contentType = String(req.headers['content-type'] || '');
    if (!/^multipart\/form-data\s*;/i.test(contentType)) {
      throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', '上传接口只接受 multipart/form-data');
    }
    const raw = await readRawBody(req, POST_LIMITS.maxImageBytes + 256 * 1024);
    let form;
    try {
      const request = new Request('http://litchi.local/api/uploads', {
        method: 'POST',
        headers: { 'content-type': contentType },
        body: raw,
      });
      form = await request.formData();
    } catch {
      throw new HttpError(400, 'VALIDATION_ERROR', '上传表单格式错误');
    }
    const files = form.getAll('image');
    if (files.length !== 1 || typeof files[0] === 'string') {
      throw new HttpError(400, 'VALIDATION_ERROR', '每次请选择一张图片，表单字段名为 image');
    }
    const file = files[0];
    if (file.size === 0) throw validation('不能上传空文件');
    if (file.size > POST_LIMITS.maxImageBytes) {
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', '单张图片不能超过 5 MB');
    }
    const declared = String(file.type || '').toLowerCase();
    if (!EXTENSION_BY_MIME[declared]) throw validation('仅支持 JPEG、PNG、WebP 或 GIF 图片');
    const buffer = Buffer.from(await file.arrayBuffer());
    const detected = detectImageType(buffer);
    if (!detected) throw validation('文件内容不是受支持的图片格式');
    if (detected !== declared) throw validation('图片内容与声明的文件类型不一致');

    const id = randomUUID();
    const extension = EXTENSION_BY_MIME[detected];
    const filename = id + extension;
    const url = '/uploads/' + filename;
    await mkdir(uploadRoot, { recursive: true });
    const filePath = join(uploadRoot, filename);
    await writeFile(filePath, buffer, { flag: 'wx' });
    try {
      db.prepare(`INSERT INTO uploads(id, userId, url, mime, size, createdAt)
        VALUES(?,?,?,?,?,?)`).run(id, user.id, url, detected, buffer.length, new Date().toISOString());
    } catch (error) {
      await rm(filePath, { force: true }).catch(() => {});
      throw error;
    }
    return { url, mime: detected, size: buffer.length };
  }

  async function handleApi(req, res) {
    try {
      if (req.method !== 'GET') assertSameOrigin(req);
      const url = new URL(req.url, 'http://litchi.local');
      const path = url.pathname;
      if (path === '/api/uploads') {
        if (req.method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', '该接口只支持 POST');
        return sendJson(res, 201, { data: await uploadImage(req) });
      }
      const followingOnly = path === '/api/feeds/following';
      if (followingOnly && req.method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', '该接口只支持 GET');
      if (path === '/api/posts' || followingOnly) {
        if (req.method === 'GET') {
          if (url.searchParams.has('scope') && url.searchParams.get('scope') !== 'all') {
            throw validation('scope 只支持 all');
          }
          const authorId = url.searchParams.get('authorId') || null;
          if (authorId && authorId.length > 100) throw validation('authorId 格式不正确');
          const viewer = followingOnly ? requireUser(db, req) : optionalUser(db, req);
          const page = listPosts({
            followingOnly,
            viewerId: viewer?.id ?? null,
            authorId,
            cursor: decodeCursor(url.searchParams.get('cursor')),
            limit: parseLimit(url.searchParams),
          });
          return sendJson(res, 200, { data: page });
        }
        if (req.method === 'POST') {
          const user = requireUser(db, req, '请先登录后再发布动态');
          const data = await readJson(req);
          const draft = normalizeDraft(db, user, data);
          const id = randomUUID();
          const createdAt = new Date().toISOString();
          db.exec('BEGIN IMMEDIATE');
          try {
            db.prepare('INSERT INTO posts(id, authorId, content, visibility, createdAt) VALUES(?,?,?,?,?)')
              .run(id, user.id, draft.content, draft.visibility, createdAt);
            const insertImage = db.prepare('INSERT INTO post_images(postId, url, position) VALUES(?,?,?)');
            draft.imageUrls.forEach((imageUrl, index) => insertImage.run(id, imageUrl, index));
            db.exec('COMMIT');
          } catch (error) {
            try { db.exec('ROLLBACK'); } catch {}
            throw error;
          }
          return sendJson(res, 201, { data: getPostDetail(id, user.id) });
        }
        throw new HttpError(405, 'METHOD_NOT_ALLOWED', '该接口只支持 GET 或 POST');
      }
      const activity = path.match(/^\/api\/(me|users\/([\w-]+))\/(likes|comments|activity-counts|bookmarks)$/);
      if (activity) {
        const [, scope, profileId, section] = activity;
        const own = scope === 'me';
        if (!own && (section === 'bookmarks' ||
            !db.prepare('SELECT 1 FROM users WHERE id=? AND banned=0').get(profileId))) {
          throw new HttpError(404, 'NOT_FOUND', '用户不存在或暂时无法访问');
        }
        if (req.method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', '该接口只支持 GET');
        const viewerId = (own ? requireUser(db, req) : optionalUser(db, req))?.id ?? null;
        const ownerId = own ? viewerId : profileId;
        // 只有 /me 可包含自己的私密帖。即便本人访问公开路由也只返回公开记录。
        const privateOwner = own ? viewerId : null;
        if (section === 'activity-counts') {
          return sendJson(res, 200, { data: activityCounts(ownerId, privateOwner) });
        }
        const options = { ownerId, viewerId, privateOwner,
          cursor: decodeCursor(url.searchParams.get('cursor')), limit: parseLimit(url.searchParams) };
        const page = section === 'comments'
          ? listComments(options, url.searchParams.get('type') ?? 'all')
          : listReactions(options, section === 'bookmarks');
        return sendJson(res, 200, { data: page });
      }

      const postMatch = path.match(/^\/api\/posts\/([^/]+)$/);
      if (postMatch) {
        let postId;
        try { postId = decodeURIComponent(postMatch[1]); } catch { throw validation('动态 ID 格式不正确'); }
        if (req.method === 'GET') {
          const viewer = optionalUser(db, req);
          const detail = getPostDetail(postId, viewer?.id ?? null);
          if (!detail) throw new HttpError(404, 'NOT_FOUND', '动态不存在或不可见');
          return sendJson(res, 200, { data: detail });
        }
        if (req.method === 'DELETE') {
          const user = requireUser(db, req, '请先登录后再删除动态');
          const stored = findPost(postId);
          if (!stored || (!isVisible(stored, user.id))) {
            throw new HttpError(404, 'NOT_FOUND', '动态不存在或不可见');
          }
          if (stored.authorId !== user.id) {
            throw new HttpError(403, 'FORBIDDEN', '只能删除自己发布的动态');
          }
          const result = db.prepare('DELETE FROM posts WHERE id=?').run(postId);
          if (!result.changes) throw new HttpError(404, 'NOT_FOUND', '动态不存在或不可见');
          return sendJson(res, 200, { data: { id: postId } });
        }
        throw new HttpError(405, 'METHOD_NOT_ALLOWED', '该接口只支持 GET 或 DELETE');
      }

      const reactionMatch = path.match(/^\/api\/posts\/([^/]+)\/(like|bookmark)$/);
      if (reactionMatch) {
        let postId;
        try { postId = decodeURIComponent(reactionMatch[1]); } catch { throw validation('动态 ID 格式不正确'); }
        if (req.method !== 'PUT' && req.method !== 'DELETE') {
          throw new HttpError(405, 'METHOD_NOT_ALLOWED', '该接口只支持 PUT 或 DELETE');
        }
        const bookmark = reactionMatch[2] === 'bookmark';
        const table = bookmark ? 'bookmarks' : 'likes';
        const user = requireUser(db, req, bookmark ? '请先登录后再收藏' : '请先登录后再点赞');
        const stored = findPost(postId);
        if (!stored || !isVisible(stored, user.id)) {
          throw new HttpError(404, 'NOT_FOUND', '动态不存在或不可见');
        }
        if (req.method === 'PUT') {
          db.prepare(`INSERT OR IGNORE INTO ${table}(postId, userId, createdAt) VALUES(?,?,?)`)
            .run(postId, user.id, new Date().toISOString());
        } else {
          db.prepare(`DELETE FROM ${table} WHERE postId=? AND userId=?`).run(postId, user.id);
        }
        if (bookmark) return sendJson(res, 200, { data: { bookmarkedByMe: req.method === 'PUT' } });
        const likeCount = getLikeState(postId);
        return sendJson(res, 200, { data: { likedByMe: req.method === 'PUT', likeCount } });
      }

      const commentsMatch = path.match(/^\/api\/posts\/([^/]+)\/comments(?:\/([^/]+))?$/);
      if (commentsMatch) {
        const deleting = commentsMatch[2] !== undefined;
        const method = deleting ? 'DELETE' : 'POST';
        if (req.method !== method) throw new HttpError(405, 'METHOD_NOT_ALLOWED', `该接口只支持 ${method}`);
        let postId, commentId;
        try {
          postId = decodeURIComponent(commentsMatch[1]);
          if (deleting) commentId = decodeURIComponent(commentsMatch[2]);
        } catch {
          throw validation('动态或评论 ID 格式不正确');
        }
        const user = requireUser(db, req, deleting ? '请先登录后再删除评论' : '请先登录后再评论');
        if (deleting) return sendJson(res, 200, { data: deleteComment(postId, user.id, commentId) });
        const data = await readJson(req);
        return sendJson(res, 201, { data: addComment(postId, user.id, data) });
      }

      throw new HttpError(404, 'NOT_FOUND', '接口不存在');
    } catch (error) {
      sendError(res, error);
    }
  }

  async function serveUpload(req, res) {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', '该地址只支持 GET');
      const { pathname, searchParams } = new URL(req.url, 'http://litchi.local');
      const match = pathname.match(/^\/uploads\/([0-9a-f-]+\.(?:jpg|png|webp|gif))$/i);
      if (!match) throw new HttpError(404, 'NOT_FOUND', '文件不存在');
      const record = db.prepare('SELECT userId, mime FROM uploads WHERE url=?').get(pathname);
      if (!record) throw new HttpError(404, 'NOT_FOUND', '文件不存在');
      const hasPublicReference = Boolean(db.prepare(`SELECT 1 FROM post_images pi
        JOIN posts p ON p.id = pi.postId
        WHERE pi.url=? AND p.visibility='public' LIMIT 1`).get(pathname));
      const viewer = optionalUser(db, req);
      if (!hasPublicReference && viewer?.id !== record.userId) {
        throw new HttpError(404, 'NOT_FOUND', '文件不存在');
      }
      const download = searchParams.get('download') === '1';
      const size = searchParams.get('size');
      const preview = !download && (size === 'preview' || size === 'thumb');
      let data;
      try {
        data = preview ? await readPreview(uploadRoot, match[1], size) : await readFile(join(uploadRoot, match[1]));
      } catch (error) {
        if (error.code === 'ENOENT') throw new HttpError(404, 'NOT_FOUND', '文件不存在');
        throw error;
      }
      res.writeHead(200, {
        ...(download && { 'Content-Disposition': 'attachment; filename="' + match[1] + '"' }),
        'Content-Type': preview ? 'image/webp' : record.mime || MIME_BY_EXTENSION['.' + match[1].split('.').pop().toLowerCase()],
        'Content-Length': data.length,
        'Cache-Control': !hasPublicReference || download ? 'private, no-store'
          : preview ? 'public, max-age=0, must-revalidate' : 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(data);
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).end('Not found');
        return;
      }
      if (error instanceof HttpError && error.status === 405) {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).end('Method not allowed');
        return;
      }
      console.error(error);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('Server error');
      else res.end();
    }
  }

  return { handleApi, serveUpload };
}
