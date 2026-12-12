package com.zoomclone.controller;

import com.zoomclone.dto.AdminDtos;
import com.zoomclone.dto.AuthResponse;
import com.zoomclone.dto.CreateMeetingRequest;
import com.zoomclone.dto.JoinMeetingRequest;
import com.zoomclone.dto.LoginRequest;
import com.zoomclone.dto.MeetingResponse;
import com.zoomclone.dto.RegisterRequest;
import com.zoomclone.dto.UserResponse;
import com.zoomclone.security.RateLimitFilter;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("dev")
class RateLimitAndAdminIntegrationTest {

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private RateLimitFilter rateLimitFilter;

    private final List<Long> createdUserIds = new ArrayList<>();
    private final List<String> createdMeetingCodes = new ArrayList<>();

    @BeforeEach
    void resetRateLimiter() {
        rateLimitFilter.clearBuckets();
    }

    @AfterEach
    void cleanup() {
        rateLimitFilter.clearBuckets();
        for (String code : createdMeetingCodes) {
            List<Long> ids = jdbcTemplate.queryForList("SELECT id FROM meetings WHERE meeting_code = ?", Long.class, code);
            for (Long id : ids) {
                jdbcTemplate.update("DELETE FROM recordings WHERE meeting_id = ?", id);
                jdbcTemplate.update("DELETE FROM meeting_invites WHERE meeting_id = ?", id);
                jdbcTemplate.update("DELETE FROM meeting_participants WHERE meeting_id = ?", id);
                jdbcTemplate.update("DELETE FROM meetings WHERE id = ?", id);
            }
        }
        createdMeetingCodes.clear();
        for (Long userId : createdUserIds) {
            jdbcTemplate.update("DELETE FROM refresh_tokens WHERE user_id = ?", userId);
            jdbcTemplate.update("DELETE FROM users WHERE id = ?", userId);
        }
        createdUserIds.clear();
    }

    @Test
    void authLoginRateLimit_11thRapidCallReturns429WithRetryAfter_andJoinRateLimit21stReturns429() {
        String email = "rl-user-" + UUID.randomUUID() + "@example.com";
        ResponseEntity<UserResponse> reg = restTemplate.postForEntity(
                "/api/auth/register",
                new RegisterRequest("RL User", email, "Password123!"),
                UserResponse.class);
        assertEquals(HttpStatus.CREATED, reg.getStatusCode());
        createdUserIds.add(reg.getBody().getId());

        ResponseEntity<AuthResponse> login = restTemplate.postForEntity(
                "/api/auth/login",
                new LoginRequest(email, "Password123!"),
                AuthResponse.class);
        assertEquals(HttpStatus.OK, login.getStatusCode());
        String token = login.getBody().getAccessToken();

        ResponseEntity<MeetingResponse> created = restTemplate.exchange(
                "/api/meetings",
                HttpMethod.POST,
                new HttpEntity<>(new CreateMeetingRequest("RL Call", null, false, null, 30), bearerHeaders(token)),
                MeetingResponse.class);
        assertEquals(HttpStatus.CREATED, created.getStatusCode());
        String code = created.getBody().getMeetingCode();
        createdMeetingCodes.add(code);

        // Authenticated /join rate limit = 20 per user ID
        for (int i = 0; i < 20; i++) {
            ResponseEntity<String> joinResp = restTemplate.exchange(
                    "/api/meetings/" + code + "/join",
                    HttpMethod.POST,
                    new HttpEntity<>(new JoinMeetingRequest(null, null), bearerHeaders(token)),
                    String.class);
            assertEquals(HttpStatus.OK, joinResp.getStatusCode(), "Expected join call #" + (i + 1) + " to pass");
        }
        ResponseEntity<String> join21 = restTemplate.exchange(
                "/api/meetings/" + code + "/join",
                HttpMethod.POST,
                new HttpEntity<>(new JoinMeetingRequest(null, null), bearerHeaders(token)),
                String.class);
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, join21.getStatusCode());
        assertNotNull(join21.getHeaders().getFirst(HttpHeaders.RETRY_AFTER));

