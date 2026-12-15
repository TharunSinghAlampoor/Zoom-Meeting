package com.zoomclone.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.zoomclone.dto.AuthResponse;
import com.zoomclone.dto.CreateMeetingRequest;
import com.zoomclone.dto.JoinMeetingRequest;
import com.zoomclone.dto.JoinMeetingResponse;
import com.zoomclone.dto.LoginRequest;
import com.zoomclone.dto.MeetingResponse;
import com.zoomclone.dto.ReactionRequest;
import com.zoomclone.dto.RegisterRequest;
import com.zoomclone.dto.RoomEventResponse;
import com.zoomclone.dto.SignalMessage;
import com.zoomclone.dto.UserResponse;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.repository.MeetingParticipantRepository;
import com.zoomclone.repository.MeetingRepository;
import com.zoomclone.repository.UserRepository;
import com.zoomclone.service.SignalingService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.lang.NonNull;
import org.springframework.messaging.converter.MappingJackson2MessageConverter;
import org.springframework.messaging.simp.stomp.StompFrameHandler;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;
import org.springframework.web.socket.sockjs.client.SockJsClient;
import org.springframework.web.socket.sockjs.client.WebSocketTransport;

import java.lang.reflect.Type;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("dev")
class WebSocketIntegrationTest {

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private MeetingRepository meetingRepository;

    @Autowired
    private MeetingParticipantRepository participantRepository;

    @Autowired
    private SignalingService signalingService;

    @Autowired
    private UserRepository userRepository;

    private Long createdMeetingId;
    private Long createdHostUserId;

    @AfterEach
    void cleanup() {
        if (createdMeetingId != null) {
            meetingRepository.deleteById(createdMeetingId);
        }
        if (createdHostUserId != null) {
            userRepository.deleteById(createdHostUserId);
        }
    }

