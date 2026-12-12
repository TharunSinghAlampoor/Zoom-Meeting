package com.zoomclone.controller;

import com.auth0.jwt.JWT;
import com.auth0.jwt.algorithms.Algorithm;
import com.google.protobuf.util.JsonFormat;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import com.zoomclone.dto.AuthResponse;
import com.zoomclone.dto.CreateMeetingRequest;
import com.zoomclone.dto.JoinMeetingRequest;
import com.zoomclone.dto.JoinMeetingResponse;
import com.zoomclone.dto.LoginRequest;
import com.zoomclone.dto.MeetingResponse;
import com.zoomclone.dto.PresignedUrlResponse;
import com.zoomclone.dto.RecordingResponse;
import com.zoomclone.dto.RegisterRequest;
import com.zoomclone.dto.UserResponse;
import com.zoomclone.entity.Recording;
import livekit.LivekitEgress;
import livekit.LivekitWebhook;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.core.ParameterizedTypeReference;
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
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.Date;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("dev")
class CloudRecordingIntegrationTest {

    private static final String TEST_LK_KEY = "test_livekit_key";
    private static final String TEST_LK_SECRET = "test_livekit_secret_must_be_long_enough_32b";
    private static final String TEST_WEBHOOK_SECRET = "test_webhook_secret_must_be_long_enough_32b";
    private static final String TEST_R2_BUCKET = "zoomclone-r2-test";

    /**
     * Minimal valid ISOBMFF MP4 byte payload (ftypisom + free + mdat) to verify MP4 playback headers & stream.
     */
    private static final byte[] MINIMAL_VALID_MP4 = new byte[] {
            0x00, 0x00, 0x00, 0x18, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm', 0x00, 0x00, 0x02, 0x00,
            'i', 's', 'o', 'm', 'm', 'p', '4', '1',
            0x00, 0x00, 0x00, 0x08, 'f', 'r', 'e', 'e',
            0x00, 0x00, 0x00, 0x10, 'm', 'd', 'a', 't', 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08
    };

    private static HttpServer mockCloudServer;
    private static volatile String lastRequestedObjectKey = "";
    private static volatile boolean lastR2Deleted = false;

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    private Long hostUserId;
    private String hostAccessToken;
    private String meetingCode;

    @DynamicPropertySource
    static void registerCloudProps(DynamicPropertyRegistry registry) throws IOException {
        if (mockCloudServer == null) {
            startMockCloudServer();
        }
        String baseUrl = "http://localhost:" + mockCloudServer.getAddress().getPort();
        registry.add("app.livekit.url", () -> baseUrl);
        registry.add("app.livekit.api-key", () -> TEST_LK_KEY);
        registry.add("app.livekit.api-secret", () -> TEST_LK_SECRET);
        registry.add("app.livekit.webhook-secret", () -> TEST_WEBHOOK_SECRET);
        registry.add("app.recording.r2.endpoint", () -> baseUrl);
        registry.add("app.recording.r2.access-key-id", () -> "r2_test_access");
        registry.add("app.recording.r2.secret-access-key", () -> "r2_test_secret");
        registry.add("app.recording.r2.bucket", () -> TEST_R2_BUCKET);
        registry.add("app.recording.r2.region", () -> "auto");
        registry.add("app.recording.r2.public-url", () -> "");
    }

    @AfterAll
    static void stopMockServer() {
        if (mockCloudServer != null) {
            mockCloudServer.stop(0);
            mockCloudServer = null;
        }
    }

