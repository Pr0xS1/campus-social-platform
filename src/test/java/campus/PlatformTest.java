package campus;

import com.fasterxml.jackson.databind.*;
import jakarta.servlet.http.Cookie;
import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpMethod;
import org.springframework.mock.web.*;
import org.springframework.test.context.*;
import org.springframework.test.web.servlet.MockMvc;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

@SpringBootTest(properties={
    "spring.datasource.url=${TEST_DB_URL:jdbc:h2:mem:test;MODE=MySQL;DATABASE_TO_UPPER=FALSE}",
    "spring.datasource.username=${TEST_DB_USER:sa}", "spring.datasource.password=${TEST_DB_PASSWORD:}",
    "litchi.admin-password=AdminForTests", "litchi.seed-demo=true"
})
@AutoConfigureMockMvc
class PlatformTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @TempDir static Path temp;
    @DynamicPropertySource
    static void uploadPath(DynamicPropertyRegistry registry) {
        registry.add("litchi.upload-dir", () -> temp.toString());
    }

    record User(Cookie cookie, String id, String number) {}
    static final String PASS = "Student123";
    static final String POSTS = "/api/posts";
    static final String ME = "/api/me/";
    static final String USERS = "/api/users/";

    MockHttpServletResponse call(User user, String method, String url, Object body, int status) throws Exception {
        var request = request(HttpMethod.valueOf(method), url);
        if (user != null) request.cookie(user.cookie());
        if (body != null) request.contentType("application/json").content(json.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        assertEquals(status, response.getStatus(), () -> method + " " + url + " " + new String(response.getContentAsByteArray(),java.nio.charset.StandardCharsets.UTF_8));
        return response;
    }

    JsonNode data(User u, String method, String url, Object body) throws Exception {
        int status = method.equals("POST") && (url.equals(POSTS) || url.endsWith("/comments") && url.startsWith(POSTS)) ? 201 : 200;
        return json.readTree(call(u, method, url, body, status).getContentAsByteArray()).get("data");
    }

    JsonNode read(User u, String path) throws Exception { return data(u, "GET", path, null); }
    JsonNode send(User u, String path, Object body) throws Exception { return data(u, "POST", path, body); }
    JsonNode putData(User u, String path) throws Exception { return data(u, "PUT", path, Map.of()); }

    User sign(String action, String number, String password, String name) throws Exception {
        var res = call(null, "POST", "/api/auth/" + action,
                Map.of("studentId", number, "nickname", name, "password", password), 200);
        assertTrue(res.getHeader("Set-Cookie").contains("HttpOnly"));
        String token = res.getHeader("Set-Cookie").split(";")[0].substring(4);
        return new User(new Cookie("sid", token), json.readTree(res.getContentAsByteArray()).at("/data/id").asText(), number);
    }

    User student() throws Exception {
        String n = String.valueOf(ThreadLocalRandom.current().nextLong(1000000000L, 9999999999L));
        return sign("register", n, PASS, "同学" + n);
    }

    @Test void bannedPostsDisappearAndReturn() throws Exception {
        User a = student(), b = student(), admin = sign("login","admin","AdminForTests","");
        String search = POSTS + "/search", status = "/api/admin/users/" + a.id() + "/status";
        String term = "校园%_" + a.number();
        String id = send(a,POSTS,Map.of("content","正文" + term)).get("id").asText();
        send(a,POSTS,Map.of("content",term + "第二条"));
        send(a,POSTS,Map.of("content",term,"visibility","private"));
        send(b,POSTS,Map.of("content",term.replace("%_", "x")));
        var query = Map.of("keyword",term);
        assertEquals(2,send(a,search,query).get("items").size());
        var first = send(null,search,Map.of("keyword",term,"limit",1));
        var next = send(null,search,Map.of("keyword",term,"cursor",first.get("nextCursor").asText()));
        assertEquals(1,next.get("items").size());
        assertNotEquals(first.at("/items/0/id"),next.at("/items/0/id"));
        call(null,"POST",search,Map.of("keyword"," "),400);
        putData(b,POSTS+"/"+id+"/bookmark");
        data(admin,"PATCH",status,Map.of("banned",true));
        assertEquals(0,send(null,search,query).get("items").size());
        assertEquals(0,read(b,POSTS+"?authorId="+a.id()).get("items").size());
        assertEquals(0,read(b,"/api/me/bookmarks").get("items").size());
        call(null,"GET",POSTS+"/"+id,null,404);
        call(b,"PUT",POSTS+"/"+id+"/like",Map.of(),404);
        data(admin,"PATCH",status,Map.of("banned",false));
        assertEquals(2,send(null,search,query).get("items").size());
        assertEquals(id,read(b,"/api/me/bookmarks").at("/items/0/id").asText());
    }

    @Test void staticBoundary() throws Exception {
        for (String path : List.of("/", "/index.html","/main.js","/vendor/axios/axios.min.js","/logo/litchi.svg","/mock/media/aju.svg",
                "/mock/media/linxia.svg","/mock/media/basketball.png","/mock/media/meteors.jpg")) call(null,"GET",path,null,200);
        for (String path : List.of("/mock/feed.js","/mock/media/meteors.mp4",
                "/pom.xml","/README.md","/application.properties","/db/migration/V1__campus.sql",
                "/src/test/java/campus/PlatformTest.java","/database/campus.db","/mock/README.md","/uploads/.previews/a.webp",
                "/uploads/test.png","/api/missing")) call(null,"GET",path,null,404);
        var blocked = mvc.perform(post(POSTS).header("Origin","https://wrong.example")
                .contentType("application/json").content("{}")).andReturn().getResponse();
        assertEquals(403, blocked.getStatus());
        assertEquals("FORBIDDEN",json.readTree(blocked.getContentAsByteArray()).at("/error/code").asText());
    }

    @Test void accounts() throws Exception {
        User a = student(), admin = sign("login", "admin", "AdminForTests", "");
        assertTrue(read(null, "/api/auth/me").isNull());
        assertEquals(a.id(), read(a,"/api/auth/me").get("id").asText());
        call(null,"POST","/api/auth/register",Map.of("studentId",a.number(),"password",PASS,"nickname","重复"),409);
        call(a,"GET","/api/admin/users",null,403);
        assertTrue(read(admin,"/api/admin/users").get("items").size()>0);
        assertEquals(1,data(a,"PATCH",USERS+"me",Map.of("interests",List.of("音乐","音乐"))).get("interests").size());
        String target = "/api/admin/users/" + a.id();
        send(admin,target+"/reset-profile",Map.of());
        var code = send(admin,target+"/reset-code",Map.of()).get("code").asText();
        var body = Map.of("studentId",a.number(),"code",code,"newPassword","NewPassword");
        call(null,"POST","/api/auth/password-reset",Map.of("studentId",a.number(),"code",code,"newPassword","bad"),400);
        send(null,"/api/auth/password-reset",body);
        call(null,"POST","/api/auth/password-reset",body,400);
        assertTrue(read(a,"/api/auth/me").isNull());
        User b = sign("login",a.number(),"NewPassword","");
        data(admin,"PATCH",target+"/status",Map.of("banned",true));
        assertTrue(read(b,"/api/auth/me").isNull());
        call(b,"POST",POSTS,Map.of("content","x"),401);
        call(null,"GET",USERS+a.id(),null,404);
        send(admin,"/api/auth/logout",Map.of());
        assertTrue(read(admin,"/api/auth/me").isNull());
    }

    @Test void social() throws Exception {
        User a = student(), b = student();
        var keyword = Map.of("keyword",b.number());
        var guest = send(null,USERS+"search",keyword);
        assertTrue(guest.get("loginForStudentId").asBoolean());
        var result = send(a,USERS+"search",keyword).at("/items/0");
        assertEquals("studentId", result.get("matchType").asText());
        assertFalse(result.has("studentId"));
        assertFalse(read(null,USERS+b.id()).has("passwordHash"));
        String follow = USERS+b.id()+"/follow";
        putData(a,follow);
        assertEquals(1,putData(a,follow).get("followerCount").asInt());
        assertTrue(read(a,USERS+b.id()+"/follow-stats").get("followedByMe").asBoolean());
        assertEquals(a.id(),read(null,USERS+b.id()+"/followers").at("/items/0/id").asText());
        assertEquals(b.id(),read(a,USERS+"me/following").at("/items/0/id").asText());
        send(b,POSTS,Map.of("content","hello 🌅"));
        assertEquals(1,read(a,"/api/feeds/following").get("items").size());
        data(a,"DELETE",follow,null);
        assertEquals(0,read(a,"/api/feeds/following").get("items").size());
    }

    @Test void visibilityAndPagination() throws Exception {
        User a = student(), b = student();
        String path = POSTS + "?authorId=" + a.id();
        call(a,"POST",POSTS,Map.of("content","rollback","imageUrls",List.of("https://example.org/a","/uploads/fake.png")),400);
        assertTrue(read(a,path).get("items").isEmpty());
        String post = POSTS + "/" + send(a,POSTS,Map.of("content","秘密","visibility","private")).get("id").asText();
        call(b,"GET",post,null,404);
        call(b,"PUT",post+"/like",null,404);
        putData(a,post+"/bookmark");
        assertEquals(1,read(a,ME+"bookmarks").get("items").size());
        assertEquals(1,read(a,ME+"activity-counts").get("bookmarks").asInt());
        call(a,"GET",USERS+a.id()+"/bookmarks",null,404);
        assertFalse(read(a,USERS+a.id()+"/activity-counts").has("bookmarks"));
        for(int n=0;n<3;n++) send(a,POSTS,Map.of("content","公开"+n));
        var page = read(null,path+"&limit=2");
        assertEquals(2,page.get("items").size());
        var next = read(null,path+"&cursor="+page.get("nextCursor").asText());
        assertEquals(1,next.get("items").size());
        call(null,"GET",POSTS+"?cursor=bad",null,400);
        call(a,"POST",POSTS,Map.of("content",123),400);
    }

    @Test void threadsAndNotices() throws Exception {
        User a = student(), b = student();
        String post = POSTS+"/"+send(a,POSTS,Map.of("content","话题")).get("id").asText();
        putData(b,post+"/like");
        assertEquals(1,putData(b,post+"/like").get("likeCount").asInt());
        assertEquals(1,read(b,ME+"likes").get("items").size());
        assertEquals(1,read(a,USERS+b.id()+"/likes").get("items").size());
        var notice = read(a,ME+"notifications?type=likes");
        assertEquals(1,notice.get("unread").asInt());
        long first = notice.get("throughId").asLong();
        var body = Map.of("content","你好","clientCommentId","abc");
        var parent = send(b,post+"/comments",body).at("/comment/id").asText();
        assertEquals(parent,send(b,post+"/comments",body).at("/comment/id").asText());
        call(b,"POST",post+"/comments",Map.of("content","conflict","clientCommentId","abc"),409);
        var reply = send(a,post+"/comments",Map.of("content","欢迎","parentId",parent)).get("comment");
        assertEquals(parent,reply.get("rootId").asText());
        assertEquals("你好",reply.at("/replyTo/content").asText());
        assertEquals(1,read(a,ME+"comments?type=reply").get("items").size());
        var result = data(a,"PUT",ME+"notifications/read-all",Map.of("throughId",first));
        assertEquals(1,result.get("unread").asInt());
        assertEquals(1,read(a,ME+"unread-counts").get("notifications").asInt());
        call(b,"PUT",ME+"notifications/"+first+"/read",Map.of(),404);
        call(a,"DELETE",post+"/comments/"+parent,null,403);
        data(b,"DELETE",post+"/comments/"+parent,null);
        call(b,"POST",post+"/comments",Map.of("content","bad","parentId",parent),409);
        var thread = read(null,post);
        assertEquals(parent,thread.at("/deletedComments/0/id").asText());
        assertFalse(thread.at("/comments/0/replyTo").has("content"));
        var notices = read(b,ME+"notifications?type=comments");
        assertTrue(notices.at("/items/0/parent/deleted").asBoolean());
        putData(b,ME+"notifications/"+notices.get("throughId").asText()+"/read");
        data(b,"DELETE",post+"/like",null);
        assertEquals(0,read(a,ME+"notifications").get("items").size());
        call(b,"DELETE",post,null,403);
        data(a,"DELETE",post,null);
        assertTrue(read(b,ME+"notifications").get("items").isEmpty());
    }

    @Test void chatAndSharing() throws Exception {
        User a = student(), b = student();
        String toB = ME+"chats/"+b.id(), toA = ME+"chats/"+a.id();
        var body = Map.of("kind","text","text","你好","clientMessageId","one");
        assertEquals("new",read(a,toB).get("state").asText());
        var message = send(a,toB+"/messages",body);
        assertEquals("waiting",message.at("/chat/state").asText());
        assertEquals(message,send(a,toB+"/messages",body));
        call(a,"POST",toB+"/messages",Map.of("kind","text","text","2","clientMessageId","two"),409);
        assertEquals(1,read(b,ME+"unread-counts").get("requests").asInt());
        assertEquals("request",read(b,ME+"conversations?box=requests").at("/items/0/state").asText());
        data(b,"PUT",toA+"/request",Map.of("action","ignore"));
        assertEquals("waiting",read(a,toB).get("state").asText());
        data(b,"PUT",toA+"/request",Map.of("action","accept"));
        assertEquals(b.id(),read(a,ME+"share-targets").at("/items/0/id").asText());
        String post = send(a,POSTS,Map.of("content","分享")).get("id").asText();
        var share = Map.of("kind","post","postId",post,"clientMessageId","two");
        var card = send(a,toB+"/messages",share);
        assertEquals("分享",card.at("/message/post/excerpt").asText());
        long last = card.at("/message/id").asLong();
        assertEquals(1,read(b,ME+"conversations").at("/items/0/unread").asInt());
        assertEquals(1,read(b,ME+"unread-counts").get("messages").asInt());
        data(b,"PUT",toA+"/read",Map.of("throughMessageId",last));
        assertEquals(0,read(b,ME+"unread-counts").get("messages").asInt());
        assertEquals(last,read(b,toA+"/messages?limit=1").get("nextCursor").asLong());
        assertEquals(1,read(b,toA+"/messages?before="+last).get("items").size());
        data(a,"DELETE",POSTS+"/"+post,null);
        assertEquals(last,read(b,toA+"/messages?after="+last+"&refreshFrom=1").at("/invalidated/0").asLong());
        assertTrue(read(b,toA+"/messages").at("/items/1/postId").isNull());
        var switched = mvc.perform(get(ME+"unread-counts").cookie(a.cookie()).header("X-Litchi-User",b.id()))
                .andReturn().getResponse();
        assertEquals(401,switched.getStatus());
    }

    @Test void concurrentFirstMessage() throws Exception {
        User a = student(), b = student();
        String path = ME+"chats/"+b.id()+"/messages";
        var ready = new CyclicBarrier(2);
        Callable<JsonNode> task = () -> {
            ready.await(10,TimeUnit.SECONDS);
            return send(a,path,Map.of("kind","text","text","重试","clientMessageId","repeat"));
        };
        var pool = Executors.newFixedThreadPool(2);
        try {
            var futures = pool.invokeAll(List.of(task,task),20,TimeUnit.SECONDS);
            assertEquals(futures.get(0).get(),futures.get(1).get());
        } finally {
            pool.shutdownNow();
        }
        assertEquals(1,read(a,path).get("items").size());
    }

    @Test void imageAccess() throws Exception {
        User a = student(), b = student();
        var out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(960,320,BufferedImage.TYPE_INT_RGB),"png",out);
        var file = new MockMultipartFile("image","a.png","image/png",out.toByteArray());
        var res = mvc.perform(multipart("/api/uploads").file(file).cookie(a.cookie())).andReturn().getResponse();
        assertEquals(201,res.getStatus());
        String url = json.readTree(res.getContentAsByteArray()).at("/data/url").asText();
        call(b,"GET",url,null,404);
        call(b,"POST",POSTS,Map.of("imageUrls",List.of(url)),400);
        send(a,POSTS,Map.of("visibility","private","imageUrls",List.of(url)));
        call(null,"GET",url+"?size=thumb",null,404);
        var thumb = call(a,"GET",url+"?size=thumb",null,200);
        assertEquals("image/webp",thumb.getContentType());
        assertTrue(thumb.getHeaders("Cache-Control").contains("private, no-store"));
        assertEquals(480,ImageIO.read(new ByteArrayInputStream(thumb.getContentAsByteArray())).getWidth());
        String post = send(a,POSTS,Map.of("imageUrls",List.of(url))).get("id").asText();
        assertArrayEquals(out.toByteArray(),call(null,"GET",url+"?download=1",null,200).getContentAsByteArray());
        call(null,"GET",url+"?size=thumb",null,200);
        data(a,"DELETE",POSTS+"/"+post,null);
        call(null,"GET",url+"?size=thumb",null,404);
        var bad = new MockMultipartFile("image","a.png","image/gif",out.toByteArray());
        assertEquals(400,mvc.perform(multipart("/api/uploads").file(bad).cookie(a.cookie())).andReturn().getResponse().getStatus());
    }

    @Test void validationAndLimits() throws Exception {
        User a = student();
        call(a,"POST",POSTS,Map.of("content","x".repeat(65536)),413);
        call(a,"POST",POSTS,Map.of("imageUrls",Collections.nCopies(10,"https://example.org/a")),400);
        call(a,"POST",POSTS,Map.of("content","x","visibility","friends"),400);
        call(a,"POST",POSTS,Collections.singletonMap("content",null),400);
        call(a,"POST",USERS+"search",Map.of("keyword",123),400);
        call(a,"POST",USERS+"search",Map.of("keyword","x","cursor","bad"),400);
        call(a,"POST","/api/uploads",Map.of(),415);
        call(a,"POST",ME+"chats/"+a.id()+"/messages",Map.of("text","x".repeat(8192)),413);
        call(a,"GET",ME+"notifications?type=oops",null,400);
        call(a,"GET",ME+"likes?limit=51",null,400);
        call(a,"GET",ME+"conversations?cursor=-2",null,400);
        call(a,"PUT",USERS+a.id()+"/follow",null,400);
        var huge = new MockMultipartFile("image","big.png","image/png",new byte[5242881]);
        assertEquals(413,mvc.perform(multipart("/api/uploads").file(huge).cookie(a.cookie())).andReturn().getResponse().getStatus());
    }

    @Test void mutualFollowDoesNotGrantPermanentConsent() throws Exception {
        User a = student(), b = student();
        String toA = ME+"chats/"+a.id(), toB = ME+"chats/"+b.id();
        String path = toB+"/messages";
        String post = send(a,POSTS,Map.of("content","hello","visibility","private")).get("id").asText();
        var card = Map.of("postId",post,"kind","post","clientMessageId","share");
        call(a,"POST",path,card,403);
        putData(a,USERS+b.id()+"/follow");
        putData(b,USERS+a.id()+"/follow");
        assertTrue(read(a,toB).get("canShare").asBoolean());
        assertEquals(b.id(),read(a,ME+"share-targets").at("/items/0/id").asText());
        call(a,"POST",path,card,404);
        send(a,path,Map.of("kind","text","text","hi","clientMessageId","one"));
        data(b,"DELETE",USERS+a.id()+"/follow",null);
        assertEquals("waiting",read(a,toB).get("state").asText());
        send(b,toA+"/messages",Map.of("kind","text","text","hi","clientMessageId","two"));
        assertEquals("direct",read(a,toB).get("state").asText());
        call(a,"POST",path,Map.of("kind","text","text","changed","clientMessageId","one"),409);
    }

    @Test void searchPriorityAndPrivateViews() throws Exception {
        User a = student(), b = student();
        data(a,"PATCH",USERS+"me",Map.of("nickname",b.number()));
        data(b,"PATCH",USERS+"me",Map.of("nickname","ABC%_"+b.number().substring(0,5)));
        var first = send(a,USERS+"search",Map.of("keyword",b.number(),"limit",1));
        assertEquals(b.id(),first.at("/items/0/id").asText());
        assertEquals(2,first.get("total").asInt());
        var second = send(a,USERS+"search",Map.of("keyword",b.number(),"cursor",first.get("nextCursor").asText()));
        assertTrue(second.at("/items/0/isMe").asBoolean());
        assertEquals(1,send(null,USERS+"search",Map.of("keyword",b.number())).get("total").asInt());
        assertTrue(send(null,USERS+"search",Map.of("keyword","abc%_")).get("total").asInt()>0);
        String post = POSTS+"/"+send(a,POSTS,Map.of("content","secret","visibility","private")).get("id").asText();
        putData(a,post+"/like");
        send(a,post+"/comments",Map.of("content","私密"));
        assertEquals(1,read(a,ME+"activity-counts").get("comments").asInt());
        assertEquals(0,read(a,USERS+a.id()+"/activity-counts").get("comments").asInt());
        assertTrue(read(a,USERS+a.id()+"/likes").get("items").isEmpty());
        assertTrue(read(null,USERS+a.id()+"/comments").get("items").isEmpty());
    }
}
