package campus.upload;

import campus.common.Api;
import java.io.IOException;
import java.util.List;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
class UploadController {
    private final UploadService service;
    UploadController(UploadService service) { this.service = service; }

    @PostMapping(value="/api/uploads", consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    Api<?> upload(@RequestParam(required=false) List<MultipartFile> image) throws IOException {
        return Api.ok(service.upload(image));
    }

    @GetMapping("/uploads/{name}")
    ResponseEntity<byte[]> read(@PathVariable String name, @RequestParam(required=false) String size,
                                @RequestParam(defaultValue="0") String download) throws IOException {
        boolean attachment = "1".equals(download);
        var image = service.read(name, size, attachment);
        var response = ResponseEntity.ok().headers(h -> h.setCacheControl(image.cache()))
                .contentType(MediaType.parseMediaType(image.mime()));
        if (attachment) response.header("Content-Disposition", "attachment; filename=\"" + name + "\"");
        return response.body(image.data());
    }
}
