package campus.social;

import java.util.List;
import org.apache.ibatis.annotations.*;
import campus.common.Api.Author;
import campus.common.Cursor;
import campus.social.SocialDto.*;

@Mapper
interface SocialMapper {
    @Select("SELECT COUNT(*) FROM follows WHERE followerId=#{me} AND followeeId=#{id}")
    boolean follows(String me, String id);
    @Insert("INSERT INTO follows VALUES(#{me},#{id},#{time})")
    void add(String me, String id, String time);
    @Delete("DELETE FROM follows WHERE followerId=#{me} AND followeeId=#{id}")
    void remove(String me, String id);

    @Select("""
        SELECT u.id,u.nickname,u.avatarUrl FROM follows f JOIN users u ON u.id=f.followeeId
        WHERE f.followerId=#{me} AND u.banned=0 ORDER BY f.createdAt DESC,u.id
        """)
    List<Author> following(String me);

    @Select("""
        SELECT u.id,u.nickname,u.avatarUrl,f.createdAt FROM follows f
        JOIN users u ON u.id=CASE WHEN #{outgoing} THEN f.followeeId ELSE f.followerId END
        WHERE (CASE WHEN #{outgoing} THEN f.followerId ELSE f.followeeId END)=#{id}
          AND u.banned=0 AND (f.createdAt,u.id) < (#{key.createdAt},#{key.id})
        ORDER BY f.createdAt DESC,u.id DESC LIMIT 21
        """)
    List<Connection> list(String id, boolean outgoing, Cursor key);

    @Select("""
        SELECT m.id,m.nickname,m.avatarUrl,m.bio,m.interests,m.priority,
          EXISTS(SELECT 1 FROM follows WHERE followerId=#{viewer} AND followeeId=m.id) AS followed,m.total
        FROM (
          SELECT id,nickname,avatarUrl,bio,interests,COUNT(*) OVER() AS total,
            CASE WHEN studentId=#{number} THEN 0 WHEN LOWER(nickname)=LOWER(#{term}) THEN 1 ELSE 2 END AS priority
          FROM users WHERE role='student' AND banned=0 AND studentId NOT LIKE 'demo:%'
            AND (studentId=#{number} OR LOCATE(LOWER(#{term}),LOWER(nickname))>0)
        ) m WHERE (m.priority,m.id) > (#{priority},#{after})
        ORDER BY m.priority,m.id LIMIT #{size}
        """)
    List<Match> search(String term, String number, String viewer, int priority, String after, int size);
}
