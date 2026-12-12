package com.zoomclone.controller;

import com.auth0.jwt.JWT;
import com.auth0.jwt.algorithms.Algorithm;
import com.auth0.jwt.interfaces.DecodedJWT;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zoomclone.dto.AuthResponse;
import com.zoomclone.dto.CreateMeetingRequest;
import com.zoomclone.dto.JoinMeetingRequest;
import com.zoomclone.dto.JoinMeetingResponse;
import com.zoomclone.dto.LiveKitTokenResponse;
import com.zoomclone.dto.LoginRequest;
import com.zoomclone.dto.MeetingResponse;
import com.zoomclone.dto.RegisterRequest;
import com.zoomclone.dto.RoomEventResponse;
import com.zoomclone.dto.RoomParticipantDto;
import com.zoomclone.dto.UserResponse;
import io.livekit.server.RoomServiceClient;
import livekit.LivekitModels;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.lang.NonNull;
import org.springframework.messaging.converter.MappingJackson2MessageConverter;
import org.springframework.messaging.simp.stomp.StompFrameHandler;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;
import org.springframework.web.socket.sockjs.client.SockJsClient;
import org.springframework.web.socket.sockjs.client.WebSocketTransport;
import retrofit2.Call;
import retrofit2.Response;

import java.io.IOException;
import java.lang.reflect.Type;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("dev")
@TestPropertySource(properties = {
        "app.media.mode=mesh",
        "app.media.sfu-threshold=4",
        "app.livekit.url=wss://livekit.test.local",
        "app.livekit.api-key=test-livekit-api-key",
        "app.livekit.api-secret=test-livekit-api-secret-at-least-32-chars"
})
class SfuSixParticipantsIntegrationTest {

    private static final String LIVEKIT_URL = "wss://livekit.test.local";
    private static final String LIVEKIT_KEY = "test-livekit-api-key";
    private static final String LIVEKIT_SECRET = "test-livekit-api-secret-at-least-32-chars";

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @MockBean
    private RoomServiceClient mockRoomServiceClient;

    private final List<StompSession> openSessions = new ArrayList<>();
    private WebSocketStompClient stompClient;
    private Long createdHostId;
    private String createdMeetingCode;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() throws IOException {
        Call<LivekitModels.Room> createCall = mock(Call.class);
        when(mockRoomServiceClient.createRoom(anyString())).thenReturn(createCall);
        when(createCall.execute()).thenReturn(Response.success(LivekitModels.Room.newBuilder().setName("sfu").build()));

        Call<Void> deleteCall = mock(Call.class);
        when(mockRoomServiceClient.deleteRoom(anyString())).thenReturn(deleteCall);
        when(deleteCall.execute()).thenReturn(Response.success(null));

        Call<List<LivekitModels.Room>> listCall = mock(Call.class);
        when(mockRoomServiceClient.listRooms()).thenReturn(listCall);
        when(listCall.execute()).thenReturn(Response.success(List.of()));

        SockJsClient sockJsClient = new SockJsClient(List.of(new WebSocketTransport(new StandardWebSocketClient())));
        stompClient = new WebSocketStompClient(sockJsClient);
        MappingJackson2MessageConverter converter = new MappingJackson2MessageConverter();
        converter.setObjectMapper(objectMapper);
        stompClient.setMessageConverter(converter);
    }

    @AfterEach
    void tearDown() {
        for (StompSession session : openSessions) {
            try {
                if (session.isConnected()) {
                    session.disconnect();
                }
            } catch (Exception ignored) {
            }
        }
        openSessions.clear();
        if (stompClient != null) {
            stompClient.stop();
        }
        if (createdMeetingCode != null) {
            List<Long> meetingIds = jdbcTemplate.queryForList(
                    "SELECT id FROM meetings WHERE meeting_code = ?",
                    Long.class,
                    createdMeetingCode
            );
            for (Long meetingId : meetingIds) {
                jdbcTemplate.update("DELETE FROM chat_messages WHERE meeting_id = ?", meetingId);
                jdbcTemplate.update("DELETE FROM meeting_participants WHERE meeting_id = ?", meetingId);
                jdbcTemplate.update("DELETE FROM meetings WHERE id = ?", meetingId);
            }
        }
        if (createdHostId != null) {
            jdbcTemplate.update("DELETE FROM refresh_tokens WHERE user_id = ?", createdHostId);
            jdbcTemplate.update("DELETE FROM users WHERE id = ?", createdHostId);
        }
    }

