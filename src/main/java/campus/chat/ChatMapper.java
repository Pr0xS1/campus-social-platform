package campus.chat;

import campus.chat.ChatDto.*;
import campus.post.PostMapper;
import java.util.List;
import org.apache.ibatis.annotations.*;

@Mapper
interface ChatMapper {
    // The sender always sees "waiting" after an ignored request.
    String STATE = """
        CASE WHEN u.banned=1 THEN 'blocked'
          WHEN c.requestState='accepted' OR (
            EXISTS(SELECT 1 FROM follows WHERE followerId=#{me} AND followeeId=u.id)
            AND EXISTS(SELECT 1 FROM follows WHERE followerId=u.id AND followeeId=#{me})
          ) THEN 'direct'
          WHEN c.id IS NULL THEN 'new'
          WHEN c.initiatorId=#{me} THEN 'waiting'
          WHEN c.requestState='ignored' THEN 'ignored'
          ELSE 'request' END
        """;
    String PAIR = """
        FROM users u LEFT JOIN conversations c
          ON c.userLow=LEAST(#{me},u.id) AND c.userHigh=GREATEST(#{me},u.id)
        """;
    @Select("SELECT c.id AS conversationId,u.id AS peerId,u.nickname,u.avatarUrl,c.initiatorId,c.requestState," +
            STATE + " AS state " + PAIR + "WHERE u.id=#{peer} AND (u.banned=0 OR c.id IS NOT NULL)")
    Peer chat(String me, String peer);

    String MINE = """
        FROM (SELECT c.id AS conversationId,u.id AS peerId,m.lastReadMessageId,
        """ + STATE + """
        AS state,(SELECT MAX(id) FROM messages WHERE conversationId=c.id) AS lastId
        FROM conversation_members m JOIN conversations c ON c.id=m.conversationId
        JOIN users u ON u.id=CASE WHEN c.userLow=#{me} THEN c.userHigh ELSE c.userLow END
        WHERE m.userId=#{me} AND #{me} IN (c.userLow,c.userHigh)) mine
        """;
    String UNREAD = """
        CASE WHEN mine.state IN ('direct','blocked') THEN
          (SELECT COUNT(*) FROM messages x WHERE x.conversationId=mine.conversationId
           AND x.senderId=mine.peerId AND x.id>mine.lastReadMessageId) ELSE 0 END
        """;
    @Select("SELECT COALESCE(SUM(" + UNREAD + "),0) AS messages, COUNT(CASE WHEN mine.state='request' THEN 1 END) AS requests " + MINE)
    Totals totals(String me);
    @Select("SELECT mine.conversationId,mine.peerId,u.nickname,u.avatarUrl,mine.state," + UNREAD +
        "AS unread,mine.lastId,msg.kind,msg.body,msg.createdAt,msg.senderId " + MINE + """
        JOIN users u ON u.id=mine.peerId JOIN messages msg ON msg.id=mine.lastId
        WHERE ((#{requests} AND mine.state='request') OR (NOT #{requests} AND mine.state IN ('direct','waiting','blocked')))
          AND mine.lastId<#{cursor} ORDER BY mine.lastId DESC LIMIT #{size}
        """)
    List<Entry> inbox(String me, boolean requests, long cursor, int size);

    @Select("""
        SELECT k.id,k.nickname,k.avatarUrl,k.latest FROM (
          SELECT u.id,u.nickname,u.avatarUrl,
          COALESCE((SELECT MAX(id) FROM messages WHERE conversationId=c.id),0) AS latest
        """ + PAIR + "WHERE u.id<>#{me} AND (" + STATE + """
        )='direct') k WHERE (k.latest,k.id)<(#{last},#{peer})
        ORDER BY k.latest DESC,k.id DESC LIMIT #{size}
        """)
    List<Target> targets(String me, long last, String peer, int size);

    // Join at read time so an invisible post never leaks an old ID or preview.
    String SHARED = " FROM messages m LEFT JOIN posts p ON p.id=m.postId AND p.visibility='public' AND" + PostMapper.ACTIVE;
    String MESSAGE = """
        SELECT m.id,m.senderId,m.kind,m.body,p.id AS postId,m.createdAt,m.conversationId,
          u.nickname AS author,SUBSTRING(p.content,1,120) AS excerpt,
          (SELECT url FROM post_images WHERE postId=p.id ORDER BY ordinalNo LIMIT 1) AS thumbnail
        """ + SHARED + " LEFT JOIN users u ON u.id=p.authorId ";
    @Select(MESSAGE + "WHERE m.senderId=#{me} AND m.clientMessageId=#{key}") Message previous(String me, String key);
    @Select(MESSAGE + "WHERE m.conversationId=#{id} AND m.id<#{cursor} ORDER BY m.id DESC LIMIT #{size}")
    List<Message> before(Long id, long cursor, int size);
    @Select(MESSAGE + "WHERE m.conversationId=#{id} AND m.id>#{cursor} ORDER BY m.id LIMIT #{size}")
    List<Message> after(Long id, long cursor, int size);
    @Select("SELECT m.id" + SHARED + """
        WHERE m.conversationId=#{id} AND m.id BETWEEN #{start} AND #{end} AND m.kind='post' AND p.id IS NULL
        """)
    List<Long> invalid(Long id, long start, long end);
    @Select("SELECT COUNT(*) FROM posts p WHERE p.id=#{post} AND p.visibility='public' AND" + PostMapper.ACTIVE) boolean available(String post);
    @Select("SELECT COUNT(*) FROM messages WHERE conversationId=#{id} AND id=#{through}")
    boolean belongs(Long id, long through);

    @Insert("""
        INSERT INTO conversations(userLow,userHigh,initiatorId,createdAt,lastMessageAt)
        SELECT LEAST(#{me},u.id),GREATEST(#{me},u.id),#{me},#{time},#{time} FROM users u WHERE u.id=#{peer}
        """)
    void create(String me, String peer, String time);
    @Insert("INSERT INTO conversation_members(conversationId,userId) VALUES(#{id},#{me}),(#{id},#{peer})")
    void members(long id, String me, String peer);

    @Insert("""
        INSERT INTO messages(conversationId,senderId,kind,body,postId,clientMessageId,createdAt)
        VALUES(#{id},#{me},#{kind},#{body},#{post},#{key},#{time})
        """)
    void send(long id, String me, String kind, String body, String post, String key, String time);
    @Update("UPDATE conversations SET lastMessageAt=#{time} WHERE id=#{id}") void touch(long id, String time);
    @Update("UPDATE conversations SET requestState=#{state},acceptedAt=#{time} WHERE id=#{id}")
    void decide(long id, String state, String time);
    @Select("SELECT MIN(id) FROM messages WHERE conversationId=#{id}") long first(long id);
    @Update("""
        UPDATE conversation_members SET lastReadMessageId=GREATEST(lastReadMessageId,#{through})
        WHERE conversationId=#{id} AND userId=#{me}
        """)
    void read(long id, String me, long through);
}
