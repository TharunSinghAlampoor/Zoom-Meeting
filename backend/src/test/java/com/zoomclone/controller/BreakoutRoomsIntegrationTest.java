package com.zoomclone.controller;

import com.auth0.jwt.JWT;
import com.auth0.jwt.algorithms.Algorithm;
import com.auth0.jwt.interfaces.DecodedJWT;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zoomclone.dto.AuthResponse;
import com.zoomclone.dto.BreakoutActionRequest;
import com.zoomclone.dto.BreakoutDtos;
import com.zoomclone.dto.CreateMeetingRequest;
import com.zoomclone.dto.JoinMeetingRequest;
import com.zoomclone.dto.JoinMeetingResponse;
import com.zoomclone.dto.LoginRequest;
import com.zoomclone.dto.MeetingResponse;
import com.zoomclone.dto.RegisterRequest;
import com.zoomclone.dto.RoomEventResponse;
import com.zoomclone.dto.UserResponse;
import com.zoomclone.entity.BreakoutRoom;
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
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("dev")
@TestPropertySource(properties = {
        "app.media.mode=sfu",
        "app.livekit.url=wss://livekit.test.local",
        "app.livekit.api-key=test-livekit-api-key",
        "app.livekit.api-secret=test-livekit-api-secret-at-least-32-chars"
})
class BreakoutRoomsIntegrationTest {

    private static final String LIVEKIT_URL = "wss://livekit.test.local";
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
        when(createCall.execute()).thenReturn(Response.success(LivekitModels.Room.newBuilder().setName("breakout").build()));

        Call<Void> deleteCall = mock(Call.class);
        when(mockRoomServiceClient.deleteRoom(anyString())).thenReturn(deleteCall);
        when(deleteCall.execute()).thenReturn(Response.success(null));

