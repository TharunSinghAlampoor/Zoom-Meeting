package com.zoomclone.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.zoomclone.dto.AuthResponse;
import com.zoomclone.dto.CreateMeetingRequest;
import com.zoomclone.dto.JoinMeetingRequest;
import com.zoomclone.dto.JoinMeetingResponse;
import com.zoomclone.dto.LoginRequest;
import com.zoomclone.dto.MeetingResponse;
import com.zoomclone.dto.PollDtos;
import com.zoomclone.dto.RegisterRequest;
import com.zoomclone.dto.RoomEventResponse;
import com.zoomclone.dto.UserResponse;
import com.zoomclone.entity.Poll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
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
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;
import org.springframework.web.socket.sockjs.client.SockJsClient;
import org.springframework.web.socket.sockjs.client.WebSocketTransport;

import java.lang.reflect.Type;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("dev")
class PollIntegrationTest {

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
    private Long createdHostId;
    private String createdMeetingCode;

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
                        "DELETE FROM poll_votes WHERE poll_id IN (SELECT id FROM polls WHERE meeting_id = ?)",
                        meetingId);
                jdbcTemplate.update(
                        "DELETE FROM poll_options WHERE poll_id IN (SELECT id FROM polls WHERE meeting_id = ?)",
                        meetingId);
                jdbcTemplate.update("DELETE FROM polls WHERE meeting_id = ?", meetingId);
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
    void fullPollLifecycle_createLaunchThreeVotesDuplicateRejectEndShareAndResultsMatch() throws Exception {
        String email = "poll-host-" + UUID.randomUUID() + "@example.com";
        ResponseEntity<UserResponse> regResp = restTemplate.postForEntity(
                "/api/auth/register",
                new RegisterRequest("Poll Host", email, "Password123!"),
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

        ResponseEntity<MeetingResponse> createMeetingResp = restTemplate.exchange(
                "/api/meetings",
                HttpMethod.POST,
                new HttpEntity<>(new CreateMeetingRequest("Polls Step 8c Test", null, false, null, 30), bearerHeaders(hostAccessToken)),
                MeetingResponse.class
        );
        assertEquals(HttpStatus.CREATED, createMeetingResp.getStatusCode());
        createdMeetingCode = createMeetingResp.getBody().getMeetingCode();

        joinMeeting(createdMeetingCode, "Poll Host", hostAccessToken);
        JoinMeetingResponse voter1 = joinMeeting(createdMeetingCode, "Voter One", null);
        JoinMeetingResponse voter2 = joinMeeting(createdMeetingCode, "Voter Two", null);
        JoinMeetingResponse voter3 = joinMeeting(createdMeetingCode, "Voter Three", null);

        BlockingQueue<RoomEventResponse> pollTopicQueue = new LinkedBlockingQueue<>();
        StompSession guestSession = connectAndSubscribeToPollTopic(voter1.getJoinToken(), createdMeetingCode, pollTopicQueue);
        openSessions.add(guestSession);
        guestSession.send("/app/room/" + createdMeetingCode + "/join", Map.of());

        // Host creates a DRAFT poll with SINGLE_CHOICE type and 3 options
        PollDtos.CreateRequest createReq = new PollDtos.CreateRequest();
        createReq.setQuestion("Favorite backend stack?");
        createReq.setType(Poll.Type.SINGLE_CHOICE);
        createReq.setLaunchImmediately(false);
        createReq.setOptions(List.of("Spring Boot", "Node.js", "Go"));

        ResponseEntity<PollDtos.PollDto> createdResp = restTemplate.exchange(
                "/api/meetings/" + createdMeetingCode + "/polls",
                HttpMethod.POST,
                new HttpEntity<>(createReq, bearerHeaders(hostAccessToken)),
                PollDtos.PollDto.class
        );
        assertEquals(HttpStatus.OK, createdResp.getStatusCode());
        PollDtos.PollDto createdPoll = createdResp.getBody();
        assertNotNull(createdPoll);
        assertEquals(Poll.Status.DRAFT, createdPoll.getStatus());
        Long pollId = createdPoll.getId();
        Long optSpring = createdPoll.getOptions().get(0).getId();
        Long optNode = createdPoll.getOptions().get(1).getId();

        // Host launches poll via /api/polls/{id}/launch
        ResponseEntity<PollDtos.PollDto> launchedResp = restTemplate.exchange(
                "/api/polls/" + pollId + "/launch",
                HttpMethod.POST,
                new HttpEntity<>(null, bearerHeaders(hostAccessToken)),
                PollDtos.PollDto.class
        );
        assertEquals(HttpStatus.OK, launchedResp.getStatusCode());
        assertEquals(Poll.Status.LAUNCHED, launchedResp.getBody().getStatus());
        assertNotNull(launchedResp.getBody().getLaunchedAt());
        assertNotNull(pollTopicEvent(pollTopicQueue, "poll_launched"));

        // 3 participants vote via /api/polls/{id}/vote with {optionId}
        PollDtos.VoteRequest voteOpt0 = new PollDtos.VoteRequest();
        voteOpt0.setOptionId(optSpring);
        PollDtos.VoteRequest voteOpt1 = new PollDtos.VoteRequest();
        voteOpt1.setOptionId(optNode);

        assertEquals(HttpStatus.OK, restTemplate.exchange(
                "/api/polls/" + pollId + "/vote",
                HttpMethod.POST,
                new HttpEntity<>(voteOpt0, bearerHeaders(voter1.getJoinToken())),
                PollDtos.PollDto.class
        ).getStatusCode());
        assertNotNull(pollTopicEvent(pollTopicQueue, "poll_update"));

        // Duplicate identical vote from Voter One must be rejected (409)
        ResponseEntity<String> duplicateResp = restTemplate.exchange(
                "/api/polls/" + pollId + "/vote",
                HttpMethod.POST,
                new HttpEntity<>(voteOpt0, bearerHeaders(voter1.getJoinToken())),
                String.class
        );
        assertEquals(HttpStatus.CONFLICT, duplicateResp.getStatusCode());

        assertEquals(HttpStatus.OK, restTemplate.exchange(
                "/api/polls/" + pollId + "/vote",
                HttpMethod.POST,
                new HttpEntity<>(voteOpt0, bearerHeaders(voter2.getJoinToken())),
                PollDtos.PollDto.class
        ).getStatusCode());
        assertNotNull(pollTopicEvent(pollTopicQueue, "poll_update"));

        assertEquals(HttpStatus.OK, restTemplate.exchange(
                "/api/polls/" + pollId + "/vote",
                HttpMethod.POST,
                new HttpEntity<>(voteOpt1, bearerHeaders(voter3.getJoinToken())),
                PollDtos.PollDto.class
        ).getStatusCode());
        assertNotNull(pollTopicEvent(pollTopicQueue, "poll_update"));

        // Host ends poll via /api/polls/{id}/end
        ResponseEntity<PollDtos.PollDto> endedResp = restTemplate.exchange(
                "/api/polls/" + pollId + "/end",
                HttpMethod.POST,
                new HttpEntity<>(null, bearerHeaders(hostAccessToken)),
                PollDtos.PollDto.class
        );
        assertEquals(HttpStatus.OK, endedResp.getStatusCode());
        assertEquals(Poll.Status.ENDED, endedResp.getBody().getStatus());
        assertNotNull(endedResp.getBody().getEndedAt());
        assertNotNull(pollTopicEvent(pollTopicQueue, "poll_ended"));

        // Verify detailed results for Host (includes voter names & exact counts/percentages)
        ResponseEntity<PollDtos.PollResultsDto> hostResultsResp = restTemplate.exchange(
                "/api/polls/" + pollId + "/results",
                HttpMethod.GET,
                new HttpEntity<>(bearerHeaders(hostAccessToken)),
                PollDtos.PollResultsDto.class
        );
        assertEquals(HttpStatus.OK, hostResultsResp.getStatusCode());
        PollDtos.PollResultsDto hostResults = hostResultsResp.getBody();
        assertNotNull(hostResults);
        assertEquals(3, hostResults.getTotalVoters());
        assertEquals(3, hostResults.getTotalVotes());
        assertEquals(2, hostResults.getOptions().get(0).getVoteCount());
        assertEquals(66.7, hostResults.getOptions().get(0).getPercentage());
        assertTrue(hostResults.getOptions().get(0).getVoters().containsAll(List.of("Voter One", "Voter Two")));
        assertEquals(1, hostResults.getOptions().get(1).getVoteCount());
        assertEquals(33.3, hostResults.getOptions().get(1).getPercentage());
        assertEquals(List.of("Voter Three"), hostResults.getOptions().get(1).getVoters());
        assertEquals(0, hostResults.getOptions().get(2).getVoteCount());

        // Non-host participant GET /api/polls/{id}/results hides voter names
        ResponseEntity<PollDtos.PollResultsDto> guestResultsResp = restTemplate.exchange(
                "/api/polls/" + pollId + "/results",
                HttpMethod.GET,
                new HttpEntity<>(bearerHeaders(voter1.getJoinToken())),
                PollDtos.PollResultsDto.class
        );
        assertEquals(HttpStatus.OK, guestResultsResp.getStatusCode());
        assertNull(guestResultsResp.getBody().getOptions().get(0).getVoters());

        // Host shares results modal to room
        ResponseEntity<PollDtos.PollResultsDto> shareResp = restTemplate.exchange(
                "/api/polls/" + pollId + "/share",
                HttpMethod.POST,
                new HttpEntity<>(null, bearerHeaders(hostAccessToken)),
                PollDtos.PollResultsDto.class
        );
        assertEquals(HttpStatus.OK, shareResp.getStatusCode());
        assertNotNull(pollTopicEvent(pollTopicQueue, "poll_results_shared"));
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

    private StompSession connectAndSubscribeToPollTopic(
            String joinToken,
            String meetingCode,
            BlockingQueue<RoomEventResponse> pollQueue) throws Exception {
        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("Authorization", "Bearer " + joinToken);
        String wsUrl = "ws://localhost:" + port + "/ws";
        StompSession session = stompClient
                .connectAsync(wsUrl, new WebSocketHttpHeaders(), connectHeaders, new StompSessionHandlerAdapter() {})
                .get(5, TimeUnit.SECONDS);

        session.subscribe("/topic/room/" + meetingCode + "/poll", new StompFrameHandler() {
            @Override
            public @NonNull Type getPayloadType(@NonNull StompHeaders headers) {
                return RoomEventResponse.class;
            }

            @Override
            public void handleFrame(@NonNull StompHeaders headers, Object payload) {
                if (payload instanceof RoomEventResponse event) {
                    pollQueue.offer(event);
                }
            }
        });
        return session;
    }

    private static RoomEventResponse pollTopicEvent(BlockingQueue<RoomEventResponse> queue, String expectedType)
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
