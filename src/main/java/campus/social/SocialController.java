package campus.social;

import campus.common.Api;
import org.springframework.web.bind.annotation.*;
import static campus.common.Api.ok;

@RestController
@RequestMapping("/api/users")
class SocialController {
    private final SocialService service;
    SocialController(SocialService service) { this.service = service; }

    @PostMapping("/search")
    Api<?> search(@RequestBody SocialDto.Search query) { return ok(service.search(query)); }

    @GetMapping("/{id}")
    Api<?> profile(@PathVariable String id) { return ok(service.profile(id)); }

    @GetMapping("/{id}/follow-stats")
    Api<?> stats(@PathVariable String id) { return ok(service.stats(id)); }

    @GetMapping("/{id}/{kind:following|followers}")
    Api<?> list(@PathVariable String id, @PathVariable String kind, @RequestParam(required=false) String cursor) {
        return ok(service.list(id, kind.equals("following"), cursor));
    }

    @PutMapping("/{id}/follow")
    Api<?> follow(@PathVariable String id) { return ok(service.follow(id, true)); }

    @DeleteMapping("/{id}/follow")
    Api<?> unfollow(@PathVariable String id) { return ok(service.follow(id, false)); }
}