    @Test
    void sixParticipants_switchToSfuOnFifth_allReceiveFullRosterAndValidPublishSubscribeTokens() throws Exception {
        String email = "sfuhost-" + UUID.randomUUID() + "@example.com";
        ResponseEntity<UserResponse> regResp = restTemplate.postForEntity(
                "/api/auth/register",
                new RegisterRequest("SFU Host", email, "Password123!"),
                UserResponse.class
        );
        assertEquals(HttpStatus.CREATED, regResp.getStatusCode());
        createdHostId = regResp.getBody().getId();

        ResponseEntity<AuthResponse> loginResp = restTemplate.postForEntity(
                "/api/auth/login",
                new LoginRequest(email, "Password123!"),
                AuthResponse.class
        );
        assertEquals(HttpStatus.OK, loginResp.getStatusCode());
        String hostAccessToken = loginResp.getBody().getAccessToken();

        CreateMeetingRequest createReq = new CreateMeetingRequest("SFU 6-Peer Test", null, false, null, 30);
        ResponseEntity<MeetingResponse> createResp = restTemplate.exchange(
                "/api/meetings",
                HttpMethod.POST,
                new HttpEntity<>(createReq, bearerHeaders(hostAccessToken)),
                MeetingResponse.class
        );
        assertEquals(HttpStatus.CREATED, createResp.getStatusCode());
        createdMeetingCode = createResp.getBody().getMeetingCode();

        List<JoinMeetingResponse> joins = new ArrayList<>();
        List<BlockingQueue<List<RoomParticipantDto>>> rosterQueues = new ArrayList<>();
        BlockingQueue<RoomEventResponse> hostRoomEvents = new LinkedBlockingQueue<>();

        // Participants 1..4 join while count <= 4 (mesh mode)
        joins.add(joinMeeting(createdMeetingCode, "Host Peer", hostAccessToken));
        for (int i = 2; i <= 4; i++) {
            joins.add(joinMeeting(createdMeetingCode, "Guest Peer " + i, null));
        }
        for (int i = 0; i < 4; i++) {
            assertEquals("mesh", joins.get(i).getMediaMode());
            assertNull(joins.get(i).getLivekitToken());
        }

        for (int i = 0; i < 4; i++) {
            BlockingQueue<List<RoomParticipantDto>> queue = new LinkedBlockingQueue<>();
            StompSession session = connectStomp(
                    joins.get(i).getJoinToken(),
                    createdMeetingCode,
                    queue,
                    i == 0 ? hostRoomEvents : null
            );
            openSessions.add(session);
            rosterQueues.add(queue);
            session.send("/app/room/" + createdMeetingCode + "/join", "");
        }

        // Participant 5 & 6 cross threshold (> 4), switching room to SFU, creating LiveKit room, and emitting MEDIA_MODE_SWITCH
        for (int i = 5; i <= 6; i++) {
            JoinMeetingResponse sfuJoin = joinMeeting(createdMeetingCode, "Guest Peer " + i, null);
            assertEquals("sfu", sfuJoin.getMediaMode());
            assertEquals(LIVEKIT_URL, sfuJoin.getLivekitUrl());
            assertNotNull(sfuJoin.getLivekitToken());
            joins.add(sfuJoin);

            BlockingQueue<List<RoomParticipantDto>> queue = new LinkedBlockingQueue<>();
            StompSession session = connectStomp(sfuJoin.getJoinToken(), createdMeetingCode, queue, null);
            openSessions.add(session);
            rosterQueues.add(queue);
            session.send("/app/room/" + createdMeetingCode + "/join", "");
        }

        verify(mockRoomServiceClient, atLeastOnce()).createRoom(createdMeetingCode);

        // Host must receive MEDIA_MODE_SWITCH event for SFU upgrade
        RoomEventResponse modeSwitch = pollForEventType(hostRoomEvents, "MEDIA_MODE_SWITCH");
        assertNotNull(modeSwitch, "Expected MEDIA_MODE_SWITCH STOMP broadcast when 5th participant joined");
        assertEquals("sfu", modeSwitch.getMediaMode());

        // Every one of the 6 participants sees all 6 peers in the room roster (to subscribe to each other's tracks)
        Set<Long> expectedIds = new HashSet<>();
        joins.forEach(j -> expectedIds.add(j.getParticipantId()));
        assertEquals(6, expectedIds.size());

        for (int i = 0; i < 6; i++) {
            List<RoomParticipantDto> fullRoster = pollUntilSixParticipants(rosterQueues.get(i));
            assertNotNull(fullRoster, "Participant " + (i + 1) + " did not observe all 6 peers");
            Set<Long> observedIds = new HashSet<>();
            fullRoster.forEach(p -> observedIds.add(p.getId()));
            assertEquals(expectedIds, observedIds);
        }

        // Participants 1..4 upgrade to SFU using POST /api/meetings/{code}/livekit-token; verify all 6 LiveKit JWTs
        for (int i = 0; i < 6; i++) {
            JoinMeetingResponse participant = joins.get(i);
            String livekitJwt;
            if (i < 4) {
                ResponseEntity<LiveKitTokenResponse> upgradeResp = restTemplate.exchange(
                        "/api/meetings/" + createdMeetingCode + "/livekit-token",
                        HttpMethod.POST,
                        new HttpEntity<>(null, bearerHeaders(participant.getJoinToken())),
                        LiveKitTokenResponse.class
                );
                assertEquals(HttpStatus.OK, upgradeResp.getStatusCode());
                assertEquals("sfu", upgradeResp.getBody().getMediaMode());
                assertEquals(LIVEKIT_URL, upgradeResp.getBody().getLivekitUrl());
                livekitJwt = upgradeResp.getBody().getLivekitToken();
            } else {
                livekitJwt = participant.getLivekitToken();
            }

            assertValidLiveKitToken(livekitJwt, participant, createdMeetingCode);
        }

        // Verify Spring Actuator LiveKit health endpoint
        ResponseEntity<Map<String, Object>> healthResp = restTemplate.exchange(
                "/actuator/health",
                HttpMethod.GET,
                null,
                new ParameterizedTypeReference<>() {}
        );
        assertEquals(HttpStatus.OK, healthResp.getStatusCode());
        Map<String, Object> body = healthResp.getBody();
        assertNotNull(body);
        @SuppressWarnings("unchecked")
        Map<String, Object> components = (Map<String, Object>) body.get("components");
        assertNotNull(components);
        @SuppressWarnings("unchecked")
        Map<String, Object> livekitHealth = (Map<String, Object>) components.get("livekit");
        assertNotNull(livekitHealth);
        assertEquals("UP", livekitHealth.get("status"));

        // Host ends the meeting and cleans up the LiveKit room
        ResponseEntity<Void> endResp = restTemplate.exchange(
                "/api/meetings/" + createdMeetingCode + "/end",
                HttpMethod.POST,
                new HttpEntity<>(null, bearerHeaders(hostAccessToken)),
                Void.class
        );
        assertEquals(HttpStatus.OK, endResp.getStatusCode());
        verify(mockRoomServiceClient).deleteRoom(createdMeetingCode);
    }

