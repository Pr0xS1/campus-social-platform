CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY NOT NULL,
  studentId TEXT UNIQUE NOT NULL,
  passwordHash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student' CHECK(role IN ('admin','student')),
  nickname TEXT NOT NULL,
  avatarUrl TEXT NOT NULL DEFAULT '/logo/litchi.svg',
  bio TEXT NOT NULL DEFAULT '',
  interests TEXT NOT NULL DEFAULT '[]',
  banned INTEGER NOT NULL DEFAULT 0 CHECK(banned IN (0,1)),
  followingCount INTEGER NOT NULL DEFAULT 0 CHECK(typeof(followingCount)='integer' AND followingCount BETWEEN 0 AND 1000),
  followerCount INTEGER NOT NULL DEFAULT 0 CHECK(typeof(followerCount)='integer' AND followerCount >= 0)
);
CREATE TABLE IF NOT EXISTS sessions (
  tokenHash TEXT PRIMARY KEY NOT NULL,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS session_user ON sessions(userId);
CREATE TABLE IF NOT EXISTS reset_codes (
  userId TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  codeHash TEXT NOT NULL,
  expires INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY NOT NULL,
  authorId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','private')),
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS posts_created ON posts(createdAt DESC, id DESC);
CREATE INDEX IF NOT EXISTS posts_author_created ON posts(authorId, createdAt DESC, id DESC);

CREATE TABLE IF NOT EXISTS post_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  postId TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  position INTEGER NOT NULL CHECK(position >= 0),
  UNIQUE(postId, position)
);
CREATE INDEX IF NOT EXISTS post_images_post ON post_images(postId, position);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY NOT NULL,
  postId TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  authorId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  parentId TEXT REFERENCES comments(id),
  rootId TEXT REFERENCES comments(id),
  deletedAt TEXT CHECK(deletedAt IS NULL OR content = ''),
  clientCommentId TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS comments_request ON comments(authorId,clientCommentId)
  WHERE clientCommentId IS NOT NULL;
CREATE INDEX IF NOT EXISTS comments_post_created ON comments(postId, createdAt, id);
CREATE INDEX IF NOT EXISTS comments_author_created ON comments(authorId, createdAt DESC, id DESC);
CREATE INDEX IF NOT EXISTS comments_root_created ON comments(rootId, createdAt, id);
CREATE INDEX IF NOT EXISTS comments_parent ON comments(parentId);
CREATE INDEX IF NOT EXISTS comments_active_post ON comments(postId) WHERE deletedAt IS NULL;

-- 只能引用同一动态中已有的有效评论，楼层继承自直接回复对象。
CREATE TRIGGER IF NOT EXISTS comments_validate_reply
BEFORE INSERT ON comments
WHEN NEW.parentId IS NOT NULL OR NEW.rootId IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, '评论回复关系无效') WHERE NOT EXISTS (
    SELECT 1 FROM comments parent
    WHERE parent.id = NEW.parentId AND parent.postId = NEW.postId
      AND parent.deletedAt IS NULL AND NEW.rootId = COALESCE(parent.rootId, parent.id)
  );
END;

CREATE TRIGGER IF NOT EXISTS comments_keep_thread
BEFORE UPDATE OF id, postId, parentId, rootId ON comments
WHEN OLD.id IS NOT NEW.id OR OLD.postId IS NOT NEW.postId
  OR OLD.parentId IS NOT NEW.parentId OR OLD.rootId IS NOT NEW.rootId
BEGIN
  SELECT RAISE(ABORT, '不能移动已有评论的回复关系');
END;

CREATE TABLE IF NOT EXISTS likes (
  postId TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  createdAt TEXT NOT NULL,
  PRIMARY KEY(postId, userId)
);
CREATE INDEX IF NOT EXISTS likes_user ON likes(userId);
CREATE INDEX IF NOT EXISTS likes_user_created ON likes(userId, createdAt DESC, postId DESC);

CREATE TABLE IF NOT EXISTS bookmarks (
  postId TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  createdAt TEXT NOT NULL,
  PRIMARY KEY (postId, userId)
);
CREATE INDEX IF NOT EXISTS bookmarks_user_created ON bookmarks(userId, createdAt DESC, postId DESC);

