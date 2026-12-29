package campus.post;

import java.util.List;
import com.fasterxml.jackson.annotation.*;
import campus.common.Api.Author;

public class PostDto {
    public static final class Draft {
        @JsonSetter(nulls=Nulls.FAIL) String content = "";
        @JsonSetter(nulls=Nulls.FAIL, contentNulls=Nulls.FAIL) List<String> imageUrls = List.of();
        @JsonSetter(nulls=Nulls.FAIL) String visibility = "public";
    }
    public record Search(String keyword, String cursor, Integer limit) {}
    public record Hit(String id, String content, String createdAt, String nickname, String avatarUrl) {}
    public record CommentInput(String content, String parentId, String clientCommentId) {}
    public record Post(String id, String authorId, String content, String visibility, String createdAt) {}
    public record Image(String postId, String url) {}
    record Row(String id, String authorId, String content, String visibility, String createdAt,
               String nickname, String avatarUrl, long likeCount, long commentCount,
               boolean likedByMe, boolean bookmarkedByMe, String sortTime) {}
    record Summary(String id, Author author, String content, List<String> imageUrls, String visibility,
                   long likeCount, long commentCount, boolean likedByMe, boolean bookmarkedByMe, String createdAt) {}
    record Detail(@JsonUnwrapped Summary post, List<Comment> comments, List<Removed> deletedComments) {}
    record Removed(String id, String parentId, String rootId, String createdAt, String deletedAt) {}
    record Reply(String id, String deletedAt, @JsonInclude(JsonInclude.Include.NON_NULL) String content,
                 @JsonInclude(JsonInclude.Include.NON_NULL) Author author) {}
    record Comment(String id, Author author, String content, String createdAt, String parentId,
                   String rootId, Reply replyTo) {}
    record History(String id, String content, String createdAt, String parentId,
                   String rootId, Reply replyTo, Summary post) {}
    public record CommentRow(String id, String postId, String authorId, String nickname, String avatarUrl,
                      String content, String createdAt, String deletedAt, String parentId, String rootId,
                      String targetDeleted, String targetContent, String targetAuthor, String targetName,
                      String targetAvatar) {
        Reply reply() {
            if (parentId == null) return null;
            return targetDeleted == null
                    ? new Reply(parentId, null, targetContent, new Author(targetAuthor, targetName, targetAvatar))
                    : new Reply(parentId, targetDeleted, null, null);
        }
        Comment view() {
            return new Comment(id, new Author(authorId, nickname, avatarUrl), content, createdAt, parentId, rootId, reply());
        }
    }
}
