CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY NOT NULL,
  studentId TEXT UNIQUE NOT NULL,
  passwordHash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student' CHECK(role IN ('admin','student')),
  nickname TEXT NOT NULL,
  avatarUrl TEXT NOT NULL DEFAULT '/logo/litchi.svg',
  bio TEXT NOT NULL DEFAULT '',
  interests TEXT NOT NULL DEFAULT '[]',
  banned INTEGER NOT NULL DEFAULT 0 CHECK(banned IN (0,1))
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
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS comments_post_created ON comments(postId, createdAt, id);
CREATE INDEX IF NOT EXISTS comments_author_created ON comments(authorId, createdAt DESC, id DESC);

CREATE TABLE IF NOT EXISTS likes (
  postId TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  createdAt TEXT NOT NULL,
  PRIMARY KEY(postId, userId)
);
CREATE INDEX IF NOT EXISTS likes_user ON likes(userId);
CREATE INDEX IF NOT EXISTS likes_user_created ON likes(userId, createdAt DESC, postId DESC);

CREATE TABLE IF NOT EXISTS uploads (
  id TEXT PRIMARY KEY NOT NULL,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL CHECK(size > 0),
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS uploads_user ON uploads(userId);