CREATE TABLE IF NOT EXISTS uploads (
  id TEXT PRIMARY KEY NOT NULL,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL CHECK(size > 0),
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS uploads_user ON uploads(userId);

-- 每行表示 followerId 关注 followeeId。反向关注是另一行。
CREATE TABLE IF NOT EXISTS follows (
  followerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followeeId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  createdAt TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (followerId, followeeId),
  CHECK (followerId <> followeeId)
);
CREATE INDEX IF NOT EXISTS follows_by_follower ON follows(followerId, createdAt DESC);
CREATE INDEX IF NOT EXISTS follows_by_followee ON follows(followeeId, createdAt DESC);

-- 只通过增删关系调整人数，避免直接更换任一端导致计数失准。
CREATE TRIGGER IF NOT EXISTS follows_keep_users
BEFORE UPDATE OF followerId, followeeId ON follows
WHEN OLD.followerId <> NEW.followerId OR OLD.followeeId <> NEW.followeeId
BEGIN
  SELECT RAISE(ABORT, '请删除旧关注关系后再新增');
END;

CREATE TRIGGER IF NOT EXISTS follows_after_insert
AFTER INSERT ON follows
BEGIN
  -- 即使调用方使用 INSERT OR IGNORE，也不能跳过计数约束而留下多余关系。
  SELECT RAISE(ABORT, '关注人数已达上限（1000人）')
    WHERE (SELECT followingCount FROM users WHERE id = NEW.followerId) >= 1000;
  UPDATE users SET followingCount = followingCount + 1 WHERE id = NEW.followerId;
  UPDATE users SET followerCount = followerCount + 1 WHERE id = NEW.followeeId;
END;

CREATE TRIGGER IF NOT EXISTS follows_after_delete
AFTER DELETE ON follows
BEGIN
  UPDATE users SET followingCount = followingCount - 1 WHERE id = OLD.followerId;
  UPDATE users SET followerCount = followerCount - 1 WHERE id = OLD.followeeId;
END;

-- 私信按排序后的用户对唯一。当前互关只影响权限，不覆盖明确同意或忽略记录。
CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userLow TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  userHigh TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  initiatorId TEXT NOT NULL,
  requestState TEXT NOT NULL DEFAULT 'pending' CHECK(requestState IN ('pending','ignored','accepted')),
  acceptedAt TEXT,
  createdAt TEXT NOT NULL,
  lastMessageAt TEXT NOT NULL,
  UNIQUE(userLow,userHigh),
  CHECK(userLow < userHigh AND initiatorId IN (userLow,userHigh)),
  CHECK((requestState='accepted') = (acceptedAt IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversationId INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lastReadMessageId INTEGER NOT NULL DEFAULT 0 CHECK(lastReadMessageId >= 0),
  PRIMARY KEY(conversationId,userId)
);
CREATE INDEX IF NOT EXISTS conversation_members_user ON conversation_members(userId,conversationId);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversationId INTEGER NOT NULL,
  senderId TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('text','post')),
  text TEXT,
  postId TEXT REFERENCES posts(id) ON DELETE SET NULL,
  clientMessageId TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  FOREIGN KEY(conversationId,senderId) REFERENCES conversation_members(conversationId,userId) ON DELETE CASCADE,
  UNIQUE(senderId,clientMessageId),
  CHECK((kind='text' AND text IS NOT NULL AND length(text) BETWEEN 1 AND 500 AND postId IS NULL)
     OR (kind='post' AND text IS NULL))
);
CREATE INDEX IF NOT EXISTS messages_history ON messages(conversationId,id);
-- 删除原帖时只查找引用它的私信，不扫描所有文字聊天记录。
CREATE INDEX IF NOT EXISTS messages_shared_post ON messages(postId) WHERE postId IS NOT NULL;

-- 通知只记录事件和目标引用。展示时按当前可见性读取原文，旧库不补发历史互动。
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipientId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actorId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK(type IN ('like','comment','reply')),
  postId TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  commentId TEXT REFERENCES comments(id) ON DELETE CASCADE,
  createdAt TEXT NOT NULL,
  readAt TEXT,
  CHECK(recipientId <> actorId),
  CHECK((type='like') = (commentId IS NULL))
);
CREATE INDEX IF NOT EXISTS notifications_inbox ON notifications(recipientId,id DESC);
CREATE INDEX IF NOT EXISTS notifications_unread ON notifications(recipientId,id) WHERE readAt IS NULL;
CREATE INDEX IF NOT EXISTS notifications_post ON notifications(postId);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_like ON notifications(actorId,postId) WHERE type='like';
CREATE UNIQUE INDEX IF NOT EXISTS notifications_comment ON notifications(commentId) WHERE commentId IS NOT NULL;

-- 触发器随业务写入一起提交或回滚。重复点赞时不触发 AFTER INSERT。
CREATE TRIGGER IF NOT EXISTS notify_like AFTER INSERT ON likes
BEGIN
  INSERT INTO notifications(recipientId,actorId,type,postId,createdAt)
    SELECT authorId,NEW.userId,'like',NEW.postId,NEW.createdAt FROM posts
    WHERE id=NEW.postId AND authorId<>NEW.userId;
END;

CREATE TRIGGER IF NOT EXISTS withdraw_like AFTER DELETE ON likes
BEGIN
  DELETE FROM notifications WHERE type='like' AND postId=OLD.postId AND actorId=OLD.userId;
END;

-- 一级评论提醒楼主，回复只提醒直接父评论作者。rootId 只用于客户端展开。
CREATE TRIGGER IF NOT EXISTS notify_comment AFTER INSERT ON comments
WHEN NEW.deletedAt IS NULL
BEGIN
  INSERT INTO notifications(recipientId,actorId,type,postId,commentId,createdAt)
    SELECT COALESCE(parent.authorId,p.authorId), NEW.authorId,
           CASE WHEN NEW.parentId IS NULL THEN 'comment' ELSE 'reply' END,
           NEW.postId,NEW.id,NEW.createdAt
    FROM posts p LEFT JOIN comments parent ON parent.id=NEW.parentId
    WHERE p.id=NEW.postId AND COALESCE(parent.authorId,p.authorId)<>NEW.authorId;
END;

CREATE TRIGGER IF NOT EXISTS withdraw_comment AFTER UPDATE OF deletedAt ON comments
WHEN NEW.deletedAt IS NOT NULL
BEGIN
  DELETE FROM notifications WHERE commentId=NEW.id;
END;
