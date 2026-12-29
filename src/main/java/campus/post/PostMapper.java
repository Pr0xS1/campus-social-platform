package campus.post;

import campus.common.Cursor;
import campus.post.PostDto.*;
import java.util.*;
import org.apache.ibatis.annotations.*;

@Mapper
public interface PostMapper {
    String ACTIVE = " EXISTS (SELECT 1 FROM users poster WHERE poster.id=p.authorId AND poster.banned=0) ";

    @Insert("INSERT INTO posts VALUES(#{id},#{authorId},#{content},#{visibility},#{createdAt})")
    void insert(Post post);
    @Insert("INSERT INTO post_images VALUES(#{id},#{index},#{url})")
    void image(String id, int index, String url);
    @Select("SELECT COUNT(*) FROM posts") long total();
    @Select("SELECT COUNT(*) FROM uploads WHERE url=#{url} AND userId=#{me}") boolean owns(String url, String me);
    @Select("SELECT id,authorId,content,visibility,createdAt FROM posts p WHERE p.id=#{id} AND" + ACTIVE + "FOR UPDATE")
    Post lock(String id);
    @Delete("DELETE FROM posts WHERE id=#{id}") void delete(String id);

    String FIELDS = """
        SELECT p.id,p.authorId,p.content,p.visibility,p.createdAt,u.nickname,u.avatarUrl,
          (SELECT COUNT(*) FROM likes WHERE postId=p.id) AS likeCount,
          (SELECT COUNT(*) FROM comments WHERE postId=p.id AND deletedAt IS NULL) AS commentCount,
          EXISTS(SELECT 1 FROM likes WHERE postId=p.id AND userId=#{viewer}) AS likedByMe,
          EXISTS(SELECT 1 FROM bookmarks WHERE postId=p.id AND userId=#{viewer}) AS bookmarkedByMe,
        """;
    String BASE = " FROM posts p JOIN users u ON u.id=p.authorId ";
    String VISIBLE = " (p.visibility='public' OR p.authorId=#{privateOwner}) AND" + ACTIVE;
    @Select("""
        SELECT p.id,p.content,p.createdAt,u.nickname,u.avatarUrl
        FROM posts p JOIN users u ON u.id=p.authorId
        WHERE p.visibility='public' AND u.banned=0 AND LOCATE(LOWER(#{term}),LOWER(p.content))>0
          AND (p.createdAt,p.id) < (#{key.createdAt},#{key.id})
        ORDER BY p.createdAt DESC,p.id DESC LIMIT #{size}
        """)
    List<Hit> search(String term, Cursor key, int size);

    String IDS = "<foreach collection='ids' item='pid' open='(' separator=',' close=')'>#{pid}</foreach>";

    @Select(FIELDS + "p.createdAt AS sortTime" + BASE + "WHERE" + VISIBLE + """
        AND (#{author} IS NULL OR p.authorId=#{author})
        AND (NOT #{following} OR (p.visibility='public' AND EXISTS
          (SELECT 1 FROM follows WHERE followerId=#{viewer} AND followeeId=p.authorId)))
        AND (p.createdAt,p.id) < (#{key.createdAt},#{key.id})
        ORDER BY p.createdAt DESC,p.id DESC LIMIT #{size}
        """)
    List<Row> feed(String viewer, String privateOwner, String author, boolean following, Cursor key, int size);

    @Select("<script>" + FIELDS + "p.createdAt AS sortTime" + BASE + "WHERE" + VISIBLE + "AND p.id IN " + IDS + "</script>")
    List<Row> summaries(String viewer, String privateOwner, List<String> ids);
    @Select("<script>SELECT postId,url FROM post_images WHERE postId IN " + IDS + " ORDER BY postId,ordinalNo</script>")
    List<Image> images(@Param("ids") List<String> ids);

