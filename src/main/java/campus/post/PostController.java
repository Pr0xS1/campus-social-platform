package campus.post;

import campus.common.Api;
import campus.post.PostDto.*;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import static campus.common.Api.ok;

@RestController
@RequestMapping("/api")
class PostController {
    private final PostService service;
    PostController(PostService service) { this.service = service; }

    @PostMapping("/posts/search")
    Api<?> search(@RequestBody Search query) { return ok(service.search(query)); }

    @GetMapping("/posts")
    Api<?> feed(@RequestParam Map<String,String> query) { return ok(service.feed(query, false)); }

    @GetMapping("/feeds/following")
    Api<?> following(@RequestParam Map<String,String> query) { return ok(service.feed(query, true)); }

    @GetMapping({"/me/{section:likes|bookmarks|comments|activity-counts}",
                 "/users/{profile}/{section:likes|bookmarks|comments|activity-counts}"})
    Api<?> activity(@PathVariable(required=false) String profile, @PathVariable String section,
                    @RequestParam Map<String,String> query) {
        return ok(service.activity(profile, section, query));
    }

    @PostMapping("/posts")
    @ResponseStatus(HttpStatus.CREATED)
    Api<?> publish(@RequestBody Draft draft) { return ok(service.publish(draft)); }

    @GetMapping("/posts/{id}")
    Api<?> detail(@PathVariable String id) { return ok(service.detail(id)); }

    @DeleteMapping("/posts/{id}")
    Api<?> remove(@PathVariable String id) { return ok(service.delete(id)); }

    @PutMapping("/posts/{id}/{kind:like|bookmark}")
    Api<?> add(@PathVariable String id, @PathVariable String kind) {
        return ok(service.react(id, kind.equals("bookmark"), true));
    }

    @DeleteMapping("/posts/{id}/{kind:like|bookmark}")
    Api<?> undo(@PathVariable String id, @PathVariable String kind) {
        return ok(service.react(id, kind.equals("bookmark"), false));
    }

    @PostMapping("/posts/{id}/comments")
    @ResponseStatus(HttpStatus.CREATED)
    Api<?> comment(@PathVariable String id, @RequestBody CommentInput data) {
        return ok(service.comment(id, data));
    }

    @DeleteMapping("/posts/{id}/comments/{cid}")
    Api<?> erase(@PathVariable String id, @PathVariable String cid) {
        return ok(service.removeComment(id, cid));
    }
}
