package campus.migration;

import java.nio.file.*;
import java.sql.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class ImportSqliteTest {
    @Test void importsOnceAndRevokesSessions(@TempDir Path dir) throws Exception {
        Path file = dir.resolve("旧库.db");
        try (var old = DriverManager.getConnection("jdbc:sqlite:" + file); var stmt = old.createStatement()) {
            stmt.executeUpdate(Files.readString(Path.of("src/test/resources/legacy-schema.sql")));
            stmt.executeUpdate("""
                INSERT INTO users(id,studentId,passwordHash,nickname)
                VALUES ('a','90000001','hash','同学甲'),('b','90000002','hash','同学乙');
                INSERT INTO sessions VALUES('old','a',9999999999999);
                INSERT INTO follows(followerId,followeeId) VALUES('a','b');
                INSERT INTO posts VALUES('p','a','你好','public','2026-01-01T00:00:00.000Z');
                INSERT INTO likes VALUES('p','b','2026-01-01T00:00:00.000Z');
                INSERT INTO post_images(postId,position,url) VALUES('p',0,'/mock/media/aju.svg');
                """);
        }
        String url = "jdbc:h2:mem:imported;MODE=MySQL;DATABASE_TO_UPPER=FALSE";
        try (var target = DriverManager.getConnection(url,"sa",""); var stmt = target.createStatement()) {
            ImportSqlite.migrate(file,url,"sa","");
            assertThrows(SQLException.class, () -> ImportSqlite.migrate(file,url,"sa",""));
            try (var rows = stmt.executeQuery("""
                SELECT u.nickname,n.eventType,i.ordinalNo,(SELECT COUNT(*) FROM sessions)
                FROM notifications n JOIN users u ON n.recipientId=u.id JOIN post_images i ON n.postId=i.postId
                """)) {
                assertTrue(rows.next());
                assertEquals("同学甲",rows.getString(1));
                assertEquals("like",rows.getString(2));
                assertEquals(0,rows.getInt(3));
                assertEquals(0,rows.getInt(4));
                assertFalse(rows.next());
            }
        }
    }
}
