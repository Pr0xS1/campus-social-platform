package campus.account;

import campus.account.AccountDto.*;
import campus.common.Api.Page;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.security.MessageDigest;
import java.util.*;
import org.bouncycastle.crypto.generators.SCrypt;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static java.nio.charset.StandardCharsets.UTF_8;
import static campus.common.Api.*;
import static campus.account.Session.*;

@Service
@Transactional
public class AccountService {
    private final AccountMapper db;
    private final Session session;
    private final ObjectMapper json;
    private static final String DEFAULT = "/logo/litchi.svg";

    public AccountService(AccountMapper db, Session session, ObjectMapper json) {
        this.db = db;
        this.session = session;
        this.json = json;
    }

    // Same UTF-8 salt and scrypt parameters as the original accounts.
    private String hash(String password, String salt) {
        validate(password != null && password.length() >= 8 && password.length() <= 128, "密码长度应为 8 至 128 位");
        byte[] key = SCrypt.generate(password.getBytes(UTF_8), salt.getBytes(UTF_8), 16384, 8, 1, 64);
        return salt + ":" + HexFormat.of().formatHex(key);
    }

    public List<String> tags(String raw) {
        try {
            return Arrays.asList(json.readValue(raw, String[].class));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private Profile view(User u) {
        return u == null ? null : new Profile(u.id(), u.nickname(), u.avatarUrl(), u.bio(), tags(u.interests()),
                u.followingCount(), u.followerCount(), u.studentId(), u.role(), u.banned());
    }

    private User profile(Input in, User old) {
        String name = Objects.requireNonNullElse(in.nickname(), old.nickname());
        String bio = Objects.requireNonNullElse(in.bio(), old.bio());
        String avatar = Objects.requireNonNullElse(in.avatarUrl(), old.avatarUrl());
        List<String> interests = Objects.requireNonNullElse(in.interests(), tags(old.interests()));
        validate(!name.isBlank() && name.length() <= 24, "请填写 1 至 24 字的昵称");
        validate(bio.length() <= 160, "简介最多 160 字");
        validate(interests.size() <= 8 && interests.stream().allMatch(t -> t != null && !t.isBlank()
                && t.length() <= 16), "最多 8 个兴趣，每个限 16 字");
        validate(Set.of(DEFAULT, "/mock/media/aju.svg", "/mock/media/linxia.svg").contains(avatar)
                || avatar.length() < 150000 && avatar.matches("(?i)data:image/jpeg;base64,[a-z0-9+/]+=*"), "请重新选择头像");
        String labels = json.valueToTree(interests.stream().map(String::strip).distinct().toList()).toString();
        return new User(old.id(), old.studentId(), old.passwordHash(), old.role(), name.strip(), avatar, bio.strip(),
                labels, old.banned(), old.followingCount(), old.followerCount());
    }

    public void initialize(String number, String id, String password, String role, String name, String avatar,
                           String bio, String interests) {
        if (db.byNumber(number) == null) {
            db.insert(new User(id, number, hash(password, random(16)), role, name,
                    avatar == null ? DEFAULT : avatar, bio, interests, false, 0, 0));
        }
    }

    public Profile me() { return view(session.current()); }
    record Login(Profile user, ResponseCookie cookie) {}

    private Login signIn(User u, boolean remember) {
        String token = random(32);
        long now = System.currentTimeMillis();
        long seconds = remember ? 14 * 86400 : 86400;
        db.expire(now);
        db.login(digest(token), u.id(), now + seconds * 1000);
        return new Login(view(u), cookie(token, remember ? seconds : -1));
    }

    private ResponseCookie cookie(String token, long seconds) {
        return ResponseCookie.from("sid", token).httpOnly(true).path("/").sameSite("Lax").maxAge(seconds).build();
    }

    public Login register(Input in) {
        validate(in.studentId() != null && in.studentId().matches("[0-9]{6,16}"), "学号应为 6 至 16 位数字");
        User u = profile(in, new User(id(), in.studentId(), hash(in.password(), random(16)), "student",
                "", DEFAULT, "", "[]", false, 0, 0));
        check(db.byNumber(u.studentId()) == null, 409, "CONFLICT", "该学号已注册，请登录");
        db.insert(u);
        return signIn(u, false);
    }

    public Login login(Input in) {
        User u = db.byNumber(in.studentId());
        String hash = hash(in.password(), u == null ? random(16) : u.passwordHash().split(":")[0]);
        check(u != null && MessageDigest.isEqual(hash.getBytes(UTF_8), u.passwordHash().getBytes(UTF_8)),
                401, "UNAUTHORIZED", "学号或密码错误");
        check(!u.banned(), 403, "FORBIDDEN", "账号已封禁，请联系管理员");
        return signIn(u, Boolean.TRUE.equals(in.rememberMe()));
    }

    public ResponseCookie logout() {
        db.logout(session.tokenHash());
        return cookie("", 0);
    }

    public void reset(Input in) {
        User u = db.byNumber(in.studentId());
        validate(u != null && in.code() != null && db.consume(u.id(), digest(in.code()), System.currentTimeMillis()) == 1,
                "验证码无效或已过期");
        db.password(u.id(), hash(in.newPassword(), random(16)));
        db.revoke(u.id());
    }

    public Profile edit(Input in) {
        String id = session.require();
        db.lock(id);
        User edited = profile(in, db.byId(id));
        db.update(edited);
        return view(edited);
    }

    public Page<Profile> students() {
        session.admin();
        return new Page<>(db.students().stream().map(this::view).toList(), null);
    }

    private User student(String id) {
        session.admin();
        db.lock(id);
        User u = db.byId(id);
        found(u != null && u.role().equals("student") && !u.studentId().startsWith("demo:"), "学生不存在");
        return u;
    }

    public Profile status(String id, Status data) {
        student(id);
        validate(data.banned() != null, "请选择账号状态");
        db.ban(id, data.banned() ? 1 : 0);
        if (data.banned()) {
            db.revoke(id);
            db.clearCode(id);
        }
        return view(db.byId(id));
    }

    public Profile resetProfile(String id) {
        User u = student(id);
        db.update(profile(new Input(null, null, null, "荔友" + id.substring(0, Math.min(4, id.length())),
                DEFAULT, "", List.of(), null, null), u));
        return view(db.byId(id));
    }

    public Map<String,String> issue(String id) {
        validate(!student(id).banned(), "请先解封账号");
        String code = random(8);
        db.clearCode(id);
        db.issue(id, digest(code), System.currentTimeMillis() + 600000);
        return Map.of("code", code);
    }
}
