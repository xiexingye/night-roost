package com.nightroost;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.sql.SQLException;
import java.util.Map;

@RestController
@RequestMapping("/api/library")
class LibraryController {
    private final Library library;
    private final Inputs inputs;

    LibraryController(Library library, Inputs inputs) {
        this.library = library;
        this.inputs = inputs;
    }

    @GetMapping
    Map<String, ?> list(HttpServletRequest request) {
        boolean admin = AccessFilter.admin(request);
        return Map.of(
                "viewer", Map.of("admin", admin, "signedIn", admin), "items", library.list(admin));
    }

    @GetMapping("/{id}")
    Map<String, ?> detail(@PathVariable String id, HttpServletRequest request) {
        return Map.of("item", library.get(id, AccessFilter.admin(request)));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Map<String, ?> create(HttpServletRequest request) {
        AccessFilter.requireAdmin(request);
        var data = inputs.body(request);
        try {
            return Map.of("item", library.add(Inputs.source(data), inputs.metadata(data, false)));
        } catch (DataAccessException e) {
            if (e.getMostSpecificCause() instanceof SQLException sql
                    && (sql.getErrorCode() == 1062
                            || String.valueOf(sql.getMessage())
                                    .contains("SQLITE_CONSTRAINT_UNIQUE")))
                throw new ApiError(409, "这条视频分集已经收录。");
            throw e;
        }
    }

    @PatchMapping("/{id}")
    Map<String, ?> update(@PathVariable String id, HttpServletRequest request) {
        AccessFilter.requireAdmin(request);
        return Map.of("item", library.edit(id, inputs.metadata(inputs.body(request), true)));
    }

    @DeleteMapping("/{id}")
    Map<String, ?> delete(@PathVariable String id, HttpServletRequest request) {
        AccessFilter.requireAdmin(request);
        library.remove(id);
        return Map.of("removed", true);
    }
}