    String REACTIONS = "<choose><when test='bookmark'> bookmarks </when><otherwise> likes </otherwise></choose>";
    @Select("<script>" + FIELDS + "r.createdAt AS sortTime" + BASE + "JOIN " + REACTIONS +
        " r ON r.postId=p.id WHERE r.userId=#{owner} AND" + VISIBLE + """
        AND (r.createdAt,p.id) &lt; (#{key.createdAt},#{key.id})
        ORDER BY r.createdAt DESC,p.id DESC LIMIT #{size}</script>
        """)
    List<Row> reactions(String viewer, String owner, String privateOwner, boolean bookmark, Cursor key, int size);

    @Select("<script>SELECT COUNT(*) FROM " + REACTIONS + " WHERE postId=#{id} AND userId=#{me}</script>")
    boolean reacted(boolean bookmark, String id, String me);
    @Insert("<script>INSERT INTO " + REACTIONS + " VALUES(#{id},#{me},#{time})</script>")
    void react(boolean bookmark, String id, String me, String time);
    @Delete("<script>DELETE FROM " + REACTIONS + " WHERE postId=#{id} AND userId=#{me}</script>")
    void undo(boolean bookmark, String id, String me);
    @Select("SELECT COUNT(*) FROM likes WHERE postId=#{id}") long likes(String id);
    @Select("SELECT COUNT(*) FROM comments WHERE postId=#{id} AND deletedAt IS NULL") long count(String id);

    @Select("""
        SELECT COUNT(*) AS comments, COUNT(c.parentId) AS replies,
        (SELECT COUNT(*) FROM posts p WHERE p.authorId=#{owner} AND
        """ + VISIBLE + ") AS notes," +
        "(SELECT COUNT(*) FROM likes l JOIN posts p ON p.id=l.postId WHERE l.userId=#{owner} AND" + VISIBLE + ") AS likes " +
        "FROM comments c JOIN posts p ON p.id=c.postId WHERE c.authorId=#{owner} AND c.deletedAt IS NULL AND" + VISIBLE)
    Map<String,Object> counts(String owner, String privateOwner);
    @Select("SELECT COUNT(*) FROM bookmarks b JOIN posts p ON p.id=b.postId WHERE b.userId=#{privateOwner} AND" + VISIBLE)
    long bookmarks(String privateOwner);

    String COMMENTS = """
        SELECT c.id,c.postId,c.authorId,u.nickname,u.avatarUrl,c.content,c.createdAt,c.deletedAt,c.parentId,c.rootId,
          t.deletedAt AS targetDeleted,t.content AS targetContent,t.authorId AS targetAuthor,
          a.nickname AS targetName,a.avatarUrl AS targetAvatar
        FROM comments c JOIN users u ON u.id=c.authorId
        LEFT JOIN comments t ON t.id=c.parentId LEFT JOIN users a ON a.id=t.authorId
        """;
    @Select(COMMENTS + "WHERE c.postId=#{id} ORDER BY c.createdAt,c.id")
    List<CommentRow> thread(String id);
    @Select(COMMENTS + "WHERE c.postId=#{post} AND c.id=#{id}") CommentRow comment(String post, String id);
    @Select(COMMENTS + "WHERE c.authorId=#{me} AND c.clientCommentId=#{key}") CommentRow previous(String me, String key);
    @Select(COMMENTS + "JOIN posts p ON p.id=c.postId WHERE c.authorId=#{owner} AND c.deletedAt IS NULL AND" + VISIBLE + """
        AND (#{type}='all' OR (#{type}='post' AND c.parentId IS NULL) OR (#{type}='reply' AND c.parentId IS NOT NULL))
        AND (c.createdAt,c.id) < (#{key.createdAt},#{key.id})
        ORDER BY c.createdAt DESC,c.id DESC LIMIT #{size}
        """)
    List<CommentRow> history(String owner, String privateOwner, String type, Cursor key, int size);
    @Insert("""
        INSERT INTO comments(id,postId,authorId,content,createdAt,parentId,rootId,clientCommentId)
        VALUES(#{id},#{post},#{me},#{content},#{time},#{parent},#{root},#{client})
        """)
    void add(String id, String post, String me, String content, String time, String parent, String root, String client);
    @Update("UPDATE comments SET content='',deletedAt=#{time} WHERE id=#{id}") void erase(String id, String time);
}
