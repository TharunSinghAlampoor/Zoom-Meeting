package com.zoomclone.security;

import io.github.bucket4j.Bandwidth;
import io.github.bucket4j.Bucket;
import io.github.bucket4j.ConsumptionProbe;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.lang.NonNull;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * Bucket4j-backed per-client rate limiter applied inside the Spring Security filter chain
 * (10 req/min per IP on /api/auth/*; 20 req/min per user ID or IP on /api/meetings/*&#47;join).
 */
@Component
public class RateLimitFilter extends OncePerRequestFilter {

    private static final Pattern JOIN_PATH_PATTERN = Pattern.compile("^/api/meetings/[^/]+/join$");
    private static final int MAX_BUCKET_ENTRIES = 10_000;

    private final boolean enabled;
    private final int authRequestsPerMinute;
    private final int joinRequestsPerMinute;
    private final ConcurrentHashMap<String, Bucket> buckets = new ConcurrentHashMap<>();

    public RateLimitFilter(
            @Value("${app.rate-limit.enabled:true}") boolean enabled,
            @Value("${app.rate-limit.auth-requests-per-minute:10}") int authRequestsPerMinute,
            @Value("${app.rate-limit.join-requests-per-minute:20}") int joinRequestsPerMinute) {
        this.enabled = enabled;
        this.authRequestsPerMinute = Math.max(1, authRequestsPerMinute);
        this.joinRequestsPerMinute = Math.max(1, joinRequestsPerMinute);
    }

    public void clearBuckets() {
        buckets.clear();
    }

    @Override
    protected void doFilterInternal(
            @NonNull HttpServletRequest request,
            @NonNull HttpServletResponse response,
            @NonNull FilterChain filterChain) throws ServletException, IOException {

        if (!enabled) {
            filterChain.doFilter(request, response);
            return;
        }

        String path = request.getRequestURI();
        RuleSpec rule = matchRule(path, request.getMethod());
        if (rule == null) {
            filterChain.doFilter(request, response);
            return;
        }

        String principalKey = resolveKey(request, rule.scope(), rule.preferUserIdIfAuthenticated());
        if (!buckets.containsKey(principalKey) && buckets.size() >= MAX_BUCKET_ENTRIES) {
            buckets.clear();
        }
        Bucket bucket = buckets.computeIfAbsent(
                principalKey,
                k -> createBucket(rule.capacityPerMinute()));

        ConsumptionProbe probe = bucket.tryConsumeAndReturnRemaining(1);
        if (probe.isConsumed()) {
            response.setHeader("X-Rate-Limit-Remaining", String.valueOf(probe.getRemainingTokens()));
            filterChain.doFilter(request, response);
            return;
        }

        long retryAfterSeconds = Math.max(1L, (probe.getNanosToWaitForRefill() + 999_999_999L) / 1_000_000_000L);
        response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
        response.setHeader(HttpHeaders.RETRY_AFTER, String.valueOf(retryAfterSeconds));
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.getWriter().write("""
                {"status":429,"error":"Too Many Requests","message":"Rate limit exceeded. Retry after %d seconds.","retryAfter":%d}
                """.formatted(retryAfterSeconds, retryAfterSeconds).trim());
    }

    private RuleSpec matchRule(String path, String method) {
        if (path == null) {
            return null;
        }
        if ("/api/auth/oauth/providers".equals(path)) {
            return null;
        }
        if (path.startsWith("/api/auth/")) {
            return new RuleSpec("auth", authRequestsPerMinute, false);
        }
        if (JOIN_PATH_PATTERN.matcher(path).matches()) {
            return new RuleSpec("join", joinRequestsPerMinute, true);
        }
        if ("/api/scheduler/bookings".equals(path) && "POST".equalsIgnoreCase(method)) {
            return new RuleSpec("booking", 15, false);
        }
        return null;
    }

    private String resolveKey(HttpServletRequest request, String scope, boolean preferUserIdIfAuthenticated) {
        if (preferUserIdIfAuthenticated) {
            Authentication auth = SecurityContextHolder.getContext().getAuthentication();
            if (auth != null && auth.isAuthenticated() && auth.getPrincipal() instanceof Long userId) {
                return scope + ":user:" + userId;
            }
        }
        return scope + ":ip:" + resolveClientIp(request);
    }

    private static String resolveClientIp(HttpServletRequest request) {
        // Rely on request.getRemoteAddr() resolved via Spring server.forward-headers-strategy=framework
        // so raw spoofable X-Forwarded-For client headers cannot bypass IP rate limits.
        String remote = request.getRemoteAddr();
        return remote != null && !remote.isBlank() ? remote : "unknown";
    }

    private static Bucket createBucket(int capacityPerMinute) {
        Bandwidth limit = Bandwidth.builder()
                .capacity(capacityPerMinute)
                .refillIntervally(capacityPerMinute, Duration.ofMinutes(1))
                .build();
        return Bucket.builder().addLimit(limit).build();
    }

    private record RuleSpec(String scope, int capacityPerMinute, boolean preferUserIdIfAuthenticated) {
    }
}
