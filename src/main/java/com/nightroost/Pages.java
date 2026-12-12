package com.nightroost;

import static java.nio.charset.StandardCharsets.UTF_8;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.core.io.ClassPathResource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.net.URLDecoder;
import java.util.*;

@RestController
class Pages {
    private final String directory, watch, script;
    private final AccessFilter auth;

    Pages(AccessFilter auth, Catalog catalog) throws IOException {
        this.auth = auth;
        String shell = html("library");
        directory =
                shell.replace("PAGE_MODE", "directory")
                        .replace("<!-- PAGE_CONTENT -->", html("directory"));
        watch =
                shell.replace("PAGE_MODE", "watch")
                        .replace("<!-- PAGE_CONTENT -->", html("watch/detail"));
        script = catalog.script();
    }

    private static String html(String name) throws IOException {
        return new ClassPathResource("pages/" + name + ".html").getContentAsString(UTF_8);
    }

    @GetMapping("/healthz")
    String health() {
        return "ok";
    }

    @GetMapping(value = "/catalog.js", produces = "text/javascript;charset=UTF-8")
    String catalog() {
        return script;
    }

    @GetMapping(value = "/watch", produces = "text/html;charset=UTF-8")
    String watch() {
        return watch;
    }

    @GetMapping(value = "/", produces = "text/html;charset=UTF-8")
    ResponseEntity<String> index(HttpServletRequest r) {
        if (List.of("sound", "entry", "bvid", "youtube").stream()
                .anyMatch(k -> r.getParameter(k) != null))
            return ResponseEntity.status(308)
                    .header("Location", "/watch?" + r.getQueryString())
                    .build();
        return ResponseEntity.ok(directory);
    }

    @GetMapping(value = "/admin", produces = "text/html;charset=UTF-8")
    String form(HttpServletRequest r) {
        return page(AccessFilter.admin(r), "");
    }

    @PostMapping(value = "/admin", produces = "text/html;charset=UTF-8")
    ResponseEntity<String> login(HttpServletRequest r) throws IOException {
        if (r.getContentType() == null
                || !r.getContentType().split(";")[0].equals("application/x-www-form-urlencoded"))
            return ResponseEntity.badRequest().body(page(false, "请输入管理员密码。"));
        byte[] bytes = r.getInputStream().readNBytes(2049);
        if (bytes.length > 2048) return ResponseEntity.status(413).body(page(false, "请求过长。"));
        var fields = new HashMap<String, String>();
        try {
            for (String field : new String(bytes, UTF_8).split("&")) {
                String[] kv = field.split("=", 2);
                if (kv.length == 2) fields.put(kv[0], URLDecoder.decode(kv[1], UTF_8));
            }
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(page(false, "表单格式无效。"));
        }
        boolean logout = "logout".equals(fields.get("action"));
        var cookie = auth.session(logout, fields.getOrDefault("password", ""));
        if (cookie == null) return ResponseEntity.status(401).body(page(false, "密码不正确。"));
        return ResponseEntity.status(303)
                .header("Set-Cookie", cookie.toString())
                .header("Location", logout ? "/admin" : "/#browse")
                .build();
    }

    private String page(boolean admin, String error) {
        return """
<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>管理 · 夜栖</title><link rel="stylesheet" href="/style.css"></head>
<body><main class="wrap"><section class="browse"><h1>%s</h1>%s
<form action="/admin" method="post" class="entry-form">%s
<div class="full-field form-actions"><button type="submit" class="button owner-action">%s</button>
<a href="%s">%s</a></div></form></section></main></body></html>
"""
                .formatted(
                        admin ? "夜栖管理" : "登录夜栖",
                        error.isEmpty() ? "" : "<p role='alert'>" + error + "</p>",
                        admin
                                ? "<input type='hidden' name='action' value='logout'>"
                                : "<label class='full-field'>管理员密码<input name='password'"
                                      + " type='password' autocomplete='current-password' required"
                                      + " maxlength='128'></label>",
                        admin ? "退出登录" : "登录",
                        admin ? "/#browse" : "/",
                        admin ? "管理收录" : "返回网站");
    }
}
