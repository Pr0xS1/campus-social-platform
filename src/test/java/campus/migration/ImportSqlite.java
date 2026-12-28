package campus.migration;

import java.nio.file.*;
import java.sql.*;
import java.util.*;
import org.flywaydb.core.Flyway;

// Offline only. Neither this entry point nor the SQLite driver is packaged in the web application.
public final class ImportSqlite {
    private record Table(String name, String columns) {}
    private static final List<Table> TABLES = List.of(
        new Table("users","id,studentId,passwordHash,role,nickname,avatarUrl,bio,interests,banned"),
        new Table("follows","followerId,followeeId,createdAt"),
        new Table("uploads","url,userId,mime,byteSize,createdAt"),
        new Table("posts","id,authorId,content,visibility,createdAt"),
        new Table("post_images","postId,ordinalNo,url"),
        new Table("comments","id,postId,authorId,content,createdAt,parentId,rootId,deletedAt,clientCommentId"),
        new Table("likes","postId,userId,createdAt"),
        new Table("bookmarks","postId,userId,createdAt"),
        new Table("conversations","id,userLow,userHigh,initiatorId,requestState,acceptedAt,createdAt,lastMessageAt"),
        new Table("conversation_members","conversationId,userId,lastReadMessageId"),
        new Table("messages","id,conversationId,senderId,kind,body,postId,clientMessageId,createdAt"),
        new Table("notifications","id,recipientId,actorId,eventType,postId,commentId,createdAt,readAt")
    );

    public static void main(String[] args) throws Exception {
        // All importer connections are scoped by try-with-resources in this short-lived Maven process.
        System.setProperty("com.mysql.cj.disableAbandonedConnectionCleanup", "true");
        String source = Objects.requireNonNull(System.getenv("IMPORT_SQLITE"), "Set IMPORT_SQLITE to a backup file");
        String target = Objects.requireNonNull(System.getenv("IMPORT_TARGET"), "Choose h2 or mysql");
        boolean mysql = target.equals("mysql");
        if (!mysql && !target.equals("h2")) throw new IllegalArgumentException("Choose h2 or mysql");
        String url = mysql ? System.getenv("DB_URL") : "jdbc:h2:file:./data/litchi;MODE=MySQL;DATABASE_TO_UPPER=FALSE;WRITE_DELAY=0";
        if (mysql && (url == null || !url.startsWith("jdbc:mysql://"))) throw new IllegalArgumentException("Set DB_URL");
        String user = mysql ? System.getenv("DB_USER") : "sa";
        String password = mysql ? System.getenv("DB_PASSWORD") : "";
        migrate(Path.of(source), url, user, password);
    }

    static void migrate(Path source, String url, String user, String password) throws SQLException {
        if (!Files.isRegularFile(source)) throw new IllegalArgumentException("Missing SQLite backup");
        try (Connection old = DriverManager.getConnection("jdbc:sqlite:" + source.toUri() + "?mode=ro")) {
            old.setAutoCommit(false);
            Flyway.configure().dataSource(url, user, password).load().migrate();
            try (Connection db = DriverManager.getConnection(url, user, password)) {
                db.setAutoCommit(false);
                try {
                    for (Table table : TABLES) {
                        if (count(db, table) != 0) throw new SQLException("Target must be empty: " + table.name);
                    }
                    for (Table table : TABLES) copy(old, db, table);
                    db.commit();
                } catch (Exception e) {
                    db.rollback();
                    throw e;
                }
            }
        }
    }

    private static long count(Connection db, Table table) throws SQLException {
        try (Statement stmt = db.createStatement();
             ResultSet rows = stmt.executeQuery("SELECT COUNT(*) FROM " + table.name)) {
            rows.next();
            return rows.getLong(1);
        }
    }

    private static void copy(Connection old, Connection db, Table table) throws SQLException {
        String columns = table.columns.replace("ordinalNo","position").replace("byteSize","size")
                .replace("body","text").replace("eventType","type");
        int n = columns.split(",").length;
        String markers = String.join(",", Collections.nCopies(n, "?"));
        String insert = "INSERT INTO " + table.name + "(" + table.columns + ") VALUES(" + markers + ")";
        try (Statement stmt = old.createStatement();
             ResultSet rows = stmt.executeQuery("SELECT " + columns + " FROM " + table.name + " ORDER BY rowid");
             PreparedStatement write = db.prepareStatement(insert)) {
            while (rows.next()) {
                for (int i = 1; i <= n; i++) write.setObject(i, rows.getObject(i));
                write.executeUpdate();
            }
        }
        long expected = count(old, table);
        if (count(db, table) != expected) throw new SQLException("Count mismatch: " + table.name);
        System.out.println(table.name + " " + expected);
    }
}