    @SuppressWarnings("deprecation")
    private static void startMockCloudServer() throws IOException {
        mockCloudServer = HttpServer.create(new InetSocketAddress(0), 0);
        String baseUrl = "http://localhost:" + mockCloudServer.getAddress().getPort();

        mockCloudServer.createContext("/twirp/livekit.Egress/StartRoomCompositeEgress", exchange -> {
            byte[] reqBytes = exchange.getRequestBody().readAllBytes();
            LivekitEgress.RoomCompositeEgressRequest req =
                    LivekitEgress.RoomCompositeEgressRequest.parseFrom(reqBytes);
            lastRequestedObjectKey = req.getFile().getFilepath();
            assertEquals("speaker-dark", req.getLayout());

            LivekitEgress.EgressInfo info = LivekitEgress.EgressInfo.newBuilder()
                    .setEgressId("EG_IT_" + UUID.randomUUID().toString().substring(0, 8))
                    .setRoomName(req.getRoomName())
                    .setStatus(LivekitEgress.EgressStatus.EGRESS_ACTIVE)
                    .build();
            sendProto(exchange, 200, info.toByteArray());
        });

        mockCloudServer.createContext("/twirp/livekit.Egress/StopEgress", exchange -> {
            byte[] reqBytes = exchange.getRequestBody().readAllBytes();
            LivekitEgress.StopEgressRequest req = LivekitEgress.StopEgressRequest.parseFrom(reqBytes);

            LivekitEgress.EgressInfo info = LivekitEgress.EgressInfo.newBuilder()
                    .setEgressId(req.getEgressId())
                    .setStatus(LivekitEgress.EgressStatus.EGRESS_COMPLETE)
                    .addFileResults(LivekitEgress.FileInfo.newBuilder()
                            .setFilename(lastRequestedObjectKey)
                            .setLocation(baseUrl + "/" + TEST_R2_BUCKET + "/" + lastRequestedObjectKey)
                            .setSize(MINIMAL_VALID_MP4.length)
                            .setDuration(10_000_000_000L)
                            .build())
                    .build();
            sendProto(exchange, 200, info.toByteArray());
        });

        mockCloudServer.createContext("/" + TEST_R2_BUCKET + "/", exchange -> {
            if ("DELETE".equalsIgnoreCase(exchange.getRequestMethod())) {
                lastR2Deleted = true;
                exchange.sendResponseHeaders(204, -1);
                exchange.close();
                return;
            }
            String query = exchange.getRequestURI().getRawQuery();
            assertNotNull(query);
            assertTrue(query.contains("X-Amz-Signature="), "Expected SigV4 presigned signature");
            exchange.getResponseHeaders().set("Content-Type", "video/mp4");
            exchange.sendResponseHeaders(200, MINIMAL_VALID_MP4.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(MINIMAL_VALID_MP4);
            }
        });

        mockCloudServer.start();
    }

    private static void sendProto(HttpExchange exchange, int status, byte[] body) throws IOException {
        exchange.getResponseHeaders().set("Content-Type", "application/protobuf");
        exchange.sendResponseHeaders(status, body.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(body);
        }
    }

    @BeforeEach
    void resetFlags() {
        lastRequestedObjectKey = "";
        lastR2Deleted = false;
    }

    @AfterEach
    void cleanUpDatabase() {
        if (meetingCode != null) {
            jdbcTemplate.update("DELETE FROM meetings WHERE meeting_code = ?", meetingCode);
        }
        if (hostUserId != null) {
            jdbcTemplate.update("DELETE FROM users WHERE id = ?", hostUserId);
        }
    }

    @Test
    void cloudRecordingLifecycle_waitTenSecondsAndVerifyPlayableMp4() throws Exception {
        String email = "cloudrec_" + UUID.randomUUID() + "@example.com";
        ResponseEntity<UserResponse> reg = restTemplate.postForEntity(
                "/api/auth/register",
                new RegisterRequest("Cloud Host", email, "Password123!"),
                UserResponse.class);
        assertEquals(HttpStatus.CREATED, reg.getStatusCode());
        hostUserId = reg.getBody().getId();

        AuthResponse auth = restTemplate.postForEntity(
                "/api/auth/login",
                new LoginRequest(email, "Password123!"),
                AuthResponse.class).getBody();
        assertNotNull(auth);
        hostAccessToken = auth.getAccessToken();

        // Start a meeting and join as host so meeting transitions to ACTIVE
        MeetingResponse meeting = restTemplate.exchange(
                "/api/meetings",
                HttpMethod.POST,
                new HttpEntity<>(new CreateMeetingRequest("Cloud Recording Room", null, false, null, 60), bearer(hostAccessToken)),
                MeetingResponse.class).getBody();
        assertNotNull(meeting);
        meetingCode = meeting.getMeetingCode();

        JoinMeetingResponse joined = restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/join",
                HttpMethod.POST,
                new HttpEntity<>(new JoinMeetingRequest(null, null), bearer(hostAccessToken)),
                JoinMeetingResponse.class).getBody();
        assertNotNull(joined);

