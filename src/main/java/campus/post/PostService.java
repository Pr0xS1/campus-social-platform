package campus.post;

import campus.account.*;
import campus.common.Cursor;
import campus.notice.NoticeMapper;
import campus.post.PostDto.*;
import java.net.URI;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static campus.common.Api.*;

@Service
@Transactional
class PostService {
    private final Session session;
    private final AccountMapper users;
    private final PostMapper db;
    private final NoticeMapper notices;

    PostService(Session session, AccountMapper users, PostMapper db, NoticeMapper notices) {
        this.session = session;
        this.users = users;
        this.db = db;
        this.notices = notices;
    }

    private Map<String,Summary> summaries(List<Row> rows) {
        if (rows.isEmpty()) return Map.of();
        var images = db.images(rows.stream().map(Row::id).toList()).stream()
                .collect(Collectors.groupingBy(Image::postId, Collectors.mapping(Image::url, Collectors.toList())));
        Map<String,Summary> result = new LinkedHashMap<>();
        for (Row r : rows) {
            var author = new Author(r.authorId(), r.nickname(), r.avatarUrl());
            result.put(r.id(), new Summary(r.id(), author, r.content(), images.getOrDefault(r.id(), List.of()),
                    r.visibility(), r.likeCount(), r.commentCount(), r.likedByMe(), r.bookmarkedByMe(), r.createdAt()));
        }
        return result;
    }

    private Page<Summary> posts(List<Row> rows, int size) {
        var page = page(rows, size, r -> new Cursor(r.sortTime(), r.id()).encode());
        return new Page<>(List.copyOf(summaries(page.items()).values()), page.nextCursor());
    }

    Page<Hit> search(Search query) {
        String term = query.keyword() == null ? "" : query.keyword().strip();
        validate(!term.isEmpty() && term.length() <= 24 && term.indexOf(0) < 0, "搜索词应为 1 至 24 字");
        int size = query.limit() == null ? 20 : query.limit();
        validate(size >= 1 && size <= 20, "每页应为 1 至 20 条");
        var rows = db.search(term, Cursor.parse(query.cursor(), false), size + 1);
        return page(rows, size, r -> new Cursor(r.createdAt(), r.id()).encode());
    }

    Page<Summary> feed(Map<String,String> query, boolean following) {
        validate("all".equals(query.getOrDefault("scope", "all")), "scope 只支持 all");
        String author = query.getOrDefault("authorId", "");
        validate(author.length() <= 100, "authorId 格式不正确");
        String viewer = following ? session.require() : session.viewer();
        int size = limit(query.get("limit"));
        Cursor key = Cursor.parse(query.get("cursor"), false);
        return posts(db.feed(viewer, viewer, author.isEmpty() ? null : author, following, key, size + 1), size);
    }

    Object activity(String profile, String section, Map<String,String> query) {
        boolean own = profile == null;
        String viewer = own ? session.require() : session.viewer();
        String owner = own ? viewer : profile;
        String privateOwner = own ? viewer : null;
        boolean bookmark = section.equals("bookmarks");
        if (!own) {
            var u = users.byId(owner);
            found(!bookmark && u != null && !u.banned(), "用户不存在或暂时无法访问");
        }
        if (section.equals("activity-counts")) {
            var counts = db.counts(owner, privateOwner);
            if (own) counts.put("bookmarks", db.bookmarks(owner));
            return counts;
        }
        int size = limit(query.get("limit"));
        Cursor key = Cursor.parse(query.get("cursor"), false);
        if (!section.equals("comments")) {
            return posts(db.reactions(viewer, owner, privateOwner, bookmark, key, size + 1), size);
        }
        String type = query.getOrDefault("type", "all");
        validate(Set.of("all", "post", "reply").contains(type), "评论分类应为 all、post 或 reply");
        var page = page(db.history(owner, privateOwner, type, key, size + 1), size,
                c -> new Cursor(c.createdAt(), c.id()).encode());
        var ids = page.items().stream().map(CommentRow::postId).distinct().toList();
        if (ids.isEmpty()) return page;
        var posts = summaries(db.summaries(viewer, privateOwner, ids));
        var items = page.items().stream().map(c -> new History(c.id(), c.content(), c.createdAt(),
                c.parentId(), c.rootId(), c.reply(), posts.get(c.postId()))).toList();
        return new Page<>(items, page.nextCursor());
    }

