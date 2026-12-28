package campus.common;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.Base64;

public record Cursor(String createdAt, String id) {
    private static final ObjectMapper JSON = new ObjectMapper();

    public String encode() {
        try {
            return Base64.getUrlEncoder().withoutPadding().encodeToString(JSON.writeValueAsBytes(this));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    public static Cursor parse(String value, boolean search) {
        if (value == null) return new Cursor(search ? "-1" : "9999-12-31T23:59:59.999Z", "");
        Api.validate(value.length() <= 512 && !value.isEmpty(), "分页游标无效");
        try {
            Cursor key = JSON.readValue(Base64.getUrlDecoder().decode(value), Cursor.class);
            if (key.id.isBlank() || key.id.length() > 100) throw new IllegalArgumentException();
            if (search) {
                if (!key.createdAt.matches("[012]")) throw new IllegalArgumentException();
            } else {
                Instant.parse(key.createdAt);
            }
            return key;
        } catch (Exception e) {
            throw new Api.Failure(400, "VALIDATION_ERROR", "分页游标无效");
        }
    }
}
