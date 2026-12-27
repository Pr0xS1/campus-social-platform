package campus.notice;

import campus.account.Session;
import campus.notice.NoticeDto.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static campus.common.Api.*;

@Service
@Transactional
class NoticeService {
    private final Session session;
    private final NoticeMapper db;
    NoticeService(Session session, NoticeMapper db) {
        this.session = session;
        this.db = db;
    }

    Inbox list(Map<String,String> query) {
        String me = session.require();
        int size = limit(query.get("limit"));
        String type = query.getOrDefault("type", "all");
        check(Set.of("all","likes","comments").contains(type), 400, "BAD_FILTER", "通知分类无效");
        long cursor = query.containsKey("cursor") ? positive(query.get("cursor")) : Long.MAX_VALUE;
        long end = db.latest(me);
        var page = page(db.list(me, type, cursor, end, size + 1), size, Row::id);
        return new Inbox(page.items().stream().map(Row::view).toList(), page.nextCursor(), end, db.unread(me));
    }

    Map<String,Long> read(Long id, boolean all) {
        String me = session.require();
        check(id != null && id >= 0 && id <= 9007199254740991L, 400, "BAD_SNAPSHOT", "通知序号无效");
        if (!all) found(db.visible(me, id), "通知不存在或已失效");
        db.read(me, all ? 0 : id, id, now());
        return Map.of("unread", db.unread(me));
    }
}
