package com.zoomclone.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.zoomclone.dto.AuthResponse;
import com.zoomclone.dto.BreakoutDtos;
import com.zoomclone.dto.ChatMessageRequest;
import com.zoomclone.dto.ChatMessageResponse;
import com.zoomclone.dto.CreateMeetingRequest;
import com.zoomclone.dto.HostActionRequest;
import com.zoomclone.dto.JoinMeetingRequest;
import com.zoomclone.dto.JoinMeetingResponse;
import com.zoomclone.dto.LoginRequest;
import com.zoomclone.dto.MeetingResponse;
import com.zoomclone.dto.PollDtos;
import com.zoomclone.dto.RaiseHandRequest;
import com.zoomclone.dto.RecordingResponse;
import com.zoomclone.dto.RegisterRequest;
import com.zoomclone.dto.RoomEventResponse;
import com.zoomclone.dto.RoomParticipantDto;
import com.zoomclone.dto.UserResponse;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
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
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;
import org.springframework.web.socket.sockjs.client.SockJsClient;
import org.springframework.web.socket.sockjs.client.WebSocketTransport;

import java.lang.reflect.Type;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("dev")
@TestPropertySource(properties = {
        "app.recording.storage-dir=${java.io.tmpdir}/zoomclone-test-recordings"
})
class Step7And8FeaturesIT {

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    private final List<StompSession> openSessions = new ArrayList<>();
    private WebSocketStompClient stompClient;
    private Long hostUserId;
    private String meetingCode;

    @BeforeEach
    void setUp() {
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
            Thread.sleep(150);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        if (meetingCode != null) {
            List<Long> ids = jdbcTemplate.queryForList("SELECT id FROM meetings WHERE meeting_code = ?", Long.class, meetingCode);
            for (Long id : ids) {
                jdbcTemplate.update("DELETE FROM meetings WHERE id = ?", id);
            }
        }
        if (hostUserId != null) {
            jdbcTemplate.update("DELETE FROM refresh_tokens WHERE user_id = ?", hostUserId);
            jdbcTemplate.update("DELETE FROM users WHERE id = ?", hostUserId);
        }
    }

    @Test
    void chatHistory_lowerAllHands_recording_breakoutRooms_andPolls_workEndToEnd() throws Exception {
        String email = "step78host-" + UUID.randomUUID() + "@example.com";
        ResponseEntity<UserResponse> regResp = restTemplate.postForEntity(
                "/api/auth/register",
                new RegisterRequest("Step78 Host", email, "Password123!"),
                UserResponse.class
        );
        assertEquals(HttpStatus.CREATED, regResp.getStatusCode());
        hostUserId = regResp.getBody().getId();

        ResponseEntity<AuthResponse> loginResp = restTemplate.postForEntity(
                "/api/auth/login",
                new LoginRequest(email, "Password123!"),
                AuthResponse.class
        );
        String hostAccessToken = loginResp.getBody().getAccessToken();

        ResponseEntity<MeetingResponse> createResp = restTemplate.exchange(
                "/api/meetings",
                HttpMethod.POST,
                new HttpEntity<>(new CreateMeetingRequest("Step 7-8 Meeting", null, false, null, 60), bearerHeaders(hostAccessToken)),
                MeetingResponse.class
        );
        assertEquals(HttpStatus.CREATED, createResp.getStatusCode());
        meetingCode = createResp.getBody().getMeetingCode();

        // Host + Guest join
        JoinMeetingResponse hostJoin = restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/join",
                HttpMethod.POST,
                new HttpEntity<>(new JoinMeetingRequest(null, null), bearerHeaders(hostAccessToken)),
                JoinMeetingResponse.class
        ).getBody();
        JoinMeetingResponse guestJoin = restTemplate.postForEntity(
                "/api/meetings/" + meetingCode + "/join",
                new JoinMeetingRequest("Guest One", null),
                JoinMeetingResponse.class
        ).getBody();
        assertNotNull(hostJoin);
        assertNotNull(guestJoin);

        BlockingQueue<List<RoomParticipantDto>> hostParticipantsQueue = new LinkedBlockingQueue<>();
        BlockingQueue<RoomEventResponse> guestEventQueue = new LinkedBlockingQueue<>();

