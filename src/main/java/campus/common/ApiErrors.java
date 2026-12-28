package campus.common;

import java.util.Map;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.ResponseEntity;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;

@RestControllerAdvice
class ApiErrors {
    record Error(String code, String message) {}

    @ExceptionHandler(Exception.class)
    ResponseEntity<?> handle(Exception e) {
        if (e instanceof Api.Failure f) return error(f.status, f.code, f.getMessage());
        if (e instanceof DuplicateKeyException) return error(409, "CONFLICT", "数据已存在");
        if (e instanceof MaxUploadSizeExceededException) return error(413, "PAYLOAD_TOO_LARGE", "单张图片不能超过 5 MB");
        if (e instanceof MultipartException) return error(400, "VALIDATION_ERROR", "上传表单格式错误");
        if (e instanceof ErrorResponse response) {
            int status = response.getStatusCode().value();
            if (status == 404) return error(status, "NOT_FOUND", "资源不存在");
            if (status == 405) return error(status, "METHOD_NOT_ALLOWED", "请求方法错误");
            if (status == 415) return error(status, "UNSUPPORTED_MEDIA_TYPE", "请求格式不支持");
            if (status < 500) return error(status, "VALIDATION_ERROR", "请求参数无效");
        }
        if (e instanceof org.springframework.http.converter.HttpMessageNotReadableException ||
                e instanceof org.springframework.beans.TypeMismatchException) {
            return error(400, "VALIDATION_ERROR", "请求格式错误");
        }
        LoggerFactory.getLogger(ApiErrors.class).error("Request failed", e);
        return error(500, "INTERNAL_ERROR", "服务暂不可用");
    }

    private ResponseEntity<?> error(int status, String code, String message) {
        return ResponseEntity.status(status).header("Cache-Control", "no-store")
                .body(Map.of("error", new Error(code, message)));
    }
}