    @Test
    void twoUsersConnectAndRelayOfferOverStomp() throws Exception {
        String email = "ws-host-" + UUID.randomUUID() + "@example.com";
        ResponseEntity<UserResponse> registerRes = restTemplate.postForEntity(
                "/api/auth/register",
                new RegisterRequest("WS Host", email, "password123"),
                UserResponse.class);
        assertThat(registerRes.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        UserResponse registeredUser = registerRes.getBody();
        assertThat(registeredUser).isNotNull();
        createdHostUserId = registeredUser.getId();

        ResponseEntity<AuthResponse> loginRes = restTemplate.postForEntity(
                "/api/auth/login",
                new LoginRequest(email, "password123"),
                AuthResponse.class);
        assertThat(loginRes.getStatusCode()).isEqualTo(HttpStatus.OK);
        AuthResponse auth = loginRes.getBody();
        assertThat(auth).isNotNull();

        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(auth.getAccessToken());
        headers.setContentType(MediaType.APPLICATION_JSON);

        ResponseEntity<MeetingResponse> createRes = restTemplate.postForEntity(
                "/api/meetings",
                new HttpEntity<>(new CreateMeetingRequest("WS Signaling Room", null, false, null, 30), headers),
                MeetingResponse.class);
        assertThat(createRes.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        MeetingResponse meeting = createRes.getBody();
        assertThat(meeting).isNotNull();
        createdMeetingId = meeting.getId();
        String code = meeting.getMeetingCode();

        // Host joins to get a join token
        ResponseEntity<JoinMeetingResponse> hostJoinRes = restTemplate.postForEntity(
                "/api/meetings/" + code + "/join",
                new HttpEntity<>(new JoinMeetingRequest(null, null), headers),
                JoinMeetingResponse.class);
        assertThat(hostJoinRes.getStatusCode()).isEqualTo(HttpStatus.OK);
        JoinMeetingResponse hostJoin = hostJoinRes.getBody();
        assertThat(hostJoin).isNotNull();

        // Guest joins to get a join token
        ResponseEntity<JoinMeetingResponse> guestJoinRes = restTemplate.postForEntity(
                "/api/meetings/" + code + "/join",
                new JoinMeetingRequest("WS Guest", null),
                JoinMeetingResponse.class);
        assertThat(guestJoinRes.getStatusCode()).isEqualTo(HttpStatus.OK);
        JoinMeetingResponse guestJoin = guestJoinRes.getBody();
        assertThat(guestJoin).isNotNull();

        WebSocketStompClient stompClient = createStompClient();
        String wsUrl = "http://localhost:" + port + "/ws";

        StompSession hostSession = connectSession(stompClient, wsUrl, hostJoin.getJoinToken());
        StompSession guestSession = connectSession(stompClient, wsUrl, guestJoin.getJoinToken());

        try {
            CompletableFuture<SignalMessage> receivedOffer = new CompletableFuture<>();
            CompletableFuture<JsonNode> guestParticipantsJoined = new CompletableFuture<>();
            CompletableFuture<RoomEventResponse> receivedReaction = new CompletableFuture<>();

            hostSession.subscribe("/topic/room/" + code, new StompFrameHandler() {
                @Override
                @NonNull
                public Type getPayloadType(@NonNull StompHeaders headers) {
                    return RoomEventResponse.class;
                }

                @Override
                public void handleFrame(@NonNull StompHeaders headers, Object payload) {
                    RoomEventResponse event = (RoomEventResponse) payload;
                    if ("REACTION".equals(event.getType())) {
                        receivedReaction.complete(event);
                    }
                }
            });

            guestSession.subscribe("/user/queue/signal", new StompFrameHandler() {
                @Override
                @NonNull
                public Type getPayloadType(@NonNull StompHeaders headers) {
                    return SignalMessage.class;
                }

                @Override
                public void handleFrame(@NonNull StompHeaders headers, Object payload) {
                    receivedOffer.complete((SignalMessage) payload);
                }
            });

            guestSession.subscribe("/topic/room/" + code + "/participants", new StompFrameHandler() {
                @Override
                @NonNull
                public Type getPayloadType(@NonNull StompHeaders headers) {
                    return JsonNode.class;
                }

                @Override
                public void handleFrame(@NonNull StompHeaders headers, Object payload) {
                    JsonNode node = (JsonNode) payload;
                    if (node.isArray() && node.size() == 2) {
                        guestParticipantsJoined.complete(node);
                    }
                }
            });

            hostSession.send("/app/room/" + code + "/join", "");
            guestSession.send("/app/room/" + code + "/join", "");

            JsonNode bothParticipants = guestParticipantsJoined.get(5, TimeUnit.SECONDS);
            assertThat(bothParticipants).hasSize(2);

            guestSession.send("/app/room/" + code + "/reaction", new ReactionRequest("👍"));
            RoomEventResponse reactionEvent = receivedReaction.get(5, TimeUnit.SECONDS);
            assertThat(reactionEvent.getType()).isEqualTo("REACTION");
            assertThat(reactionEvent.getParticipantId()).isEqualTo(guestJoin.getParticipantId());
            assertThat(reactionEvent.getDisplayName()).isEqualTo("WS Guest");
            assertThat(reactionEvent.getEmoji()).isEqualTo("👍");

            ObjectNode offerData = objectMapper.createObjectNode();
            offerData.put("type", "offer");
            offerData.put("sdp", "v=0\r\no=- 12345 2 IN IP4 127.0.0.1\r\n");

            SignalMessage offerMessage = SignalMessage.builder()
                    .type("offer")
                    .targetId(guestJoin.getParticipantId())
                    .data(offerData)
                    .build();

            hostSession.send("/app/room/" + code + "/signal", offerMessage);

            SignalMessage delivered = receivedOffer.get(5, TimeUnit.SECONDS);
            assertThat(delivered.getType()).isEqualTo("offer");
            assertThat(delivered.getFromId()).isEqualTo(hostJoin.getParticipantId());
            assertThat(delivered.getTargetId()).isEqualTo(guestJoin.getParticipantId());
            assertThat(delivered.getData().get("sdp").asText()).contains("v=0");

            // Simulate transient guest disconnect -> LEFT in DB -> reconnect with same joinToken
            CompletableFuture<JsonNode> guestRejoinedBoth = new CompletableFuture<>();
            guestSession.disconnect();
            long leftDeadline = System.currentTimeMillis() + 3000;
            while (System.currentTimeMillis() < leftDeadline) {
                boolean guestMarkedLeft = participantRepository.findById(guestJoin.getParticipantId())
                        .map(p -> p.getStatus() == MeetingParticipant.Status.LEFT)
                        .orElse(false);
                if (guestMarkedLeft) {
                    break;
                }
                Thread.sleep(25);
            }
            assertThat(participantRepository.findById(guestJoin.getParticipantId())
                    .orElseThrow().getStatus()).isEqualTo(MeetingParticipant.Status.LEFT);

            guestSession = connectSession(stompClient, wsUrl, guestJoin.getJoinToken());
            guestSession.subscribe("/topic/room/" + code + "/participants", new StompFrameHandler() {
                @Override
                @NonNull
                public Type getPayloadType(@NonNull StompHeaders headers) {
                    return JsonNode.class;
                }

                @Override
                public void handleFrame(@NonNull StompHeaders headers, Object payload) {
                    JsonNode node = (JsonNode) payload;
                    if (node.isArray() && node.size() == 2) {
                        guestRejoinedBoth.complete(node);
                    }
                }
            });
            guestSession.send("/app/room/" + code + "/join", "");
            assertThat(guestRejoinedBoth.get(5, TimeUnit.SECONDS)).hasSize(2);
            long admitDeadline = System.currentTimeMillis() + 3000;
            while (System.currentTimeMillis() < admitDeadline) {
                boolean readmitted = participantRepository.findById(guestJoin.getParticipantId())
                        .map(p -> p.getStatus() == MeetingParticipant.Status.ADMITTED)
                        .orElse(false);
                if (readmitted) {
                    break;
                }
                Thread.sleep(25);
            }
            assertThat(participantRepository.findById(guestJoin.getParticipantId())
                    .orElseThrow().getStatus()).isEqualTo(MeetingParticipant.Status.ADMITTED);
        } finally {
            hostSession.disconnect();
            guestSession.disconnect();
            long deadline = System.currentTimeMillis() + 3000;
            while (System.currentTimeMillis() < deadline) {
                boolean roomEmpty = signalingService.getRoom(code).isEmpty();
                boolean guestLeft = participantRepository.findById(guestJoin.getParticipantId())
                        .map(p -> p.getStatus() == MeetingParticipant.Status.LEFT)
                        .orElse(false);
                boolean hostLeft = participantRepository.findById(hostJoin.getParticipantId())
                        .map(p -> p.getStatus() == MeetingParticipant.Status.LEFT)
                        .orElse(false);
                if (roomEmpty && guestLeft && hostLeft) {
                    break;
                }
                Thread.sleep(25);
            }
            stompClient.stop();
        }
    }

    @Test
    void connect_withInvalidToken_isRejected() {
        WebSocketStompClient stompClient = createStompClient();
        String wsUrl = "http://localhost:" + port + "/ws";
        try {
            assertThatThrownBy(() -> connectSession(stompClient, wsUrl, "invalid.jwt.token"))
                    .isInstanceOf(Exception.class);
        } finally {
            stompClient.stop();
        }
    }

    private WebSocketStompClient createStompClient() {
        SockJsClient sockJsClient = new SockJsClient(
                List.of(new WebSocketTransport(new StandardWebSocketClient())));
        WebSocketStompClient stompClient = new WebSocketStompClient(sockJsClient);
        MappingJackson2MessageConverter converter = new MappingJackson2MessageConverter();
        converter.setObjectMapper(objectMapper);
        stompClient.setMessageConverter(converter);
        return stompClient;
    }

    private StompSession connectSession(WebSocketStompClient stompClient, String wsUrl, String token)
            throws Exception {
        WebSocketHttpHeaders handshakeHeaders = new WebSocketHttpHeaders();
        handshakeHeaders.setOrigin("http://localhost:3000");

        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("Authorization", "Bearer " + token);

        return stompClient.connectAsync(
                        wsUrl,
                        handshakeHeaders,
                        connectHeaders,
                        new StompSessionHandlerAdapter() {})
                .get(5, TimeUnit.SECONDS);
    }
}
