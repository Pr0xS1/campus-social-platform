package campus.account;

import campus.account.AccountDto.User;
import jakarta.servlet.http.*;
import java.security.*;
import java.util.*;
import org.springframework.stereotype.Component;
import static campus.common.Api.check;
import static java.nio.charset.StandardCharsets.UTF_8;

@Component
public class Session {
    private final HttpServletRequest request;
    private final AccountMapper mapper;
    private static final SecureRandom RANDOM = new SecureRandom();

    public Session(HttpServletRequest request, AccountMapper mapper) {
        this.request = request;
        this.mapper = mapper;
    }

    static String random(int size) {
        byte[] bytes = new byte[size];
        RANDOM.nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }

    static String digest(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    String tokenHash() {
        Cookie[] cookies = request.getCookies();
        if (cookies != null) for (Cookie c : cookies) {
            if (c.getName().equals("sid") && c.getValue().matches("[a-f0-9]{64}")) return digest(c.getValue());
        }
        return null;
    }

    User current() {
        String hash = tokenHash();
        return hash == null ? null : mapper.session(hash, System.currentTimeMillis());
    }

    public String viewer() {
        User user = current();
        return user == null ? null : user.id();
    }

    public String require() {
        String id = viewer();
        check(id != null, 401, "UNAUTHORIZED", "请先登录");
        String expected = request.getHeader("X-Litchi-User");
        check(expected == null || expected.equals(id), 401, "SESSION_CHANGED", "登录账号已更换");
        return id;
    }

    void admin() {
        User actor = current();
        check(actor != null, 401, "UNAUTHORIZED", "请先登录");
        check("admin".equals(actor.role()), 403, "FORBIDDEN", "仅管理员可操作");
    }
}