        StompSession hostSession = connectStomp(hostJoin.getJoinToken(), hostParticipantsQueue, null);
        StompSession guestSession = connectStomp(guestJoin.getJoinToken(), null, guestEventQueue);
        openSessions.add(hostSession);
        openSessions.add(guestSession);

        hostSession.send("/app/room/" + meetingCode + "/join", "");
        guestSession.send("/app/room/" + meetingCode + "/join", "");
        Thread.sleep(200);

        // 1. Send group chat + DM, then verify GET /api/meetings/{code}/chat?since=timestamp
        Instant beforeChat = Instant.now().minusSeconds(2);
        hostSession.send("/app/room/" + meetingCode + "/chat", new ChatMessageRequest("Hello group", null));
        hostSession.send("/app/room/" + meetingCode + "/chat", new ChatMessageRequest("Private hi", guestJoin.getParticipantId()));

        ResponseEntity<List<ChatMessageResponse>> guestHistory = null;
        long historyDeadline = System.currentTimeMillis() + 3000L;
        while (System.currentTimeMillis() < historyDeadline) {
            guestHistory = restTemplate.exchange(
                    "/api/meetings/" + meetingCode + "/chat?since=" + beforeChat.toString(),
                    HttpMethod.GET,
                    new HttpEntity<>(null, bearerHeaders(guestJoin.getJoinToken())),
                    new ParameterizedTypeReference<>() {}
            );
            if (guestHistory.getBody() != null && guestHistory.getBody().size() >= 2) {
                break;
            }
            Thread.sleep(100);
        }
        assertNotNull(guestHistory);
        assertEquals(HttpStatus.OK, guestHistory.getStatusCode());
        assertEquals(2, guestHistory.getBody().size());
        List<String> contents = guestHistory.getBody().stream().map(ChatMessageResponse::getContent).toList();
        assertTrue(contents.contains("Hello group"));
        assertTrue(contents.contains("Private hi"));

        // 2. Guest raises hand; Host executes LOWER_ALL_HANDS
        guestSession.send("/app/room/" + meetingCode + "/raise-hand", new RaiseHandRequest(true));
        RoomEventResponse raisedEvent = pollEvent(guestEventQueue, "RAISE_HAND");
        assertNotNull(raisedEvent);
        assertTrue(Boolean.TRUE.equals(raisedEvent.getHandRaised()));

        hostSession.send("/app/room/" + meetingCode + "/host-action",
                new HostActionRequest(HostActionRequest.ActionType.LOWER_ALL_HANDS, null, null));
        RoomEventResponse loweredEvent = pollEvent(guestEventQueue, "LOWER_ALL_HANDS");
        assertNotNull(loweredEvent);
        assertFalse(Boolean.TRUE.equals(loweredEvent.getHandRaised()));

