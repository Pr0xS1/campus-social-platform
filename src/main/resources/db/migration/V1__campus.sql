-- UTC timestamps use the fixed-width ISO-8601 format used by the browser and keyset cursors.
CREATE TABLE users (
  seq BIGINT AUTO_INCREMENT PRIMARY KEY,
  id VARCHAR(100) NOT NULL UNIQUE,
  studentId VARCHAR(32) NOT NULL UNIQUE,
  passwordHash VARCHAR(200) NOT NULL,
  role VARCHAR(10) NOT NULL CHECK (role IN ('admin','student')),
  nickname VARCHAR(24) NOT NULL,
  avatarUrl MEDIUMTEXT NOT NULL,
  bio VARCHAR(160) NOT NULL,
  interests VARCHAR(1024) NOT NULL,
  banned INT NOT NULL DEFAULT 0 CHECK (banned IN (0,1))
);

CREATE TABLE sessions (
  tokenHash CHAR(64) PRIMARY KEY,
  userId VARCHAR(100) NOT NULL,
  expires BIGINT NOT NULL,
  FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX session_expiry ON sessions(expires);

CREATE TABLE reset_codes (
  userId VARCHAR(100) PRIMARY KEY,
  codeHash CHAR(64) NOT NULL,
  expires BIGINT NOT NULL,
  FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE follows (
  followerId VARCHAR(100) NOT NULL,
  followeeId VARCHAR(100) NOT NULL,
  createdAt CHAR(24) NOT NULL,
  PRIMARY KEY (followerId,followeeId),
  CHECK (followerId <> followeeId),
  FOREIGN KEY (followerId) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (followeeId) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX following_page ON follows(followerId,createdAt,followeeId);
CREATE INDEX followers_page ON follows(followeeId,createdAt,followerId);

CREATE TABLE uploads (
  url VARCHAR(128) PRIMARY KEY,
  userId VARCHAR(100) NOT NULL,
  mime VARCHAR(32) NOT NULL,
  byteSize INT NOT NULL CHECK (byteSize BETWEEN 1 AND 5242880),
  createdAt CHAR(24) NOT NULL,
  FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE posts (
  id VARCHAR(100) PRIMARY KEY,
  authorId VARCHAR(100) NOT NULL,
  content VARCHAR(2000) NOT NULL,
  visibility VARCHAR(8) NOT NULL CHECK (visibility IN ('public','private')),
  createdAt CHAR(24) NOT NULL,
  FOREIGN KEY (authorId) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX feed_page ON posts(createdAt,id);
CREATE INDEX author_page ON posts(authorId,createdAt,id);

CREATE TABLE post_images (
  postId VARCHAR(100) NOT NULL,
  ordinalNo INT NOT NULL CHECK (ordinalNo BETWEEN 0 AND 8),
  url VARCHAR(2048) NOT NULL,
  PRIMARY KEY (postId,ordinalNo),
  FOREIGN KEY (postId) REFERENCES posts(id) ON DELETE CASCADE
);

CREATE TABLE comments (
  id VARCHAR(100) PRIMARY KEY,
  postId VARCHAR(100) NOT NULL,
  authorId VARCHAR(100) NOT NULL,
  content VARCHAR(500) NOT NULL,
  createdAt CHAR(24) NOT NULL,
  parentId VARCHAR(100),
  rootId VARCHAR(100),
  deletedAt CHAR(24),
  clientCommentId VARCHAR(100),
  UNIQUE (authorId,clientCommentId),
  CHECK (deletedAt IS NULL OR content=''),
  CHECK ((parentId IS NULL) = (rootId IS NULL)),
  FOREIGN KEY (postId) REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (authorId) REFERENCES users(id)
);
CREATE INDEX thread_order ON comments(postId,createdAt,id);
CREATE INDEX comment_page ON comments(authorId,createdAt,id);

CREATE TABLE likes (
  postId VARCHAR(100) NOT NULL,
  userId VARCHAR(100) NOT NULL,
  createdAt CHAR(24) NOT NULL,
  PRIMARY KEY (postId,userId),
  FOREIGN KEY (postId) REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX likes_page ON likes(userId,createdAt,postId);

CREATE TABLE bookmarks (
  postId VARCHAR(100) NOT NULL,
  userId VARCHAR(100) NOT NULL,
  createdAt CHAR(24) NOT NULL,
  PRIMARY KEY (postId,userId),
  FOREIGN KEY (postId) REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX bookmarks_page ON bookmarks(userId,createdAt,postId);

CREATE TABLE conversations (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  userLow VARCHAR(100) NOT NULL,
  userHigh VARCHAR(100) NOT NULL,
  initiatorId VARCHAR(100) NOT NULL,
  requestState VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (requestState IN ('pending','ignored','accepted')),
  acceptedAt CHAR(24),
  createdAt CHAR(24) NOT NULL,
  lastMessageAt CHAR(24) NOT NULL,
  UNIQUE(userLow,userHigh),
  CHECK (userLow < userHigh AND initiatorId IN (userLow,userHigh)),
  CHECK ((requestState='accepted') = (acceptedAt IS NOT NULL)),
  FOREIGN KEY (userLow) REFERENCES users(id),
  FOREIGN KEY (userHigh) REFERENCES users(id)
);

CREATE TABLE conversation_members (
  conversationId BIGINT NOT NULL,
  userId VARCHAR(100) NOT NULL,
  lastReadMessageId BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY(conversationId,userId),
  FOREIGN KEY (conversationId) REFERENCES conversations(id) ON DELETE CASCADE,
  FOREIGN KEY (userId) REFERENCES users(id)
);
CREATE INDEX user_inbox ON conversation_members(userId,conversationId);

CREATE TABLE messages (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  conversationId BIGINT NOT NULL,
  senderId VARCHAR(100) NOT NULL,
  kind VARCHAR(8) NOT NULL CHECK (kind IN ('text','post')),
  body VARCHAR(500),
  postId VARCHAR(100),
  clientMessageId VARCHAR(100) NOT NULL,
  createdAt CHAR(24) NOT NULL,
  UNIQUE(senderId,clientMessageId),
  CHECK ((kind='text' AND body IS NOT NULL) OR (kind='post' AND body IS NULL)),
  FOREIGN KEY (conversationId,senderId) REFERENCES conversation_members(conversationId,userId) ON DELETE CASCADE,
  FOREIGN KEY (postId) REFERENCES posts(id) ON DELETE SET NULL
);
CREATE INDEX chat_page ON messages(conversationId,id);

CREATE TABLE notifications (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  recipientId VARCHAR(100) NOT NULL,
  actorId VARCHAR(100) NOT NULL,
  eventType VARCHAR(10) NOT NULL CHECK (eventType IN ('like','comment','reply')),
  postId VARCHAR(100) NOT NULL,
  commentId VARCHAR(100) UNIQUE,
  createdAt CHAR(24) NOT NULL,
  readAt CHAR(24),
  CHECK (recipientId <> actorId),
  FOREIGN KEY (recipientId) REFERENCES users(id),
  FOREIGN KEY (actorId) REFERENCES users(id),
  FOREIGN KEY (postId) REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (commentId) REFERENCES comments(id) ON DELETE CASCADE
);
CREATE INDEX notice_page ON notifications(recipientId,id);
CREATE INDEX notice_unread ON notifications(recipientId,readAt,id);
