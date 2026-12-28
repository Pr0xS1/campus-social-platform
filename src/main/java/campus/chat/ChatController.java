package campus.chat;

import campus.common.Api;
import campus.chat.ChatDto.*;
import java.util.Map;
import org.springframework.web.bind.annotation.*;
import static campus.common.Api.ok;

@RestController
@RequestMapping("/api/me")
class ChatController {
    private final ChatService service;
    ChatController(ChatService service) { this.service = service; }

    @GetMapping("/unread-counts")
    Api<?> counts() { return ok(service.counts()); }

    @GetMapping("/conversations")
    Api<?> conversations(@RequestParam Map<String,String> query) { return ok(service.inbox(query)); }

    @GetMapping("/share-targets")
    Api<?> targets(@RequestParam Map<String,String> query) { return ok(service.targets(query)); }

    @GetMapping("/chats/{peer}")
    Api<?> chat(@PathVariable String peer) { return ok(service.chat(peer)); }

    @GetMapping("/chats/{peer}/messages")
    Api<?> history(@PathVariable String peer, @RequestParam Map<String,String> query) {
        return ok(service.history(peer, query));
    }

    @PostMapping("/chats/{peer}/messages")
    Api<?> send(@PathVariable String peer, @RequestBody Send data) { return ok(service.send(peer, data)); }

    @PutMapping("/chats/{peer}/request")
    Api<?> request(@PathVariable String peer, @RequestBody Action data) { return ok(service.request(peer, data)); }

    @PutMapping("/chats/{peer}/read")
    Api<?> read(@PathVariable String peer, @RequestBody Read data) { return ok(service.read(peer, data)); }
}
