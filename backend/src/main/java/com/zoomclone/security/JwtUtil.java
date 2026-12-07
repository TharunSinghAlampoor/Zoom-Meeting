package com.zoomclone.security;

import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.entity.User;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.util.Date;

@Component
public class JwtUtil {

    public static final String TOKEN_TYPE_ACCESS = "access";
    public static final String TOKEN_TYPE_JOIN = "join";

    private static final int MIN_SECRET_BYTES = 32;
    private static final long JOIN_TOKEN_EXPIRATION_MS = 2L * 60L * 60L * 1000L;

    private final SecretKey signingKey;
    private final long expirationMs;

    public JwtUtil(
            @Value("${app.jwt.secret}") String secret,
            @Value("${app.jwt.expiration-ms:86400000}") long expirationMs) {
        if (secret == null || secret.getBytes(StandardCharsets.UTF_8).length < MIN_SECRET_BYTES) {
            throw new IllegalArgumentException("JWT secret must be at least 32 bytes long");
        }
        this.signingKey = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.expirationMs = expirationMs;
    }

    public String generateToken(User user) {
        Date now = new Date();
        Date expiry = new Date(now.getTime() + expirationMs);

        return Jwts.builder()
                .subject(String.valueOf(user.getId()))
                .claim("email", user.getEmail())
                .claim("name", user.getName())
                .claim("typ", TOKEN_TYPE_ACCESS)
                .issuedAt(now)
                .expiration(expiry)
                .signWith(signingKey, Jwts.SIG.HS256)
                .compact();
    }

    public String generateJoinToken(Long participantId, String meetingCode, MeetingParticipant.Role role) {
        Date now = new Date();
        Date expiry = new Date(now.getTime() + JOIN_TOKEN_EXPIRATION_MS);

        return Jwts.builder()
                .subject(String.valueOf(participantId))
                .claim("meetingCode", meetingCode)
                .claim("role", role.name())
                .claim("typ", TOKEN_TYPE_JOIN)
                .issuedAt(now)
                .expiration(expiry)
                .signWith(signingKey, Jwts.SIG.HS256)
                .compact();
    }

    public Claims parseClaims(String token) {
        return Jwts.parser()
                .verifyWith(signingKey)
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }

    public Claims parseAccessClaims(String token) {
        Claims claims = parseClaims(token);
        if (!TOKEN_TYPE_ACCESS.equals(claims.get("typ", String.class))) {
            throw new JwtException("Token is not an access token");
        }
        return claims;
    }

    public Claims parseJoinClaims(String token) {
        Claims claims = parseClaims(token);
        if (!TOKEN_TYPE_JOIN.equals(claims.get("typ", String.class))) {
            throw new JwtException("Token is not a join token");
        }
        return claims;
    }

    public Long extractUserId(String token) {
        Claims claims = parseAccessClaims(token);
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
            String role) {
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
        return new ParsedWebSocketToken(typ, subjectId, meetingCode, role);
    }

    public long getExpirationSeconds() {
        return expirationMs / 1000L;
    }

    public long getJoinExpirationSeconds() {
        return JOIN_TOKEN_EXPIRATION_MS / 1000L;
    }
}