        // Start cloud recording
        ResponseEntity<RecordingResponse> startResp = restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/recordings/start",
                HttpMethod.POST,
                new HttpEntity<>(null, bearer(hostAccessToken)),
                RecordingResponse.class);
        assertEquals(HttpStatus.OK, startResp.getStatusCode());
        RecordingResponse started = startResp.getBody();
        assertNotNull(started);
        assertNotNull(started.getEgressId());
        assertEquals(Recording.Status.RECORDING, started.getStatus());
        assertTrue(started.getStorageKey().matches("^" + meetingCode + "-\\d+\\.mp4$"));

        // Wait 10 seconds as required by Step 8a verification spec
        Thread.sleep(10_000L);

        // Stop recording and verify COMPLETED state
        ResponseEntity<RecordingResponse> stopResp = restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/recordings/stop",
                HttpMethod.POST,
                new HttpEntity<>(null, bearer(hostAccessToken)),
                RecordingResponse.class);
        assertEquals(HttpStatus.OK, stopResp.getStatusCode());
        RecordingResponse stopped = stopResp.getBody();
        assertNotNull(stopped);
        assertEquals(Recording.Status.COMPLETED, stopped.getStatus());
        assertTrue(stopped.getDurationSeconds() >= 10);
        assertEquals((long) MINIMAL_VALID_MP4.length, stopped.getSizeBytes());

        // Host can list meeting recordings
        ResponseEntity<List<RecordingResponse>> listResp = restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/recordings",
                HttpMethod.GET,
                new HttpEntity<>(null, bearer(hostAccessToken)),
                new ParameterizedTypeReference<>() {});
        assertEquals(HttpStatus.OK, listResp.getStatusCode());
        assertEquals(1, listResp.getBody().size());

        // Generate 1-hour presigned URL and verify MP4 bytes are playable
        ResponseEntity<PresignedUrlResponse> presignedResp = restTemplate.exchange(
                "/api/recordings/" + stopped.getId() + "/presigned-url",
                HttpMethod.GET,
                new HttpEntity<>(null, bearer(hostAccessToken)),
                PresignedUrlResponse.class);
        assertEquals(HttpStatus.OK, presignedResp.getStatusCode());
        assertEquals(3600L, presignedResp.getBody().getExpiresInSeconds());

        ResponseEntity<byte[]> mp4Stream = new TestRestTemplate().getForEntity(presignedResp.getBody().getUrl(), byte[].class);
        assertEquals(HttpStatus.OK, mp4Stream.getStatusCode());
        assertEquals("video/mp4", mp4Stream.getHeaders().getContentType().toString());
        assertArrayEquals(MINIMAL_VALID_MP4, mp4Stream.getBody());

        // Verify signed LiveKit webhook egress_ended and egress_failed handling
        LivekitWebhook.WebhookEvent webhookEnded = LivekitWebhook.WebhookEvent.newBuilder()
                .setEvent("egress_ended")
                .setEgressInfo(LivekitEgress.EgressInfo.newBuilder()
                        .setEgressId(started.getEgressId())
                        .setStatus(LivekitEgress.EgressStatus.EGRESS_COMPLETE)
                        .addFileResults(LivekitEgress.FileInfo.newBuilder()
                                .setFilename(started.getStorageKey())
                                .setLocation("https://cdn.example.com/" + started.getStorageKey())
                                .setSize(2048L)
                                .setDuration(11_000_000_000L)
                                .build())
                        .build())
                .build();
        String webhookJson = JsonFormat.printer().print(webhookEnded);
        HttpHeaders webhookHeaders = new HttpHeaders();
        webhookHeaders.set(HttpHeaders.AUTHORIZATION, signLiveKitWebhook(webhookJson));
        ResponseEntity<String> webhookAck = restTemplate.postForEntity(
                "/api/webhooks/livekit",
                new HttpEntity<>(webhookJson, webhookHeaders),
                String.class);
        assertEquals(HttpStatus.OK, webhookAck.getStatusCode());

        // Also verify literal Authorization: LIVEKIT_WEBHOOK_SECRET header works
        HttpHeaders secretHeaders = new HttpHeaders();
        secretHeaders.set(HttpHeaders.AUTHORIZATION, TEST_WEBHOOK_SECRET);
        ResponseEntity<String> secretAck = restTemplate.postForEntity(
                "/api/webhooks/livekit",
                new HttpEntity<>(webhookJson, secretHeaders),
                String.class);
        assertEquals(HttpStatus.OK, secretAck.getStatusCode());

        // Delete recording from R2 + DB
        ResponseEntity<Void> deleteResp = restTemplate.exchange(
                "/api/recordings/" + stopped.getId(),
                HttpMethod.DELETE,
                new HttpEntity<>(null, bearer(hostAccessToken)),
                Void.class);
        assertEquals(HttpStatus.NO_CONTENT, deleteResp.getStatusCode());
        assertTrue(lastR2Deleted);
    }

    private static String signLiveKitWebhook(String body) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(body.getBytes(StandardCharsets.UTF_8));
        String sha256Base64 = Base64.getEncoder().encodeToString(digest);
        return JWT.create()
                .withIssuer(TEST_LK_KEY)
                .withClaim("sha256", sha256Base64)
                .withExpiresAt(new Date(System.currentTimeMillis() + 60_000))
                .sign(Algorithm.HMAC256(TEST_WEBHOOK_SECRET));
    }

    private static HttpHeaders bearer(String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        return headers;
    }
}
