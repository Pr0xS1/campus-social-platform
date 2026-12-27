-- 旧评论保留 NULL。新客户端在重试同一次提交时复用标识。
ALTER TABLE comments ADD COLUMN clientCommentId TEXT;
