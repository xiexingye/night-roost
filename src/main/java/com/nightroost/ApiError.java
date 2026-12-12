package com.nightroost;

import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.Map;

class ApiError extends RuntimeException {
    final int status;

    ApiError(int status, String message) {
        super(message);
        this.status = status;
    }

    static ApiError invalid() {
        return new ApiError(400, "请检查输入内容。");
    }

    static ApiError missing() {
        return new ApiError(404, "找不到这条作品。");
    }
}

@RestControllerAdvice
class ApiErrors {
    @ExceptionHandler(ApiError.class)
    ResponseEntity<?> api(ApiError e) {
        return ResponseEntity.status(e.status).body(Map.of("error", e.getMessage()));
    }

    @ExceptionHandler(DataAccessException.class)
    ResponseEntity<?> database(DataAccessException e) {
        LoggerFactory.getLogger(getClass())
                .error("Database error: {}", e.getClass().getSimpleName());
        return ResponseEntity.status(503).body(Map.of("error", "资源库暂时不可用，请稍后重试。"));
    }
}
