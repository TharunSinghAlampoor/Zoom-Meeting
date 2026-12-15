package com.zoomclone.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import com.zoomclone.dto.AuthResponse;
import com.zoomclone.dto.CreateMeetingRequest;
import com.zoomclone.dto.InviteMeetingRequest;
import com.zoomclone.dto.InviteResponse;
import com.zoomclone.dto.JoinMeetingRequest;
import com.zoomclone.dto.JoinMeetingResponse;
import com.zoomclone.dto.LoginRequest;
import com.zoomclone.dto.MeetingResponse;
import com.zoomclone.dto.RegisterRequest;
import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.Recording;
import com.zoomclone.repository.MeetingRepository;
import com.zoomclone.repository.RecordingRepository;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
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
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("dev")
class EmailNotificationsIntegrationTest {

    private static HttpServer brevoMockServer;
    private static int brevoPort;
    private static final CopyOnWriteArrayList<CapturedEmail> capturedEmails = new CopyOnWriteArrayList<>();

    private record CapturedEmail(String apiKeyHeader, JsonNode body) {
    }

    @BeforeAll
    static void startMockBrevoServer() throws IOException {
        brevoMockServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        brevoPort = brevoMockServer.getAddress().getPort();
        ObjectMapper mapper = new ObjectMapper();
        brevoMockServer.createContext("/v3/smtp/email", exchange -> {
            byte[] reqBytes = exchange.getRequestBody().readAllBytes();
            String apiKey = exchange.getRequestHeaders().getFirst("api-key");
            JsonNode json = mapper.readTree(reqBytes);
            capturedEmails.add(new CapturedEmail(apiKey, json));
            byte[] resp = ("{\"messageId\":\"<brevo-" + capturedEmails.size() + "@mock>\"}")
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(201, resp.length);
            exchange.getResponseBody().write(resp);
            exchange.close();
        });
        brevoMockServer.start();
    }

    @AfterAll
    static void stopMockBrevoServer() {
        if (brevoMockServer != null) {
            brevoMockServer.stop(0);
        }
    }

    @DynamicPropertySource
    static void configureEmailProperties(DynamicPropertyRegistry registry) {
        registry.add("app.email.provider", () -> "brevo");
        registry.add("app.email.api-key", () -> "xkeysib-integration-secret");
        registry.add("app.email.from-address", () -> "noreply@zoomclone.test");
        registry.add("app.email.from-name", () -> "Zoom Clone Test");
        registry.add("app.email.base-url", () -> "http://127.0.0.1:" + brevoPort + "/v3");
        registry.add("app.email.frontend-base-url", () -> "http://localhost:3000");
        registry.add("app.email.reminder-rate-ms", () -> "1000");
    }

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private MeetingRepository meetingRepository;

    @Autowired
    private RecordingRepository recordingRepository;

    private final List<Long> createdUserIds = new ArrayList<>();
    private final List<String> createdMeetingCodes = new ArrayList<>();

    @BeforeEach
    void clearEmailsBeforeEach() {
        capturedEmails.clear();
    }

