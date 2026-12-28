package campus.account;

import java.util.List;
import org.apache.ibatis.annotations.*;
import campus.account.AccountDto.User;

@Mapper
public interface AccountMapper {
    String USER = """
        SELECT u.id,u.studentId,u.passwordHash,u.role,u.nickname,u.avatarUrl,u.bio,u.interests,u.banned,
          (SELECT COUNT(*) FROM follows WHERE followerId=u.id) AS followingCount,
          (SELECT COUNT(*) FROM follows WHERE followeeId=u.id) AS followerCount
        FROM users u
        """;

    @Select(USER + " WHERE u.id=#{id}") User byId(String id);
    @Select(USER + " WHERE u.studentId=#{number} AND u.studentId NOT LIKE 'demo:%' FOR UPDATE")
    User byNumber(String number);
    @Select(USER + " JOIN sessions s ON s.userId=u.id WHERE s.tokenHash=#{hash} AND s.expires>#{now} AND u.banned=0")
    User session(String hash, long now);
    @Select(USER + " WHERE u.role='student' AND u.studentId NOT LIKE 'demo:%' ORDER BY u.seq DESC")
    List<User> students();

    @Select("SELECT id FROM users WHERE id IN (#{a},#{b}) AND banned=0 ORDER BY id FOR UPDATE")
    List<String> lockUsers(String a, String b);
    @Select("SELECT id FROM users WHERE id=#{id} FOR UPDATE") String lock(String id);

    @Insert("""
        INSERT INTO users(id,studentId,passwordHash,role,nickname,avatarUrl,bio,interests)
        VALUES(#{id},#{studentId},#{passwordHash},#{role},#{nickname},#{avatarUrl},#{bio},#{interests})
        """)
    void insert(User user);
    @Update("UPDATE users SET nickname=#{nickname},avatarUrl=#{avatarUrl},bio=#{bio},interests=#{interests} WHERE id=#{id}")
    void update(User user);
    @Update("UPDATE users SET banned=#{flag} WHERE id=#{id}") void ban(String id, int flag);
    @Update("UPDATE users SET passwordHash=#{hash} WHERE id=#{id}") void password(String id, String hash);
    @Delete("DELETE FROM sessions WHERE tokenHash=#{hash}") void logout(String hash);
    @Delete("DELETE FROM sessions WHERE expires<=#{now}") void expire(long now);
    @Delete("DELETE FROM sessions WHERE userId=#{id}") void revoke(String id);
    @Insert("INSERT INTO sessions(tokenHash,userId,expires) VALUES(#{hash},#{id},#{expires})")
    void login(String hash, String id, long expires);
    @Delete("DELETE FROM reset_codes WHERE userId=#{id}") void clearCode(String id);
    @Insert("INSERT INTO reset_codes(userId,codeHash,expires) VALUES(#{id},#{hash},#{expires})")
    void issue(String id, String hash, long expires);
    @Delete("DELETE FROM reset_codes WHERE userId=#{id} AND codeHash=#{hash} AND expires>#{now}")
    int consume(String id, String hash, long now);
}
