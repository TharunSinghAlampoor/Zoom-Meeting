package com.zoomclone.security;

import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.entity.User;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtBuilder;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Date;
import java.util.Map;
import java.util.UUID;

/**
 * Generates and verifies HS256 JWTs for API access (24h), refresh (7d), and meeting join (2h).
 */
@Component
public class JwtUtil {

    public static final String TOKEN_TYPE_ACCESS = "access";
    public static final String TOKEN_TYPE_REFRESH = "refresh";
    public static final String TOKEN_TYPE_JOIN = "join";
    public static final String TOKEN_TYPE_MEDIA = "media";

    public static final long DEFAULT_ACCESS_EXPIRATION_MS = 24L * 60L * 60L * 1000L;
    public static final long DEFAULT_REFRESH_EXPIRATION_MS = 7L * 24L * 60L * 60L * 1000L;

    private static final int MIN_SECRET_BYTES = 32;
    private static final long JOIN_TOKEN_EXPIRATION_MS = 2L * 60L * 60L * 1000L;
    private static final long WAITING_TOKEN_EXPIRATION_MS = 15L * 60L * 1000L;

    private final SecretKey signingKey;
    private final long expirationMs;
    private final long refreshExpirationMs;

    public JwtUtil(String secret, long expirationMs) {
        this(secret, expirationMs, DEFAULT_REFRESH_EXPIRATION_MS);
    }

    @Autowired
    public JwtUtil(
            @Value("${app.jwt.secret}") String secret,
            @Value("${app.jwt.expiration-ms:86400000}") long expirationMs,
            @Value("${app.jwt.refresh-expiration-ms:604800000}") long refreshExpirationMs) {
        if (secret == null || secret.getBytes(StandardCharsets.UTF_8).length < MIN_SECRET_BYTES) {
            throw new IllegalArgumentException("JWT secret must be at least 32 bytes long");
        }
        if (expirationMs <= 0 || refreshExpirationMs <= 0) {
            throw new IllegalArgumentException("JWT expirations must be positive");
        }
        this.signingKey = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.expirationMs = expirationMs;
        this.refreshExpirationMs = refreshExpirationMs;
    }

    /**
     * Generates a 24-hour (by default) HTTP/WebSocket access token for an authenticated user.
     */
    public String generateToken(User user) {
        return buildJwt(
                String.valueOf(user.getId()),
                TOKEN_TYPE_ACCESS,
                expirationMs,
                null,
                Map.of(
                        "email", user.getEmail(),
                        "name", user.getName()));
    }

    /**
     * Generates a unique refresh token (with jti) for renewing expired access tokens.
     */
    public String generateRefreshToken(User user) {
        return buildJwt(
                String.valueOf(user.getId()),
                TOKEN_TYPE_REFRESH,
                refreshExpirationMs,
                UUID.randomUUID().toString(),
                Map.of());
    }

    /**
     * Generates a scoped 2-hour WebSocket join token for a meeting participant.
     */
    public String generateJoinToken(Long participantId, String meetingCode, MeetingParticipant.Role role) {
        return buildJwt(
                String.valueOf(participantId),
                TOKEN_TYPE_JOIN,
                JOIN_TOKEN_EXPIRATION_MS,
                null,
                Map.of(
                        "meetingCode", meetingCode,
                        "role", role.name(),
                        "waiting", false));
    }

    /**
     * Generates a short-lived (15 min) WebSocket token for a WAITING participant (subscribe-only).
     */
    public String generateWaitingToken(Long participantId, String meetingCode, MeetingParticipant.Role role) {
        return buildJwt(
                String.valueOf(participantId),
                TOKEN_TYPE_JOIN,
                WAITING_TOKEN_EXPIRATION_MS,
                null,
                Map.of(
                        "meetingCode", meetingCode,
                        "role", role.name(),
                        "waiting", true));
    }

    public Claims parseClaims(String token) {
        return Jwts.parser()
                .verifyWith(signingKey)
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }

    public Claims parseAccessClaims(String token) {
        return parseTypedClaims(token, TOKEN_TYPE_ACCESS, "Token is not an access token");
    }

    public Claims parseRefreshClaims(String token) {
        return parseTypedClaims(token, TOKEN_TYPE_REFRESH, "Token is not a refresh token");
    }

    public Claims parseJoinClaims(String token) {
        return parseTypedClaims(token, TOKEN_TYPE_JOIN, "Token is not a join token");
    }

    public Long extractUserId(String token) {
        Claims claims = parseAccessClaims(token);
        return Long.valueOf(claims.getSubject());
    }

