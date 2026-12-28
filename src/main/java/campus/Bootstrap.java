package campus;

import campus.account.*;
import campus.post.PostDto.Post;
import campus.post.PostMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.*;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import static campus.common.Api.*;

@Component
class Bootstrap implements ApplicationRunner {
    private final AccountService accounts;
    private final AccountMapper users;
    private final PostMapper posts;
    @Value("${litchi.admin-password}") private String password;
    @Value("${litchi.seed-demo}") private boolean demo;

    Bootstrap(AccountService accounts, AccountMapper users, PostMapper posts) {
        this.accounts = accounts;
        this.users = users;
        this.posts = posts;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (!password.isEmpty()) accounts.initialize("admin", id(), password, "admin", "管理员", null, "", "[]");
        if (!demo || posts.total() > 0 || users.byNumber("90000001") != null || users.byNumber("90000002") != null
                || users.byId("user-01") != null || users.byId("user-02") != null) return;
        accounts.initialize("90000001", "user-01", "litchiDemo123", "student", "阿橘", "/mock/media/aju.svg",
                "喜欢夜跑和摄影，记录校园里的每个傍晚。", "[\"跑步\",\"摄影\"]");
        accounts.initialize("90000002", "user-02", "litchiDemo123", "student", "林夏", "/mock/media/linxia.svg",
                "篮球场边常驻摄影师。", "[\"篮球\",\"摄影\"]");
        example(1, 3, "今晚七点，南区操场夜跑，有人一起吗？跑三公里，东门集合！", null);
        example(2, 18, "下午路过球场，刚好拍到这个上篮。11 号同学来认领一下照片吧！", "basketball.png");
        example(3, 42, "给天文社做了段流星雨动画，想放在下次观星活动的开场。", "meteors.jpg");
        comment(1, 1, 2, 2, "算我一个，七点东门见！");
        comment(2, 1, 1, 1, "好呀，记得穿亮色衣服，跑完一起拉伸。");
        comment(3, 2, 1, 15, "这张抓拍太有感觉了！11 号同学快来看看。");
        comment(4, 2, 2, 12, "谢谢阿橘，我也很喜欢这张。");
        comment(5, 3, 2, 30, "流星雨动画的氛围感拉满了，观星活动加油！");
    }

    private String ago(int minutes) {
        return timestamp(java.time.Instant.now().minusSeconds(minutes * 60L));
    }

    private void example(int n, int minutes, String content, String image) {
        String post = "post-00" + n;
        posts.insert(new Post(post, n == 2 ? "user-02" : "user-01", content, "public", ago(minutes)));
        if (image != null) posts.image(post, 0, "/mock/media/" + image);
        posts.react(false, post, n == 2 ? "user-01" : "user-02", ago(minutes - 1));
    }

    private void comment(int n, int post, int user, int minutes, String content) {
        posts.add("seed-comment-00" + n, "post-00" + post, "user-0" + user, content, ago(minutes), null, null, null);
    }
}
