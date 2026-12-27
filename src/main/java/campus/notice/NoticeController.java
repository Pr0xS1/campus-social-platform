package campus.notice;

import campus.common.Api;
import java.util.Map;
import org.springframework.web.bind.annotation.*;
import static campus.common.Api.*;

@RestController
@RequestMapping("/api/me/notifications")
class NoticeController {
    private final NoticeService service;
    NoticeController(NoticeService service) { this.service = service; }

    @GetMapping
    Api<?> list(@RequestParam Map<String,String> query) { return ok(service.list(query)); }

    @PutMapping("/read-all")
    Api<?> all(@RequestBody NoticeDto.Snapshot data) { return ok(service.read(data.throughId(), true)); }

    @PutMapping("/{id}/read")
    Api<?> read(@PathVariable String id) { return ok(service.read(positive(id), false)); }
}
