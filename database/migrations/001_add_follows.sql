-- 仅为旧版 users 补列。同一事务中的 schema.sql 负责关系表、索引及触发器。
ALTER TABLE users ADD COLUMN followingCount INTEGER NOT NULL DEFAULT 0
  CHECK(typeof(followingCount)='integer' AND followingCount BETWEEN 0 AND 1000);
ALTER TABLE users ADD COLUMN followerCount INTEGER NOT NULL DEFAULT 0
  CHECK(typeof(followerCount)='integer' AND followerCount >= 0);
