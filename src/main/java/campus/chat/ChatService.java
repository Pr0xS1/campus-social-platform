package campus.chat;

import campus.account.*;
import campus.notice.NoticeMapper;
import campus.chat.ChatDto.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static campus.common.Api.*;

@Service
@Transactional
class ChatService {
    private final ChatMapper db;
    private final AccountMapper users;
    private final Session session;
    private final NoticeMapper notices;

    ChatService(ChatMapper db, AccountMapper users, Session session, NoticeMapper notices) {
        this.db = db;
        this.users = users;
        this.session = session;
        this.notices = notices;
    }

    private Peer peer(String me, String other, boolean write) {
        check(!me.equals(other), 400, "SELF_CHAT", "不能给自己发送私信");
        // Both directions of a first send lock the same user pair in ID order.
        if (write) users.lockUsers(me, other);
        Peer row = db.chat(me, other);
        check(row != null, 404, "NO_PEER", "用户不存在或暂时无法访问");
        return row;
    }

    Chat chat(String other) { return peer(session.require(), other, false).describe(); }

    Counts counts() {
        String me = session.require();
        Totals totals = db.totals(me);
        return new Counts(me, totals.messages(), totals.requests(), notices.unread(me));
    }

    Page<Conversation> inbox(Map<String,String> q) {
        String me = session.require();
        String box = q.getOrDefault("box", "inbox");
        check(Set.of("inbox", "requests").contains(box), 400, "BAD_BOX", "会话分类无效");
        int size = limit(q.get("limit"));
        long cursor = q.containsKey("cursor") ? positive(q.get("cursor")) : Long.MAX_VALUE;
        var page = page(db.inbox(me, box.equals("requests"), cursor, size + 1), size, Entry::lastId);
        return new Page<>(page.items().stream().map(Entry::view).toList(), page.nextCursor());
    }

    Page<Author> targets(Map<String,String> q) {
        String me = session.require();
        int size = limit(q.get("limit"));
        String peer = "";
        long last = Long.MAX_VALUE;
        if (q.containsKey("cursor")) {
            String key = q.get("cursor");
            check(key.matches("[0-9]{1,16}:[\\w-]{1,100}"), 400, "BAD_CURSOR", "分页参数无效");
            String[] parts = key.split(":");
            last = parts[0].equals("0") ? 0 : positive(parts[0]);
            peer = parts[1];
        }
        var page = page(db.targets(me, last, peer, size + 1), size, t -> t.latest() + ":" + t.id());
        return new Page<>(page.items().stream().map(t -> new Author(t.id(), t.nickname(), t.avatarUrl())).toList(),
                page.nextCursor());
    }

    History history(String other, Map<String,String> q) {
        Chat chat = chat(other);
        Long id = chat.conversationId();
        int size = limit(q.get("limit"));
        boolean newer = q.containsKey("after");
        check(!(newer && q.containsKey("before")), 400, "BAD_CURSOR", "分页参数无效");
        String bound = q.get(newer ? "after" : "before");
        long cursor = bound == null ? Long.MAX_VALUE : positive(bound);
        var rows = newer ? db.after(id, cursor, size + 1) : db.before(id, cursor, size + 1);
        var page = page(rows, size, Message::id);
        if (!newer) Collections.reverse(page.items());
        List<Long> invalid = newer && q.containsKey("refreshFrom")
                ? db.invalid(id, positive(q.get("refreshFrom")), cursor) : List.of();
        return new History(chat, page.items(), page.nextCursor(), invalid);
    }

    private void decide(long id, String me, boolean accept) {
        db.decide(id, accept ? "accepted" : "ignored", accept ? now() : null);
        db.read(id, me, db.first(id));
    }

    Chat request(String other, Action action) {
        String me = session.require();
        Peer row = peer(me, other, true);
        boolean accept = "accept".equals(action.action());
        check(accept || "ignore".equals(action.action()), 400, "BAD_ACTION", "请求操作无效");
        check(row.describe().canHandleRequest(), 403, "NO_REQUEST", "没有可处理的消息请求");
        decide(row.conversationId(), me, accept);
        return chat(other);
    }

    Object read(String other, Read data) {
        String me = session.require();
        Long id = peer(me, other, true).conversationId();
        Long through = data.throughMessageId();
        check(through != null && db.belongs(id, through), 404, "NO_MESSAGE", "消息不存在或不可见");
        db.read(id, me, through);
        return Map.of("ok", true);
    }

    Sent send(String other, Send data) {
        String me = session.require();
        Peer row = peer(me, other, true);
        Long id = row.conversationId();
        boolean share = "post".equals(data.kind());
        String post = data.postId();
        String text = data.text() == null ? null : data.text().strip();
        check(share ? text == null : "text".equals(data.kind()) && post == null,
                400, "BAD_KIND", "消息类型与内容不匹配");
        if (share) {
            check(post != null && post.matches("[\\w-]{1,100}"), 400, "BAD_POST", "动态 ID 无效");
            check(row.describe().canShare(), 403, "SHARE_FORBIDDEN", "当前无法向该用户转发动态");
            check(db.available(post), 404, "POST_UNAVAILABLE", "原帖已删除或不可见");
        } else {
            check(text != null && !text.isEmpty() && text.indexOf(0) < 0 && text.codePointCount(0,text.length()) <= 500,
                    400, "BAD_TEXT", "私信应为 1 至 500 个字");
        }
        String key = data.clientMessageId();
        check(key != null && key.matches("[\\w-]{1,100}"), 400, "BAD_ID", "消息标识无效");
        Message old = db.previous(me, key);
        if (old != null) {
            check(Objects.equals(id, old.conversationId()) && Objects.equals(text, old.text())
                    && Objects.equals(post, old.postId()) && data.kind().equals(old.kind()), 409, "ID_CONFLICT", "消息标识冲突");
            return new Sent(old, row.describe());
        }
        check(!row.state().equals("waiting"), 409, "WAITING", "等待对方接受消息请求");
        check(!row.state().equals("blocked"), 403, "BLOCKED", "当前无法向该用户发送消息");
        String time = now();
        if (id == null) {
            db.create(me, other, time);
            id = db.chat(me, other).conversationId();
            db.members(id, me, other);
        } else if (!me.equals(row.initiatorId()) && !"accepted".equals(row.requestState())) {
            decide(id, me, true);
        }
        db.send(id, me, data.kind(), text, post, key, time);
        db.touch(id, time);
        return new Sent(db.previous(me, key), chat(other));
    }
}
