package com.nightroost;

import static java.nio.charset.StandardCharsets.UTF_8;

import com.fasterxml.jackson.databind.ObjectMapper;

import jakarta.servlet.*;
import jakarta.servlet.http.*;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.net.URI;
import java.security.*;
import java.time.Instant;
import java.util.*;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

@Component
class AccessFilter extends OncePerRequestFilter {
    private final String origin, cookieName;
    private final boolean secure, restricted, proxy;
    private final byte[] password;
    private final ObjectMapper json;
    private final Map<String, Window> limits = new HashMap<>();
    private long cleanupAt;

    private record Window(long until, int count) {}

    AccessFilter(
            @Value("${roost.origin}") String origin,
            @Value("${roost.password}") String password,
            @Value("${roost.access}") String mode,
            @Value("${roost.proxy}") String proxy,
            ObjectMapper json) {
        this.json = json;
        this.origin = origin.replaceFirst("/$", "");
        var url = URI.create(this.origin);
        secure = "https".equals(url.getScheme());
        if (url.getHost() == null
                || url.getUserInfo() != null
                || !url.getRawPath().isEmpty()
                || url.getQuery() != null
                || url.getFragment() != null
                || !(secure
                        || ("http".equals(url.getScheme())
                                && Set.of("localhost", "127.0.0.1").contains(url.getHost()))))
            throw new IllegalArgumentException("Invalid PUBLIC_ORIGIN");
        if (!Set.of("private", "public").contains(mode))
            throw new IllegalArgumentException("Invalid SITE_ACCESS");
        if (password.length() < 32 || password.length() > 128)
            throw new IllegalArgumentException("Set ADMIN_PASSWORD to 32-128 random characters");
        this.password = password.getBytes(UTF_8);
        restricted = mode.equals("private");
        this.proxy = "1".equals(proxy);
        cookieName = secure ? "__Host-yq_admin" : "yq_admin_local";
    }

    private String signature(String expiry) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(password, "HmacSHA256"));
            return HexFormat.of()
                    .formatHex(mac.doFinal(("night-roost-admin:" + expiry).getBytes(UTF_8)));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }

    static String cookie(HttpServletRequest r, String key) {
        if (r.getCookies() != null)
            for (Cookie c : r.getCookies()) if (key.equals(c.getName())) return c.getValue();
        return "";
    }

    private boolean authenticated(HttpServletRequest r) {
        String token = cookie(r, cookieName);
        if (!token.matches("[0-9]{1,12}\\.[a-f0-9]{64}")) return false;
        String[] parts = token.split("\\.");
        return Long.parseLong(parts[0]) > Instant.now().getEpochSecond()
                && MessageDigest.isEqual(
                        parts[1].getBytes(UTF_8), signature(parts[0]).getBytes(UTF_8));
    }

    static boolean admin(HttpServletRequest r) {
        return Boolean.TRUE.equals(r.getAttribute("roost.admin"));
    }

    static void requireAdmin(HttpServletRequest r) {
        if (!admin(r)) throw new ApiError(401, "需要管理员权限。");
    }

    ResponseCookie session(boolean logout, String value) {
        if (!logout && !MessageDigest.isEqual(password, value.getBytes(UTF_8))) return null;
        String expiry = String.valueOf(Instant.now().getEpochSecond() + 28800);
        return ResponseCookie.from(cookieName, logout ? "" : expiry + "." + signature(expiry))
                .httpOnly(true)
                .sameSite("Strict")
                .path("/")
                .secure(secure)
                .maxAge(logout ? 0 : 28800)
                .build();
    }

    ResponseCookie viewer(String id) {
        return ResponseCookie.from("yq_viewer", id)
                .httpOnly(true)
                .sameSite("Lax")
                .path("/")
                .secure(secure)
                .maxAge(2592000)
                .build();
    }

    private synchronized boolean allowed(String key, int limit) {
        long now = System.currentTimeMillis();
        if (now >= cleanupAt) {
            limits.values().removeIf(w -> w.until <= now);
            cleanupAt = now + 60000;
        }
        Window w = limits.get(key);
        if (w == null && limits.size() >= 100000) return false;
        if (w == null || w.until <= now) w = new Window(now + 60000, 0);
        if (w.count >= limit) return false;
        limits.put(key, new Window(w.until, w.count + 1));
        return true;
    }

    private void reject(HttpServletResponse res, int status, String message) throws IOException {
        res.setStatus(status);
        res.setContentType("application/json;charset=UTF-8");
        json.writeValue(res.getOutputStream(), Map.of("error", message));
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String path = req.getRequestURI();
        boolean read = Set.of("GET", "HEAD").contains(req.getMethod());
        boolean admin = authenticated(req);
        req.setAttribute("roost.admin", admin);
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("X-Frame-Options", "DENY");
        res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
        res.setHeader("Cache-Control", "private, no-store");
        if (secure) res.setHeader("Strict-Transport-Security", "max-age=31536000");
        if (path.contains("%")
                || path.contains(";")
                || path.contains("//")
                || path.contains("/.")) {
            reject(res, 404, "找不到这个页面。");
            return;
        }
        if (!read
                && (!origin.equals(req.getHeader("Origin"))
                        || "cross-site".equals(req.getHeader("Sec-Fetch-Site")))) {
            reject(res, 403, "请在本站操作。");
            return;
        }
        if (restricted
                && !admin
                && !Set.of("/healthz", "/admin", "/style.css", "/app.js", "/discovery.js")
                        .contains(path)) {
            if (read && (path.equals("/") || path.equals("/watch"))) {
                res.setStatus(303);
                res.setHeader("Location", "/admin");
            } else reject(res, 401, "请先登录夜栖。");
            return;
        }
        String client = req.getRemoteAddr(), forwarded = req.getHeader("X-Forwarded-For");
        if (proxy && forwarded != null && forwarded.matches("[a-fA-F0-9:.]{2,45}"))
            client = forwarded;
        String group = path.startsWith("/api/covers/") ? "covers" : path;
        int limit =
                switch (group) {
                    case "/admin" -> !read && !admin ? 8 : 0;
                    case "/api/rankings" -> 60;
                    case "/api/import-preview", "/api/recommendations" -> 30;
                    case "covers" -> 120;
                    default -> 0;
                };
        if (limit > 0
                && (!allowed(client + group, limit) || (limit == 8 && !allowed("all/admin", 80)))) {
            res.setHeader("Retry-After", "60");
            reject(res, 429, "请求过于频繁，请稍后再试。");
            return;
        }
        if (!restricted && read && (group.equals("covers") || path.equals("/catalog.js")))
            res.setHeader(
                    "Cache-Control",
                    group.equals("covers") ? "public, max-age=86400" : "public, max-age=300");
        chain.doFilter(req, res);
    }
}