    private JoinMeetingResponse joinMeeting(String code, String displayName, String bearerAccessToken) {
        JoinMeetingRequest req = new JoinMeetingRequest(displayName, null);
        HttpHeaders headers = bearerAccessToken != null ? bearerHeaders(bearerAccessToken) : new HttpHeaders();
        ResponseEntity<JoinMeetingResponse> resp = restTemplate.exchange(
                "/api/meetings/" + code + "/join",
                HttpMethod.POST,
                new HttpEntity<>(req, headers),
                JoinMeetingResponse.class
        );
        assertEquals(HttpStatus.OK, resp.getStatusCode());
        assertNotNull(resp.getBody());
        return resp.getBody();
    }

    private StompSession connectStomp(
            String joinToken,
            String meetingCode,
            BlockingQueue<List<RoomParticipantDto>> participantQueue,
            BlockingQueue<RoomEventResponse> roomEventQueue) throws Exception {
        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("Authorization", "Bearer " + joinToken);
        String wsUrl = "ws://localhost:" + port + "/ws";
        StompSession session = stompClient
                .connectAsync(wsUrl, new WebSocketHttpHeaders(), connectHeaders, new StompSessionHandlerAdapter() {})
                .get(5, TimeUnit.SECONDS);

        session.subscribe("/topic/room/" + meetingCode + "/participants", new StompFrameHandler() {
            @Override
            public @NonNull Type getPayloadType(@NonNull StompHeaders headers) {
                return RoomParticipantDto[].class;
            }

            @Override
            public void handleFrame(@NonNull StompHeaders headers, Object payload) {
                if (payload instanceof RoomParticipantDto[] array) {
                    participantQueue.offer(Arrays.asList(array));
                }
            }
        });

        if (roomEventQueue != null) {
            session.subscribe("/topic/room/" + meetingCode, new StompFrameHandler() {
                @Override
                public @NonNull Type getPayloadType(@NonNull StompHeaders headers) {
                    return RoomEventResponse.class;
                }

                @Override
                public void handleFrame(@NonNull StompHeaders headers, Object payload) {
                    if (payload instanceof RoomEventResponse event) {
                        roomEventQueue.offer(event);
                    }
                }
            });
        }

        return session;
    }

