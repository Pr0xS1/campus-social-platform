package campus.common;

import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeFormatterBuilder;
import java.util.*;
import java.util.function.Function;

public record Api<T>(T data) {
    public static <T> Api<T> ok(T data) { return new Api<>(data); }

    public record Author(String id, String nickname, String avatarUrl) {}
    public record Page<T>(List<T> items, Object nextCursor) {}

    public static <T> Page<T> page(List<T> rows, int limit, Function<T, Object> cursor) {
        boolean more = rows.size() > limit;
        return new Page<>(more ? rows.subList(0, limit) : rows, more ? cursor.apply(rows.get(limit - 1)) : null);
    }

    public static final class Failure extends RuntimeException {
        final int status;
        final String code;
        public Failure(int status, String code, String message) {
            super(message);
            this.status = status;
            this.code = code;
        }
    }

    public static void check(boolean valid, int status, String code, String message) {
        if (!valid) throw new Failure(status, code, message);
    }

    public static void validate(boolean valid, String message) {
        check(valid, 400, "VALIDATION_ERROR", message);
    }

    public static void found(boolean exists, String message) {
        check(exists, 404, "NOT_FOUND", message);
    }

    public static String id() { return UUID.randomUUID().toString(); }
    private static final DateTimeFormatter UTC = new DateTimeFormatterBuilder().appendInstant(3).toFormatter();
    public static String now() { return timestamp(Instant.now()); }
    public static String timestamp(Instant instant) { return UTC.format(instant); }

    public static long positive(String value) {
        check(value != null && value.matches("[1-9][0-9]{0,15}") && Long.parseLong(value) <= 9007199254740991L,
                400, "BAD_CURSOR", "分页参数无效");
        return Long.parseLong(value);
    }

    public static int limit(String value) {
        long size = value == null ? 20 : positive(value);
        check(size <= 50, 400, "BAD_CURSOR", "分页参数无效");
        return (int) size;
    }
}