    /**
     * Generates a short-lived token scoped strictly to streaming/downloading one recording.
     */
    public String generateMediaToken(Long userId, Long recordingId, Duration ttl) {
        long ttlMs = ttl != null && !ttl.isNegative() && !ttl.isZero()
                ? ttl.toMillis()
                : 3600_000L;
        return buildJwt(
                String.valueOf(userId),
                TOKEN_TYPE_MEDIA,
                ttlMs,
                null,
                Map.of("recordingId", recordingId));
    }

    public Long extractMediaTokenUserId(String token, Long expectedRecordingId) {
        Claims claims = parseTypedClaims(token, TOKEN_TYPE_MEDIA, "Token is not a recording media token");
        Number claimedRecId = claims.get("recordingId", Number.class);
        if (expectedRecordingId == null || claimedRecId == null
                || claimedRecId.longValue() != expectedRecordingId.longValue()) {
            throw new JwtException("Recording token does not match requested recording");
        }
        return Long.valueOf(claims.getSubject());
    }

    public Long extractRefreshUserId(String token) {
        Claims claims = parseRefreshClaims(token);
        return Long.valueOf(claims.getSubject());
    }

    public boolean isTokenValid(String token) {
        try {
            Claims claims = parseAccessClaims(token);
            return claims.getSubject() != null && claims.getExpiration().after(new Date());
        } catch (JwtException | IllegalArgumentException ex) {
            return false;
        }
    }

    public record ParsedWebSocketToken(
            String tokenType,
            Long subjectId,
            String meetingCode,
            String role,
            boolean waiting) {
        public ParsedWebSocketToken(String tokenType, Long subjectId, String meetingCode, String role) {
            this(tokenType, subjectId, meetingCode, role, false);
        }
    }

    public ParsedWebSocketToken parseWebSocketToken(String token) {
        Claims claims = parseClaims(token);
        String typ = claims.get("typ", String.class);
        if (!TOKEN_TYPE_ACCESS.equals(typ) && !TOKEN_TYPE_JOIN.equals(typ)) {
            throw new JwtException("Invalid token type for WebSocket");
        }
        Long subjectId = Long.valueOf(claims.getSubject());
        String meetingCode = claims.get("meetingCode", String.class);
        String role = claims.get("role", String.class);
        boolean waiting = Boolean.TRUE.equals(claims.get("waiting", Boolean.class));
        return new ParsedWebSocketToken(typ, subjectId, meetingCode, role, waiting);
    }

    public long getWaitingExpirationSeconds() {
        return WAITING_TOKEN_EXPIRATION_MS / 1000L;
    }

    public long getExpirationSeconds() {
        return expirationMs / 1000L;
    }

    public long getRefreshExpirationMs() {
        return refreshExpirationMs;
    }

    public long getRefreshExpirationSeconds() {
        return refreshExpirationMs / 1000L;
    }

    public long getJoinExpirationSeconds() {
        return JOIN_TOKEN_EXPIRATION_MS / 1000L;
    }

    public static boolean isBreakoutRoomCode(String roomOrMeetingCode) {
        if (roomOrMeetingCode == null) {
            return false;
        }
        int idx = roomOrMeetingCode.lastIndexOf("-breakout-");
        if (idx <= 0) {
            return false;
        }
        String suffix = roomOrMeetingCode.substring(idx + "-breakout-".length());
        return !suffix.isEmpty() && suffix.chars().allMatch(Character::isDigit);
    }

    public static String extractBaseMeetingCode(String roomOrMeetingCode) {
        if (!isBreakoutRoomCode(roomOrMeetingCode)) {
            return roomOrMeetingCode;
        }
        return roomOrMeetingCode.substring(0, roomOrMeetingCode.lastIndexOf("-breakout-"));
    }

    private String buildJwt(
            String subject,
            String tokenType,
            long ttlMs,
            String tokenId,
            Map<String, Object> extraClaims) {
        Date now = new Date();
        Date expiry = new Date(now.getTime() + ttlMs);

        JwtBuilder builder = Jwts.builder()
                .subject(subject)
                .claim("typ", tokenType)
                .issuedAt(now)
                .expiration(expiry);

        if (tokenId != null) {
            builder.id(tokenId);
        }
        for (Map.Entry<String, Object> entry : extraClaims.entrySet()) {
            builder.claim(entry.getKey(), entry.getValue());
        }

        return builder.signWith(signingKey, Jwts.SIG.HS256).compact();
    }

    private Claims parseTypedClaims(String token, String expectedType, String errorMessage) {
        Claims claims = parseClaims(token);
        if (!expectedType.equals(claims.get("typ", String.class))) {
            throw new JwtException(errorMessage);
        }
        return claims;
    }
}
