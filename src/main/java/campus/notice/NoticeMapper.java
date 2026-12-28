package campus.notice;

import java.util.List;
import org.apache.ibatis.annotations.*;

@Mapper
public interface NoticeMapper {
    @Insert("""
        INSERT INTO notifications(recipientId,actorId,eventType,postId,commentId,createdAt)
        VALUES(#{recipient},#{actor},#{type},#{post},#{comment},#{time})
        """)
    void add(String recipient, String actor, String type, String post, String comment, String time);
    @Delete("DELETE FROM notifications WHERE actorId=#{me} AND postId=#{post} AND eventType='like'")
    void withdrawLike(String me, String post);
    @Delete("DELETE FROM notifications WHERE commentId=#{id}") void withdrawComment(String id);

    String FROM = """
        FROM notifications n JOIN posts p ON p.id=n.postId
          JOIN users poster ON poster.id=p.authorId AND poster.banned=0
        LEFT JOIN comments c ON c.id=n.commentId AND c.postId=p.id
        """;
    String VISIBLE = """
        WHERE n.recipientId=#{me} AND (p.visibility='public' OR p.authorId=#{me})
        AND (n.eventType='like' OR (c.id IS NOT NULL AND c.deletedAt IS NULL))
        """;

    @Select("SELECT COUNT(*) " + FROM + VISIBLE + "AND n.readAt IS NULL") long unread(String me);
    @Select("SELECT COALESCE(MAX(n.id),0) " + FROM + VISIBLE) long latest(String me);
    @Select("SELECT COUNT(*) " + FROM + VISIBLE + "AND n.id=#{id}") boolean visible(String me, long id);
    @Select("""
        SELECT n.id,n.eventType,n.createdAt,n.readAt,n.actorId,u.nickname,u.avatarUrl,
          n.postId,SUBSTRING(p.content,1,120) AS excerpt,
          (SELECT url FROM post_images WHERE postId=p.id ORDER BY ordinalNo LIMIT 1) AS thumbnail,
          n.commentId,c.rootId,SUBSTRING(c.content,1,160) AS content,c.parentId,
          t.deletedAt AS parentDeleted,SUBSTRING(t.content,1,100) AS parentText
        """ + FROM + "JOIN users u ON u.id=n.actorId LEFT JOIN comments t ON t.id=c.parentId " + VISIBLE + """
        AND n.id<=#{through} AND n.id<#{cursor}
        AND (#{type}='all' OR (#{type}='likes' AND n.eventType='like') OR (#{type}='comments' AND n.eventType<>'like'))
        ORDER BY n.id DESC LIMIT #{size}
        """)
    List<NoticeDto.Row> list(String me, String type, long cursor, long through, int size);

    @Update("""
        UPDATE notifications SET readAt=#{time} WHERE recipientId=#{me} AND readAt IS NULL
          AND id BETWEEN #{start} AND #{end}
          AND EXISTS(SELECT 1 FROM posts p JOIN users poster ON poster.id=p.authorId AND poster.banned=0 WHERE p.id=notifications.postId
            AND (p.visibility='public' OR p.authorId=#{me}))
          AND (eventType='like' OR EXISTS(SELECT 1 FROM comments c WHERE c.id=notifications.commentId AND c.deletedAt IS NULL))
        """)
    void read(String me, long start, long end, String time);
}