    @AfterEach
    void cleanupDb() {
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
    void inviteWithIcs_scheduled15MinReminder_cancelAndRecordingReadyOnEnd() throws Exception {
        String hostEmail = "mail-host-" + UUID.randomUUID() + "@example.com";
        String guestEmail = "mail-guest-" + UUID.randomUUID() + "@example.com";

        String hostToken = registerAndLogin("Mail Host", hostEmail);
        String guestToken = registerAndLogin("Mail Admitted", guestEmail);
        assertEquals(2, capturedEmails.size());
        assertTrue(capturedEmails.stream().allMatch(e -> e.body().get("subject").asText().contains("Verify your email")));
        capturedEmails.clear();

        // 1. Create a meeting starting in 15 minutes
        ResponseEntity<MeetingResponse> createResp = restTemplate.exchange(
                "/api/meetings",
                HttpMethod.POST,
                new HttpEntity<>(
                        new CreateMeetingRequest(
                                "Sprint Review",
                                null,
                                false,
                                Instant.now().plus(25, ChronoUnit.MINUTES),
                                30),
                        bearerHeaders(hostToken)),
                MeetingResponse.class
        );
        assertEquals(HttpStatus.CREATED, createResp.getStatusCode());
        MeetingResponse meeting = createResp.getBody();
        assertNotNull(meeting);
        createdMeetingCodes.add(meeting.getMeetingCode());

        // Non-host guest cannot send invites
        ResponseEntity<String> guestInviteResp = restTemplate.exchange(
                "/api/meetings/" + meeting.getMeetingCode() + "/invite",
                HttpMethod.POST,
                new HttpEntity<>(new InviteMeetingRequest(List.of("someone@example.com")), bearerHeaders(guestToken)),
                String.class
        );
        assertEquals(HttpStatus.FORBIDDEN, guestInviteResp.getStatusCode());

        // 2. Host invites 2 emails -> Brevo receives JSON payload + .ics attachment (METHOD=REQUEST)
        ResponseEntity<InviteResponse> inviteResp = restTemplate.exchange(
                "/api/meetings/" + meeting.getMeetingCode() + "/invite",
                HttpMethod.POST,
                new HttpEntity<>(
                        new InviteMeetingRequest(List.of("one@example.com", "two@example.com")),
                        bearerHeaders(hostToken)),
                InviteResponse.class
        );
        assertEquals(HttpStatus.OK, inviteResp.getStatusCode());
        InviteResponse inviteBody = inviteResp.getBody();
        assertNotNull(inviteBody);
        assertFalse(inviteBody.isTestMode());
        assertEquals(2, inviteBody.getSentCount());
        assertEquals(0, inviteBody.getFailedCount());

        assertEquals(2, capturedEmails.size());
        CapturedEmail firstInvite = capturedEmails.get(0);
        assertEquals("xkeysib-integration-secret", firstInvite.apiKeyHeader());
        assertEquals("one@example.com", firstInvite.body().get("to").get(0).get("email").asText());
        String base64Ics = firstInvite.body().get("attachment").get(0).get("content").asText();
        String decodedIcs = new String(Base64.getDecoder().decode(base64Ics), StandardCharsets.UTF_8);
        assertTrue(decodedIcs.contains("METHOD:REQUEST"));
        assertTrue(decodedIcs.contains("SUMMARY:Sprint Review"));

        // 3. Admit guest into the meeting (wait: first create a scheduled meeting where guest pre-joined? No, joining changes status to ACTIVE.
        // Instead verify scheduled 15-min reminder fires automatically on the 1s @Scheduled cron for a scheduled meeting!)
        capturedEmails.clear();
        ResponseEntity<MeetingResponse> reminderMeetingResp = restTemplate.exchange(
                "/api/meetings",
                HttpMethod.POST,
                new HttpEntity<>(
                        new CreateMeetingRequest(
                                "Upcoming 15m Sync",
                                null,
                                false,
                                Instant.now().plus(15, ChronoUnit.MINUTES),
                                30),
                        bearerHeaders(hostToken)),
                MeetingResponse.class
        );
        assertEquals(HttpStatus.CREATED, reminderMeetingResp.getStatusCode());
        String reminderCode = reminderMeetingResp.getBody().getMeetingCode();
        createdMeetingCodes.add(reminderCode);

        // Wait up to 4s for @Scheduled (fixedRate=1000ms in test) to send reminder email automatically
        long deadline = System.currentTimeMillis() + 5000L;
        while (System.currentTimeMillis() < deadline
                && capturedEmails.stream().noneMatch(e ->
                        e.body().get("subject").asText().contains("starting in 15 minutes")
                                && e.body().get("htmlContent").asText().contains(reminderCode))) {
            Thread.sleep(150L);
        }
        List<CapturedEmail> reminders = capturedEmails.stream()
                .filter(e -> e.body().get("subject").asText().contains("starting in 15 minutes")
                        && e.body().get("htmlContent").asText().contains(reminderCode))
                .toList();
        assertFalse(reminders.isEmpty(), "Expected @Scheduled 15-minute reminder email to dispatch");
        assertTrue(reminders.get(0).body().get("htmlContent").asText().contains(reminderCode));

        // 4. Cancel scheduled meeting -> "Meeting cancelled" email sent to invited recipients & host
        capturedEmails.clear();
        ResponseEntity<Void> deleteResp = restTemplate.exchange(
                "/api/meetings/" + meeting.getId(),
                HttpMethod.DELETE,
                new HttpEntity<>(null, bearerHeaders(hostToken)),
                Void.class
        );
        assertEquals(HttpStatus.NO_CONTENT, deleteResp.getStatusCode());
        List<String> cancelledRecipients = capturedEmails.stream()
                .filter(e -> e.body().get("subject").asText().contains("Meeting cancelled"))
                .map(e -> e.body().get("to").get(0).get("email").asText())
                .toList();
        assertTrue(cancelledRecipients.containsAll(List.of(hostEmail, "one@example.com", "two@example.com")));

        // 5. Active meeting with a COMPLETED recording ends -> "Recording ready" email sent to Host
        capturedEmails.clear();
        Meeting reminderEntity = meetingRepository.findByMeetingCode(reminderCode).orElseThrow();
        ResponseEntity<JoinMeetingResponse> hostJoin = restTemplate.exchange(
                "/api/meetings/" + reminderCode + "/join",
                HttpMethod.POST,
                new HttpEntity<>(new JoinMeetingRequest("Mail Host", null), bearerHeaders(hostToken)),
                JoinMeetingResponse.class
        );
        assertEquals(HttpStatus.OK, hostJoin.getStatusCode());

        recordingRepository.save(Recording.builder()
                .meeting(reminderEntity)
                .title("Upcoming 15m Sync Recording")
                .fileUrl("/api/recordings/1/media")
                .status(Recording.Status.COMPLETED)
                .mode("LOCAL")
                .startedAt(Instant.now().minusSeconds(60))
                .endedAt(Instant.now())
                .build());

        ResponseEntity<MeetingResponse> endResp = restTemplate.exchange(
                "/api/meetings/" + reminderCode + "/end",
                HttpMethod.POST,
                new HttpEntity<>(null, bearerHeaders(hostToken)),
                MeetingResponse.class
        );
        assertEquals(HttpStatus.OK, endResp.getStatusCode());

        List<CapturedEmail> recReadyEmails = capturedEmails.stream()
                .filter(e -> e.body().get("subject").asText().contains("Recording ready"))
                .toList();
        assertEquals(1, recReadyEmails.size());
        assertEquals(hostEmail, recReadyEmails.get(0).body().get("to").get(0).get("email").asText());
        assertTrue(recReadyEmails.get(0).body().get("htmlContent").asText().contains("/dashboard?tab=recordings"));
    }

    private String registerAndLogin(String name, String email) {
        ResponseEntity<com.zoomclone.dto.UserResponse> reg = restTemplate.postForEntity(
                "/api/auth/register",
                new RegisterRequest(name, email, "Password123!"),
                com.zoomclone.dto.UserResponse.class
        );
        assertEquals(HttpStatus.CREATED, reg.getStatusCode());
        createdUserIds.add(reg.getBody().getId());

        ResponseEntity<AuthResponse> login = restTemplate.postForEntity(
                "/api/auth/login",
                new LoginRequest(email, "Password123!"),
                AuthResponse.class
        );
        assertEquals(HttpStatus.OK, login.getStatusCode());
        return login.getBody().getAccessToken();
    }

    private static HttpHeaders bearerHeaders(String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        return headers;
    }
}
