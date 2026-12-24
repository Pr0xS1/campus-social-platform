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