        // 3. Host Recording: guest rejected (401), host starts + uploads media on stop, lists/downloads from dashboard
        ResponseEntity<String> guestRecAttempt = restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/recording/start",
                HttpMethod.POST,
                new HttpEntity<>(null, bearerHeaders(guestJoin.getJoinToken())),
                String.class
        );
        assertEquals(HttpStatus.UNAUTHORIZED, guestRecAttempt.getStatusCode());

        ResponseEntity<RecordingResponse> startRec = restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/recording/start",
                HttpMethod.POST,
                new HttpEntity<>(null, bearerHeaders(hostAccessToken)),
                RecordingResponse.class
        );
        assertEquals(HttpStatus.OK, startRec.getStatusCode());
        assertNotNull(pollEvent(guestEventQueue, "RECORDING_STARTED"));

        byte[] dummyWebm = "WEBM-TEST-DATA".getBytes(StandardCharsets.UTF_8);
        MultiValueMap<String, Object> multipart = new LinkedMultiValueMap<>();
        multipart.add("file", new ByteArrayResource(dummyWebm) {
            @Override
            public String getFilename() {
                return "capture.webm";
            }
        });
        HttpHeaders multipartHeaders = bearerHeaders(hostAccessToken);
        multipartHeaders.setContentType(MediaType.MULTIPART_FORM_DATA);
        ResponseEntity<RecordingResponse> stopRec = restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/recording/stop",
                HttpMethod.POST,
                new HttpEntity<>(multipart, multipartHeaders),
                RecordingResponse.class
        );
        assertEquals(HttpStatus.OK, stopRec.getStatusCode());
        Long recordingId = stopRec.getBody().getId();
        assertNotNull(pollEvent(guestEventQueue, "RECORDING_STOPPED"));

        ResponseEntity<List<RecordingResponse>> myRecs = restTemplate.exchange(
                "/api/recordings/mine",
                HttpMethod.GET,
                new HttpEntity<>(null, bearerHeaders(hostAccessToken)),
                new ParameterizedTypeReference<>() {}
        );
        assertEquals(HttpStatus.OK, myRecs.getStatusCode());
        assertTrue(myRecs.getBody().stream().anyMatch(r -> r.getId().equals(recordingId)));

        ResponseEntity<byte[]> downloadResp = restTemplate.getForEntity(
                "/api/recordings/" + recordingId + "/media?download=true&token=" + hostAccessToken,
                byte[].class
        );
        assertEquals(HttpStatus.OK, downloadResp.getStatusCode());
        assertArrayEquals(dummyWebm, downloadResp.getBody());

        HttpHeaders rangeHeaders = new HttpHeaders();
        rangeHeaders.add(HttpHeaders.RANGE, "bytes=0-3");
        ResponseEntity<byte[]> rangeResp = restTemplate.exchange(
                "/api/recordings/" + recordingId + "/media?token=" + hostAccessToken,
                HttpMethod.GET,
                new HttpEntity<>(null, rangeHeaders),
                byte[].class
        );
        assertEquals(HttpStatus.PARTIAL_CONTENT, rangeResp.getStatusCode());
        assertArrayEquals("WEBM".getBytes(StandardCharsets.UTF_8), rangeResp.getBody());

        // 4. Breakout Rooms (enforce max 50, create auto, open, broadcast, join by host, close)
        ResponseEntity<String> overLimitResp = restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/breakout-rooms",
                HttpMethod.POST,
                new HttpEntity<>(new BreakoutDtos.CreateRequest(51, "auto", null), bearerHeaders(hostAccessToken)),
                String.class
        );
        assertEquals(HttpStatus.BAD_REQUEST, overLimitResp.getStatusCode());

        ResponseEntity<BreakoutDtos.StateResponse> createdBreakouts = restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/breakout-rooms",
                HttpMethod.POST,
                new HttpEntity<>(new BreakoutDtos.CreateRequest(2, "auto", List.of("Alpha", "Beta")), bearerHeaders(hostAccessToken)),
                BreakoutDtos.StateResponse.class
        );
        assertEquals(HttpStatus.OK, createdBreakouts.getStatusCode());
        assertEquals(2, createdBreakouts.getBody().getRooms().size());
        Long roomAlphaId = createdBreakouts.getBody().getRooms().get(0).getId();

        restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/breakout-rooms/open",
                HttpMethod.POST,
                new HttpEntity<>(null, bearerHeaders(hostAccessToken)),
                BreakoutDtos.StateResponse.class
        );
        assertNotNull(pollEvent(guestEventQueue, "BREAKOUT_OPENED"));

        restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/breakout-rooms/broadcast",
                HttpMethod.POST,
                new HttpEntity<>(new BreakoutDtos.BroadcastRequest("2 minutes remaining"), bearerHeaders(hostAccessToken)),
                Void.class
        );
        assertNotNull(pollEvent(guestEventQueue, "BREAKOUT_BROADCAST"));

        ResponseEntity<BreakoutDtos.StateResponse> hostJoinedRoom = restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/breakout-rooms/" + roomAlphaId + "/join",
                HttpMethod.POST,
                new HttpEntity<>(null, bearerHeaders(hostAccessToken)),
                BreakoutDtos.StateResponse.class
        );
        assertEquals(HttpStatus.OK, hostJoinedRoom.getStatusCode());

        restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/breakout-rooms/close",
                HttpMethod.POST,
                new HttpEntity<>(null, bearerHeaders(hostAccessToken)),
                BreakoutDtos.StateResponse.class
        );
        assertNotNull(pollEvent(guestEventQueue, "BREAKOUT_CLOSED"));

        // 5. Polls (create multiple choice, launch, guest votes, host sees live result, end & CSV export)
        ResponseEntity<PollDtos.PollDto> createdPoll = restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/polls",
                HttpMethod.POST,
                new HttpEntity<>(new PollDtos.CreateRequest("Topics to cover?", true, true, List.of("Backend", "Frontend", "Tests")), bearerHeaders(hostAccessToken)),
                PollDtos.PollDto.class
        );
        assertEquals(HttpStatus.OK, createdPoll.getStatusCode());
        Long pollId = createdPoll.getBody().getId();
        assertNotNull(pollEvent(guestEventQueue, "POLL_LAUNCHED"));

        List<Long> selectedOptions = List.of(
                createdPoll.getBody().getOptions().get(0).getId(),
                createdPoll.getBody().getOptions().get(2).getId()
        );
        ResponseEntity<PollDtos.PollDto> voteResp = restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/polls/" + pollId + "/vote",
                HttpMethod.POST,
                new HttpEntity<>(new PollDtos.VoteRequest(selectedOptions), bearerHeaders(guestJoin.getJoinToken())),
                PollDtos.PollDto.class
        );
        assertEquals(HttpStatus.OK, voteResp.getStatusCode());
        assertEquals(1, voteResp.getBody().getTotalVoters());
        assertNotNull(pollEvent(guestEventQueue, "POLL_UPDATED"));

        restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/polls/" + pollId + "/end",
                HttpMethod.POST,
                new HttpEntity<>(null, bearerHeaders(hostAccessToken)),
                PollDtos.PollDto.class
        );
        assertNotNull(pollEvent(guestEventQueue, "POLL_ENDED"));

        ResponseEntity<String> csvResp = restTemplate.exchange(
                "/api/meetings/" + meetingCode + "/polls/" + pollId + "/export",
                HttpMethod.GET,
                new HttpEntity<>(null, bearerHeaders(hostAccessToken)),
                String.class
        );
        assertEquals(HttpStatus.OK, csvResp.getStatusCode());
        assertTrue(csvResp.getBody().contains("Topics to cover?"));
        assertTrue(csvResp.getBody().contains("Backend"));
    }

    private StompSession connectStomp(
            String joinToken,
            BlockingQueue<List<RoomParticipantDto>> participantsQueue,
            BlockingQueue<RoomEventResponse> roomEventQueue) throws Exception {
        StompHeaders headers = new StompHeaders();
        headers.add("Authorization", "Bearer " + joinToken);
        StompSession session = stompClient
                .connectAsync("ws://localhost:" + port + "/ws", new WebSocketHttpHeaders(), headers, new StompSessionHandlerAdapter() {})
                .get(5, TimeUnit.SECONDS);

        if (participantsQueue != null) {
            session.subscribe("/topic/room/" + meetingCode + "/participants", new StompFrameHandler() {
                @Override
                public @NonNull Type getPayloadType(@NonNull StompHeaders headers) {
                    return RoomParticipantDto[].class;
                }

                @Override
                public void handleFrame(@NonNull StompHeaders headers, Object payload) {
                    if (payload instanceof RoomParticipantDto[] arr) {
                        participantsQueue.offer(Arrays.asList(arr));
                    }
                }
            });
        }

        if (roomEventQueue != null) {
            session.subscribe("/topic/room/" + meetingCode, new StompFrameHandler() {
                @Override
                public @NonNull Type getPayloadType(@NonNull StompHeaders headers) {
                    return RoomEventResponse.class;
                }

                @Override
                public void handleFrame(@NonNull StompHeaders headers, Object payload) {
                    if (payload instanceof RoomEventResponse ev) {
                        roomEventQueue.offer(ev);
                    }
                }
            });
        }
        return session;
    }

    private static RoomEventResponse pollEvent(BlockingQueue<RoomEventResponse> queue, String type) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 5000;
        while (System.currentTimeMillis() < deadline) {
            RoomEventResponse ev = queue.poll(300, TimeUnit.MILLISECONDS);
            if (ev != null && type.equals(ev.getType())) {
                return ev;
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
