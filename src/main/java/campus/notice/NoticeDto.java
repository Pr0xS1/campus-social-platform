package campus.notice;

import campus.common.Api.Author;
import java.util.List;

class NoticeDto {
    record Snapshot(Long throughId) {}
    record Post(String id, String excerpt, String thumbnail) {}
    record Parent(boolean deleted, String content) {}
    record Item(long id, String type, String createdAt, String readAt, Author actor, Post post,
                String commentId, String rootId, String content, Parent parent) {}
    record Inbox(List<Item> items, Object nextCursor, long throughId, long unread) {}
    record Row(long id, String eventType, String createdAt, String readAt, String actorId, String nickname,
               String avatarUrl, String postId, String excerpt, String thumbnail, String commentId, String rootId,
               String content, String parentId, String parentDeleted, String parentText) {
        Item view() {
            var parent = parentId == null ? null : new Parent(parentDeleted != null, parentDeleted == null ? parentText : null);
            return new Item(id, eventType, createdAt, readAt, new Author(actorId, nickname, avatarUrl),
                    new Post(postId, excerpt, thumbnail), commentId, rootId, content, parent);
        }
    }
}
