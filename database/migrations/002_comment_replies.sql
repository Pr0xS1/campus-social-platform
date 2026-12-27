-- 在原表上补列，旧评论的三个字段均为 NULL，仍是有效的一级评论。
ALTER TABLE comments ADD COLUMN parentId TEXT REFERENCES comments(id);
ALTER TABLE comments ADD COLUMN rootId TEXT REFERENCES comments(id);
ALTER TABLE comments ADD COLUMN deletedAt TEXT CHECK(deletedAt IS NULL OR content = '');
