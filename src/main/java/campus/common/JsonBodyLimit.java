package campus.common;

import java.io.*;
import java.lang.reflect.Type;
import org.springframework.core.MethodParameter;
import org.springframework.http.*;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.RequestBodyAdviceAdapter;

@RestControllerAdvice
class JsonBodyLimit extends RequestBodyAdviceAdapter {
    @Override
    public boolean supports(MethodParameter param, Type target, Class<? extends HttpMessageConverter<?>> converter) {
        return true;
    }

    @Override
    public HttpInputMessage beforeBodyRead(HttpInputMessage input, MethodParameter param, Type target,
                                           Class<? extends HttpMessageConverter<?>> converter) throws IOException {
        int max = switch (param.getContainingClass().getPackageName()) {
            case "campus.chat", "campus.notice" -> 8192;
            case "campus.post" -> 65536;
            default -> 480000;
        };
        // Bound chunked requests too. Multipart files have independent servlet limits.
        Api.check(input.getHeaders().getContentLength() <= max, 413, "PAYLOAD_TOO_LARGE", "请求内容过大");
        byte[] bytes = input.getBody().readNBytes(max + 1);
        Api.check(bytes.length <= max, 413, "PAYLOAD_TOO_LARGE", "请求内容过大");
        return new HttpInputMessage() {
            public HttpHeaders getHeaders() { return input.getHeaders(); }
            public InputStream getBody() { return new ByteArrayInputStream(bytes); }
        };
    }
}