        Call<Void> sendDataCall = mock(Call.class);
        when(mockRoomServiceClient.sendData(anyString(), any(byte[].class), any(LivekitModels.DataPacket.Kind.class)))
                .thenReturn(sendDataCall);
        when(sendDataCall.execute()).thenReturn(Response.success(null));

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
        try {
            Thread.sleep(200L);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        if (createdMeetingCode != null) {
            List<Long> meetingIds = jdbcTemplate.queryForList(
                    "SELECT id FROM meetings WHERE meeting_code = ?",
                    Long.class,
                    createdMeetingCode
            );
            for (Long meetingId : meetingIds) {
                jdbcTemplate.update(
                        "DELETE FROM breakout_assignments WHERE breakout_room_id IN (SELECT id FROM breakout_rooms WHERE meeting_id = ?)",
                        meetingId);
                jdbcTemplate.update("DELETE FROM breakout_rooms WHERE meeting_id = ?", meetingId);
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
    void sixParticipants_twoBreakoutRoomsOfThree_openBroadcastAndCloseReturnsAllToMain() throws Exception {
        String email = "breakout-host-" + UUID.randomUUID() + "@example.com";
        ResponseEntity<UserResponse> regResp = restTemplate.postForEntity(
                "/api/auth/register",
                new RegisterRequest("Host User", email, "Password123!"),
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

        ResponseEntity<MeetingResponse> createResp = restTemplate.exchange(
                "/api/meetings",
                HttpMethod.POST,
                new HttpEntity<>(new CreateMeetingRequest("Breakout 6-Peer Test", null, false, null, 30), bearerHeaders(hostAccessToken)),
                MeetingResponse.class
        );
        assertEquals(HttpStatus.CREATED, createResp.getStatusCode());
        createdMeetingCode = createResp.getBody().getMeetingCode();

        // 6 participants join main session (host + 5 guests)
        List<JoinMeetingResponse> joins = new ArrayList<>();
        joins.add(joinMeeting(createdMeetingCode, "Host User", hostAccessToken));
        for (int i = 1; i <= 5; i++) {
            joins.add(joinMeeting(createdMeetingCode, "Guest " + i, null));
        }

        List<BlockingQueue<RoomEventResponse>> roomEventQueues = new ArrayList<>();
        List<BlockingQueue<RoomEventResponse>> directActionQueues = new ArrayList<>();
        for (JoinMeetingResponse join : joins) {
            BlockingQueue<RoomEventResponse> roomQ = new LinkedBlockingQueue<>();
            BlockingQueue<RoomEventResponse> directQ = new LinkedBlockingQueue<>();
            roomEventQueues.add(roomQ);
            directActionQueues.add(directQ);

            StompSession session = connectAndSubscribe(join.getJoinToken(), createdMeetingCode, roomQ, directQ);
            openSessions.add(session);
            session.send("/app/room/" + createdMeetingCode + "/join", Map.of());
        }

        // Host creates 2 rooms
        ResponseEntity<BreakoutDtos.StateResponse> created = restTemplate.exchange(
                "/api/meetings/" + createdMeetingCode + "/breakout-rooms",
                HttpMethod.POST,
                new HttpEntity<>(new BreakoutDtos.CreateRequest(2, "manual", List.of("Breakout Room 1", "Breakout Room 2")), bearerHeaders(hostAccessToken)),
                BreakoutDtos.StateResponse.class
        );
        assertEquals(HttpStatus.OK, created.getStatusCode());
        assertNotNull(created.getBody());
        assertEquals(2, created.getBody().getRooms().size());
        Long room1Id = created.getBody().getRooms().get(0).getId();
        Long room2Id = created.getBody().getRooms().get(1).getId();

        // Assign 3 peers each (group 1: peers 0,1,2 -> Room 1; group 2: peers 3,4,5 -> Room 2)
        BreakoutDtos.AssignRequest assignRequest = new BreakoutDtos.AssignRequest();
        assignRequest.setAssignments(List.of(
                new BreakoutDtos.AssignmentItem(joins.get(0).getParticipantId(), room1Id),
                new BreakoutDtos.AssignmentItem(joins.get(1).getParticipantId(), room1Id),
                new BreakoutDtos.AssignmentItem(joins.get(2).getParticipantId(), room1Id),
                new BreakoutDtos.AssignmentItem(joins.get(3).getParticipantId(), room2Id),
                new BreakoutDtos.AssignmentItem(joins.get(4).getParticipantId(), room2Id),
                new BreakoutDtos.AssignmentItem(joins.get(5).getParticipantId(), room2Id)
        ));

        ResponseEntity<BreakoutDtos.StateResponse> assigned = restTemplate.exchange(
                "/api/meetings/" + createdMeetingCode + "/breakout-rooms/assign",
                HttpMethod.POST,
                new HttpEntity<>(assignRequest, bearerHeaders(hostAccessToken)),
                BreakoutDtos.StateResponse.class
        );
        assertEquals(HttpStatus.OK, assigned.getStatusCode());
        assertNotNull(assigned.getBody());
        assertEquals(3, assigned.getBody().getRooms().get(0).getParticipantCount());
        assertEquals(3, assigned.getBody().getRooms().get(1).getParticipantCount());

        // Host opens rooms -> LiveKit rooms created + each peer receives breakout token scoped to their room
        ResponseEntity<BreakoutDtos.StateResponse> opened = restTemplate.exchange(
                "/api/meetings/" + createdMeetingCode + "/breakout-rooms/open",
                HttpMethod.POST,
                new HttpEntity<>(null, bearerHeaders(hostAccessToken)),
                BreakoutDtos.StateResponse.class
        );
        assertEquals(HttpStatus.OK, opened.getStatusCode());
        assertNotNull(opened.getBody());
        assertTrue(opened.getBody().isOpen());
        assertNotNull(opened.getBody().getClosesAt());
        assertNotNull(opened.getBody().getParticipantTokens());
        assertEquals(6, opened.getBody().getParticipantTokens().size());

        String expectedLkRoom1 = createdMeetingCode + "-breakout-1";
        String expectedLkRoom2 = createdMeetingCode + "-breakout-2";
        verify(mockRoomServiceClient).createRoom(expectedLkRoom1);
        verify(mockRoomServiceClient).createRoom(expectedLkRoom2);

        Set<Long> room1MemberIds = new HashSet<>();
        Set<Long> room2MemberIds = new HashSet<>();
        for (int i = 0; i < 6; i++) {
            RoomEventResponse assignedEvent = pollEvent(directActionQueues.get(i), "BREAKOUT_ASSIGNED");
            assertNotNull(assignedEvent, "Participant " + i + " should receive BREAKOUT_ASSIGNED");
            assertNotNull(pollEvent(roomEventQueues.get(i), "BREAKOUT_OPENED"));

            ResponseEntity<BreakoutDtos.StateResponse> stateResp = restTemplate.exchange(
                    "/api/meetings/" + createdMeetingCode + "/breakout-rooms",
                    HttpMethod.GET,
                    new HttpEntity<>(bearerHeaders(joins.get(i).getJoinToken())),
                    BreakoutDtos.StateResponse.class
            );
            assertEquals(HttpStatus.OK, stateResp.getStatusCode());
            BreakoutDtos.StateResponse peerState = stateResp.getBody();
            assertNotNull(peerState);
            assertNotNull(peerState.getMyAssignment());

            String expectedSlug = i < 3 ? expectedLkRoom1 : expectedLkRoom2;
            assertEquals(expectedSlug, peerState.getMyAssignment().getLivekitRoomName());
            assertEquals(LIVEKIT_URL, peerState.getMyAssignment().getLivekitUrl());

            DecodedJWT jwt = JWT.require(Algorithm.HMAC256(LIVEKIT_SECRET.getBytes(StandardCharsets.UTF_8)))
                    .build()
                    .verify(peerState.getMyAssignment().getBreakoutToken());
            Map<String, Object> videoGrant = jwt.getClaim("video").asMap();
            assertEquals(expectedSlug, videoGrant.get("room"));
            assertEquals(Boolean.TRUE, videoGrant.get("canPublish"));
            assertEquals(Boolean.TRUE, videoGrant.get("canSubscribe"));
            assertEquals(String.valueOf(joins.get(i).getParticipantId()), jwt.getSubject());

            if (i < 3) {
                room1MemberIds.add(joins.get(i).getParticipantId());
            } else {
                room2MemberIds.add(joins.get(i).getParticipantId());
            }
        }

        // Verify Room 1 and Room 2 roommate rosters match exact 3-per-room split with zero cross-leakage
        List<Long> apiRoom1Ids = opened.getBody().getRooms().get(0).getParticipants().stream()
                .map(BreakoutDtos.AssignedPeerDto::getParticipantId)
                .toList();
        List<Long> apiRoom2Ids = opened.getBody().getRooms().get(1).getParticipants().stream()
                .map(BreakoutDtos.AssignedPeerDto::getParticipantId)
                .toList();
        assertEquals(3, apiRoom1Ids.size());
        assertEquals(3, apiRoom2Ids.size());
        assertEquals(room1MemberIds, new HashSet<>(apiRoom1Ids));
        assertEquals(room2MemberIds, new HashSet<>(apiRoom2Ids));
        assertTrue(apiRoom1Ids.stream().noneMatch(apiRoom2Ids::contains));

        // Host broadcasts message across all breakout rooms via LiveKit DataChannel + STOMP
        ResponseEntity<Void> broadcastResp = restTemplate.exchange(
                "/api/meetings/" + createdMeetingCode + "/breakout-rooms/broadcast",
                HttpMethod.POST,
                new HttpEntity<>(new BreakoutDtos.BroadcastRequest("Please wrap up in 1 minute"), bearerHeaders(hostAccessToken)),
                Void.class
        );
        assertEquals(HttpStatus.OK, broadcastResp.getStatusCode());
        verify(mockRoomServiceClient).sendData(eq(expectedLkRoom1), any(byte[].class), eq(LivekitModels.DataPacket.Kind.RELIABLE));
        verify(mockRoomServiceClient).sendData(eq(expectedLkRoom2), any(byte[].class), eq(LivekitModels.DataPacket.Kind.RELIABLE));
        for (int i = 0; i < 6; i++) {
            assertNotNull(pollEvent(roomEventQueues.get(i), "BREAKOUT_BROADCAST"));
        }

        // Host closes breakout rooms -> LiveKit rooms deleted + all 6 return to Main Session
        ResponseEntity<BreakoutDtos.StateResponse> closedResp = restTemplate.exchange(
                "/api/meetings/" + createdMeetingCode + "/breakout-rooms/close",
                HttpMethod.POST,
                new HttpEntity<>(null, bearerHeaders(hostAccessToken)),
                BreakoutDtos.StateResponse.class
        );
        assertEquals(HttpStatus.OK, closedResp.getStatusCode());
        assertNotNull(closedResp.getBody());
        assertFalse(closedResp.getBody().isOpen());
        assertEquals(BreakoutRoom.Status.CLOSED, closedResp.getBody().getRooms().get(0).getStatus());
        assertNotNull(closedResp.getBody().getRooms().get(0).getClosedAt());
        verify(mockRoomServiceClient).deleteRoom(expectedLkRoom1);
        verify(mockRoomServiceClient).deleteRoom(expectedLkRoom2);

        for (int i = 0; i < 6; i++) {
            assertNotNull(pollEvent(roomEventQueues.get(i), "BREAKOUT_CLOSED"));
            ResponseEntity<BreakoutDtos.StateResponse> postCloseState = restTemplate.exchange(
                    "/api/meetings/" + createdMeetingCode + "/breakout-rooms",
                    HttpMethod.GET,
                    new HttpEntity<>(bearerHeaders(joins.get(i).getJoinToken())),
                    BreakoutDtos.StateResponse.class
            );
            assertEquals(HttpStatus.OK, postCloseState.getStatusCode());
            assertNotNull(postCloseState.getBody());
            assertFalse(postCloseState.getBody().isOpen());
            assertNull(postCloseState.getBody().getMyAssignment());
        }

        // Verify STOMP /app/room/{code}/breakout OPEN -> BROADCAST -> CLOSE flow
        StompSession hostSession = openSessions.get(0);
        hostSession.send("/app/room/" + createdMeetingCode + "/breakout",
                new BreakoutActionRequest(BreakoutActionRequest.ActionType.OPEN, null, 10));
        assertNotNull(pollEvent(roomEventQueues.get(1), "BREAKOUT_OPENED"));

        hostSession.send("/app/room/" + createdMeetingCode + "/breakout",
                new BreakoutActionRequest(BreakoutActionRequest.ActionType.BROADCAST, "STOMP broadcast check", null));
        assertNotNull(pollEvent(roomEventQueues.get(1), "BREAKOUT_BROADCAST"));

        hostSession.send("/app/room/" + createdMeetingCode + "/breakout",
                new BreakoutActionRequest(BreakoutActionRequest.ActionType.CLOSE, null, null));
        assertNotNull(pollEvent(roomEventQueues.get(1), "BREAKOUT_CLOSED"));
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

    private StompSession connectAndSubscribe(
            String joinToken,
            String meetingCode,
            BlockingQueue<RoomEventResponse> roomEventQueue,
            BlockingQueue<RoomEventResponse> directActionQueue) throws Exception {
        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("Authorization", "Bearer " + joinToken);
        String wsUrl = "ws://localhost:" + port + "/ws";
        StompSession session = stompClient
                .connectAsync(wsUrl, new WebSocketHttpHeaders(), connectHeaders, new StompSessionHandlerAdapter() {})
                .get(5, TimeUnit.SECONDS);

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

        session.subscribe("/user/queue/host-action", new StompFrameHandler() {
            @Override
            public @NonNull Type getPayloadType(@NonNull StompHeaders headers) {
                return RoomEventResponse.class;
            }

            @Override
            public void handleFrame(@NonNull StompHeaders headers, Object payload) {
                if (payload instanceof RoomEventResponse event) {
                    directActionQueue.offer(event);
                }
            }
        });

        return session;
    }

    private RoomEventResponse pollEvent(BlockingQueue<RoomEventResponse> queue, String expectedType)
            throws InterruptedException {
        long deadline = System.currentTimeMillis() + 5000L;
        while (System.currentTimeMillis() < deadline) {
            RoomEventResponse event = queue.poll(300, TimeUnit.MILLISECONDS);
            if (event != null && expectedType.equals(event.getType())) {
                return event;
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