    private void assertValidLiveKitToken(String jwt, JoinMeetingResponse participant, String meetingCode) throws Exception {
        assertNotNull(jwt);
        DecodedJWT decoded = JWT.require(Algorithm.HMAC256(LIVEKIT_SECRET)).build().verify(jwt);
        assertEquals(LIVEKIT_KEY, decoded.getIssuer());
        assertEquals(String.valueOf(participant.getParticipantId()), decoded.getSubject());
        assertEquals(participant.getDisplayName(), decoded.getClaim("name").asString());

        Map<String, Object> metadata = objectMapper.readValue(
                decoded.getClaim("metadata").asString(),
                new TypeReference<>() {}
        );
        assertEquals(participant.getParticipantId().longValue(), ((Number) metadata.get("participantId")).longValue());
        assertEquals(participant.getDisplayName(), metadata.get("displayName"));
        assertEquals(participant.getRole().name(), metadata.get("role"));

        Map<String, Object> video = decoded.getClaim("video").asMap();
        assertEquals(Boolean.TRUE, video.get("roomJoin"));
        assertEquals(meetingCode, video.get("room"));
        assertEquals(Boolean.TRUE, video.get("canPublish"));
        assertEquals(Boolean.TRUE, video.get("canSubscribe"));
        assertEquals(Boolean.TRUE, video.get("canPublishData"));
    }

    private RoomEventResponse pollForEventType(BlockingQueue<RoomEventResponse> queue, String expectedType)
            throws InterruptedException {
        long deadline = System.currentTimeMillis() + 5000;
        while (System.currentTimeMillis() < deadline) {
            RoomEventResponse event = queue.poll(300, TimeUnit.MILLISECONDS);
            if (event != null && expectedType.equals(event.getType())) {
                return event;
            }
        }
        return null;
    }

    private List<RoomParticipantDto> pollUntilSixParticipants(BlockingQueue<List<RoomParticipantDto>> queue)
            throws InterruptedException {
        long deadline = System.currentTimeMillis() + 5000;
        while (System.currentTimeMillis() < deadline) {
            List<RoomParticipantDto> roster = queue.poll(300, TimeUnit.MILLISECONDS);
            if (roster != null && roster.size() == 6) {
                return roster;
            }
        }
        return null;
    }

    private static HttpHeaders bearerHeaders(String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        return headers;
    }
}