    Detail detail(String id) {
        String viewer = session.viewer();
        var post = summaries(db.summaries(viewer, viewer, List.of(id))).get(id);
        found(post != null, "动态不存在或不可见");
        List<Comment> comments = new ArrayList<>();
        Map<String,Removed> removed = new LinkedHashMap<>();
        for (var c : db.thread(id)) {
            if (c.deletedAt() == null) comments.add(c.view());
            else removed.put(c.id(), new Removed(c.id(), c.parentId(), c.rootId(), c.createdAt(), c.deletedAt()));
        }
        // Only deleted ancestors of surviving replies are returned. Never include their text or author.
        Set<String> needed = new HashSet<>();
        for (var c : comments) {
            var p = removed.get(c.parentId());
            while (p != null && needed.add(p.id())) p = removed.get(p.parentId());
        }
        removed.keySet().retainAll(needed);
        return new Detail(post, comments, List.copyOf(removed.values()));
    }

    private boolean validUrl(String url, String me) {
        if (url.startsWith("/uploads/")) return db.owns(url, me);
        try {
            URI parsed = URI.create(url);
            return parsed.getHost() != null && ("http".equalsIgnoreCase(parsed.getScheme())
                    || "https".equalsIgnoreCase(parsed.getScheme()));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    Detail publish(Draft draft) {
        String me = session.require();
        String content = draft.content.strip();
        String visibility = draft.visibility;
        var images = draft.imageUrls;
        validate(content.length() <= 2000, "动态正文不能超过 2000 字");
        validate(images.size() <= 9, "最多添加 9 张图片");
        validate(!content.isEmpty() || !images.isEmpty(), "请填写正文或添加图片");
        validate(Set.of("public","private").contains(visibility), "可见范围不正确");
        String post = id();
        db.insert(new Post(post, me, content, visibility, now()));
        int i = 0;
        for (String image : images) {
            validate(image != null && image.length() <= 2048 && validUrl(image.strip(), me),
                    "图片地址无效或不属于当前账号，请重新上传");
            db.image(post, i++, image.strip());
        }
        return detail(post);
    }

    private Post lock(String id, String me) {
        Post post = db.lock(id);
        found(post != null && (post.visibility().equals("public") || me.equals(post.authorId())), "动态不存在或不可见");
        return post;
    }

    Object delete(String id) {
        String me = session.require();
        check(lock(id, me).authorId().equals(me), 403, "FORBIDDEN", "只能删除自己发布的动态");
        db.delete(id);
        return Map.of("id", id);
    }

    Object react(String id, boolean bookmark, boolean add) {
        String me = session.require();
        Post post = lock(id, me);
        if (add && !db.reacted(bookmark, id, me)) {
            String time = now();
            db.react(bookmark, id, me, time);
            if (!bookmark && !me.equals(post.authorId())) notices.add(post.authorId(), me, "like", id, null, time);
        } else if (!add) {
            db.undo(bookmark, id, me);
            if (!bookmark) notices.withdrawLike(me, id);
        }
        return bookmark ? Map.of("bookmarkedByMe", add) : Map.of("likedByMe", add, "likeCount", db.likes(id));
    }

    Object comment(String post, CommentInput input) {
        String me = session.require();
        String content = input.content() == null ? "" : input.content().strip();
        validate(!content.isEmpty() && content.length() <= 500, "评论应为 1 至 500 字");
        String key = input.clientCommentId(), parent = input.parentId();
        validate(key == null || key.matches("[\\w-]{1,100}"), "评论标识无效");
        validate(parent == null || (!parent.isBlank() && parent.length() <= 100), "回复目标 ID 格式不正确");
        String recipient = lock(post, me).authorId();
        var old = key == null ? null : db.previous(me, key);
        if (old != null) {
            check(old.postId().equals(post) && old.deletedAt() == null && old.content().equals(content)
                    && Objects.equals(old.parentId(), parent), 409, "COMMENT_CONFLICT", "评论标识冲突");
            return Map.of("comment", old.view(), "commentCount", db.count(post));
        }
        String root = null;
        if (parent != null) {
            var target = db.comment(post, parent);
            found(target != null, "回复目标不存在或不可见");
            check(target.deletedAt() == null, 409, "COMMENT_DELETED", "该评论已删除，无法回复");
            recipient = target.authorId();
            root = Objects.requireNonNullElse(target.rootId(), parent);
        }
        String cid = id(), time = now();
        db.add(cid, post, me, content, time, parent, root, key);
        if (!me.equals(recipient)) notices.add(recipient, me, parent == null ? "comment" : "reply", post, cid, time);
        return Map.of("comment", db.comment(post, cid).view(), "commentCount", db.count(post));
    }

    Object removeComment(String post, String id) {
        String me = session.require();
        lock(post, me);
        var row = db.comment(post, id);
        found(row != null && row.deletedAt() == null, "评论不存在或已删除");
        check(me.equals(row.authorId()), 403, "FORBIDDEN", "只能删除自己发表的评论");
        String time = now();
        db.erase(id, time);
        notices.withdrawComment(id);
        return Map.of("id", id, "deletedAt", time, "commentCount", db.count(post));
    }
}