        // Reset buckets and verify 10 req/min per IP on /api/auth/* -> 11th is 429 with Retry-After
        rateLimitFilter.clearBuckets();
        for (int i = 0; i < 10; i++) {
            ResponseEntity<String> resp = restTemplate.postForEntity(
                    "/api/auth/login",
                    new LoginRequest(email, "WrongPassword!"),
                    String.class);
            assertEquals(HttpStatus.UNAUTHORIZED, resp.getStatusCode(), "Expected call #" + (i + 1) + " to pass limiter");
        }
        ResponseEntity<String> resp11 = restTemplate.postForEntity(
                "/api/auth/login",
                new LoginRequest(email, "WrongPassword!"),
                String.class);
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, resp11.getStatusCode());
        String retryAfter = resp11.getHeaders().getFirst(HttpHeaders.RETRY_AFTER);
        assertNotNull(retryAfter);
        assertTrue(Long.parseLong(retryAfter) >= 1L);
    }

    @Test
    void adminEndpointsBanEnforcementAndSwaggerDocs_workEndToEnd() {
        String adminEmail = "admin-" + UUID.randomUUID() + "@example.com";
        String memberEmail = "member-" + UUID.randomUUID() + "@example.com";

        ResponseEntity<UserResponse> adminReg = restTemplate.postForEntity(
                "/api/auth/register",
                new RegisterRequest("Admin User", adminEmail, "Password123!"),
                UserResponse.class);
        ResponseEntity<UserResponse> memberReg = restTemplate.postForEntity(
                "/api/auth/register",
                new RegisterRequest("Regular Member", memberEmail, "Password123!"),
                UserResponse.class);
        Long adminId = adminReg.getBody().getId();
        Long memberId = memberReg.getBody().getId();
        createdUserIds.addAll(List.of(adminId, memberId));

        String memberToken = loginAndGetToken(memberEmail, "Password123!");

        // Non-admin rejected with 403 on admin endpoints
        assertEquals(HttpStatus.FORBIDDEN, restTemplate.exchange(
                "/api/admin/stats",
                HttpMethod.GET,
                new HttpEntity<>(bearerHeaders(memberToken)),
                String.class).getStatusCode());

        // Set is_admin=true in DB -> /api/auth/me exposes isAdmin=true and unlocks /api/admin/*
        jdbcTemplate.update("UPDATE users SET is_admin = TRUE WHERE id = ?", adminId);
        String adminToken = loginAndGetToken(adminEmail, "Password123!");

        ResponseEntity<UserResponse> meResp = restTemplate.exchange(
                "/api/auth/me",
                HttpMethod.GET,
                new HttpEntity<>(bearerHeaders(adminToken)),
                UserResponse.class);
        assertEquals(HttpStatus.OK, meResp.getStatusCode());
        assertTrue(meResp.getBody().isAdmin());

        // Member creates a meeting so meeting count & admin meeting delete work
        ResponseEntity<MeetingResponse> memberMeeting = restTemplate.exchange(
                "/api/meetings",
                HttpMethod.POST,
                new HttpEntity<>(new CreateMeetingRequest("Admin Delete Target", null, false, null, 30), bearerHeaders(memberToken)),
                MeetingResponse.class);
        assertEquals(HttpStatus.CREATED, memberMeeting.getStatusCode());
        Long meetingId = memberMeeting.getBody().getId();
        String meetingCode = memberMeeting.getBody().getMeetingCode();
        createdMeetingCodes.add(meetingCode);

        // Stats + Users + Meetings endpoints
        ResponseEntity<AdminDtos.AdminStatsDto> statsResp = restTemplate.exchange(
                "/api/admin/stats",
                HttpMethod.GET,
                new HttpEntity<>(bearerHeaders(adminToken)),
                AdminDtos.AdminStatsDto.class);
        assertEquals(HttpStatus.OK, statsResp.getStatusCode());
        assertTrue(statsResp.getBody().getTotalUsers() >= 2);
        assertTrue(statsResp.getBody().getTotalMeetings() >= 1);

        ResponseEntity<String> usersJson = restTemplate.exchange(
                "/api/admin/users?page=0&size=10&search=" + memberEmail,
                HttpMethod.GET,
                new HttpEntity<>(bearerHeaders(adminToken)),
                String.class);
        assertEquals(HttpStatus.OK, usersJson.getStatusCode());
        assertTrue(usersJson.getBody().contains(memberEmail));
        assertTrue(usersJson.getBody().contains("\"meetingCount\":1"));

        ResponseEntity<String> meetingsJson = restTemplate.exchange(
                "/api/admin/meetings?page=0&size=10&status=SCHEDULED&search=" + meetingCode,
                HttpMethod.GET,
                new HttpEntity<>(bearerHeaders(adminToken)),
                String.class);
        assertEquals(HttpStatus.OK, meetingsJson.getStatusCode());
        assertTrue(meetingsJson.getBody().contains(meetingCode));

        // Ban member -> existing JWT rejected by JwtAuthFilter (403) AND fresh login rejected (403)
        ResponseEntity<AdminDtos.AdminUserDto> banResp = restTemplate.exchange(
                "/api/admin/users/" + memberId + "/ban",
                HttpMethod.POST,
                new HttpEntity<>(null, bearerHeaders(adminToken)),
                AdminDtos.AdminUserDto.class);
        assertEquals(HttpStatus.OK, banResp.getStatusCode());
        assertTrue(banResp.getBody().isBanned());

        assertEquals(HttpStatus.FORBIDDEN, restTemplate.exchange(
                "/api/auth/me",
                HttpMethod.GET,
                new HttpEntity<>(bearerHeaders(memberToken)),
                String.class).getStatusCode());

        assertEquals(HttpStatus.FORBIDDEN, restTemplate.postForEntity(
                "/api/auth/login",
                new LoginRequest(memberEmail, "Password123!"),
                String.class).getStatusCode());

        // Unban member -> login succeeds again
        ResponseEntity<AdminDtos.AdminUserDto> unbanResp = restTemplate.exchange(
                "/api/admin/users/" + memberId + "/unban",
                HttpMethod.POST,
                new HttpEntity<>(null, bearerHeaders(adminToken)),
                AdminDtos.AdminUserDto.class);
        assertEquals(HttpStatus.OK, unbanResp.getStatusCode());
        assertFalse(unbanResp.getBody().isBanned());
        assertNotNull(loginAndGetToken(memberEmail, "Password123!"));

        // Admin deletes meeting
        assertEquals(HttpStatus.NO_CONTENT, restTemplate.exchange(
                "/api/admin/meetings/" + meetingId,
                HttpMethod.DELETE,
                new HttpEntity<>(null, bearerHeaders(adminToken)),
                Void.class).getStatusCode());
        createdMeetingCodes.remove(meetingCode);

        // Swagger API docs & UI accessible cleanly
        ResponseEntity<String> apiDocsResp = restTemplate.getForEntity("/v3/api-docs", String.class);
        assertEquals(HttpStatus.OK, apiDocsResp.getStatusCode());
        assertTrue(apiDocsResp.getBody().contains("/api/admin/users"));
        ResponseEntity<String> swaggerResp = restTemplate.getForEntity("/swagger-ui/index.html", String.class);
        assertEquals(HttpStatus.OK, swaggerResp.getStatusCode());
    }

    private String loginAndGetToken(String email, String password) {
        ResponseEntity<AuthResponse> login = restTemplate.postForEntity(
                "/api/auth/login",
                new LoginRequest(email, password),
                AuthResponse.class);
        assertEquals(HttpStatus.OK, login.getStatusCode());
        return login.getBody().getAccessToken();
    }

    private static HttpHeaders bearerHeaders(String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        return headers;
    }
}
