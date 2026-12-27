package campus.social;

import campus.account.*;
import campus.account.AccountDto.User;
import campus.common.Cursor;
import campus.social.SocialDto.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static campus.common.Api.*;

@Service
@Transactional
class SocialService {
    private final AccountMapper users;
    private final AccountService accounts;
    private final SocialMapper db;
    private final Session session;

    SocialService(AccountMapper users, AccountService accounts, SocialMapper db, Session session) {
        this.users = users;
        this.accounts = accounts;
        this.db = db;
        this.session = session;
    }

    private User author(String id) {
        User u = users.byId(id);
        found(u != null && !u.banned(), "用户不存在或暂时无法访问");
        return u;
    }

    Person profile(String id) {
        User u = author(id);
        return new Person(id, u.nickname(), u.avatarUrl(), u.bio(), accounts.tags(u.interests()),
                u.followingCount(), u.followerCount(), db.follows(session.viewer(), id));
    }

    Stats stats(String id) {
        User u = author(id);
        return new Stats(u.followingCount(), u.followerCount(), db.follows(session.viewer(), id));
    }

    Stats follow(String id, boolean add) {
        String me = session.require();
        validate(!me.equals(id), "不能关注自己");
        found(users.lockUsers(me, id).size() == 2, "用户不存在或暂时无法访问");
        if (add && !db.follows(me, id)) {
            check(author(me).followingCount() < 1000, 409, "FOLLOW_LIMIT", "关注人数已达上限（1000人），请先取消部分关注");
            db.add(me, id, now());
        } else if (!add) db.remove(me, id);
        return stats(id);
    }

    Page<Author> list(String id, boolean outgoing, String cursor) {
        if (id.equals("me") && outgoing) return new Page<>(db.following(session.require()), null);
        author(id);
        var page = page(db.list(id, outgoing, Cursor.parse(cursor, false)), 20,
                c -> new Cursor(c.createdAt(), c.id()).encode());
        return new Page<>(page.items().stream().map(c -> new Author(c.id(), c.nickname(), c.avatarUrl())).toList(),
                page.nextCursor());
    }

    Results search(Search query) {
        String me = session.viewer();
        String term = query.keyword() == null ? "" : query.keyword().strip();
        validate(!term.isEmpty() && term.length() <= 24 && term.indexOf(0) < 0, "请输入 1 至 24 字的学号或昵称");
        int limit = query.limit() == null ? 20 : query.limit();
        validate(limit > 0 && limit <= 20, "分页大小无效");
        Cursor key = Cursor.parse(query.cursor(), true);
        boolean numeric = term.matches("[0-9]{6,16}");
        var rows = db.search(term, numeric && me != null ? term : null, me,
                Integer.parseInt(key.createdAt()), key.id(), limit + 1);
        var page = page(rows, limit, m -> new Cursor(String.valueOf(m.priority()), m.id()).encode());
        var items = page.items().stream().map(m -> new Result(m.id(), m.nickname(), m.avatarUrl(), m.bio(),
                accounts.tags(m.interests()), m.followed(), m.id().equals(me),
                m.priority() == 0 ? "studentId" : "nickname")).toList();
        return new Results(items, rows.isEmpty() ? 0 : rows.get(0).total(), numeric && me == null, page.nextCursor());
    }
}
