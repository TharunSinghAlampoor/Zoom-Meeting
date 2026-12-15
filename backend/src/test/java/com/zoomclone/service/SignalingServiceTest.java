package com.zoomclone.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.zoomclone.dto.ChatMessageRequest;
import com.zoomclone.dto.ChatMessageResponse;
import com.zoomclone.dto.HostActionRequest;
import com.zoomclone.dto.MediaStateRequest;
import com.zoomclone.dto.RaiseHandRequest;
import com.zoomclone.dto.ReactionRequest;
import com.zoomclone.dto.RoomEventResponse;
import com.zoomclone.dto.SignalMessage;
import com.zoomclone.entity.ChatMessage;
import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.entity.User;
import com.zoomclone.repository.ChatMessageRepository;
import com.zoomclone.repository.MeetingParticipantRepository;
import com.zoomclone.repository.MeetingRepository;
import com.zoomclone.security.JwtUtil;
import com.zoomclone.security.StompPrincipal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.messaging.support.GenericMessage;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SignalingServiceTest {

    private static final String CODE = "123-456-7890";

    @Mock
    private SimpMessagingTemplate messagingTemplate;

    @Mock
    private MeetingRepository meetingRepository;

    @Mock
    private MeetingParticipantRepository participantRepository;

    @Mock
    private ChatMessageRepository chatMessageRepository;

    private SignalingService signalingService;
    private Meeting meeting;
    private MeetingParticipant hostParticipant;
    private MeetingParticipant guestParticipant;

    @BeforeEach
    void setUp() {
        signalingService = new SignalingService(
                messagingTemplate,
                meetingRepository,
                participantRepository,
                chatMessageRepository);

        User hostUser = User.builder().id(1L).name("Host").email("host@example.com").build();
        meeting = Meeting.builder()
                .id(10L)
                .meetingCode(CODE)
                .title("Test Room")
                .host(hostUser)
                .status(Meeting.Status.ACTIVE)
                .build();

        hostParticipant = MeetingParticipant.builder()
                .id(100L)
                .meeting(meeting)
                .user(hostUser)
                .displayName("Host")
                .role(MeetingParticipant.Role.HOST)
                .status(MeetingParticipant.Status.ADMITTED)
                .build();

        guestParticipant = MeetingParticipant.builder()
                .id(200L)
                .meeting(meeting)
                .displayName("Guest")
                .role(MeetingParticipant.Role.PARTICIPANT)
                .status(MeetingParticipant.Status.ADMITTED)
                .build();
    }

    @Test
    void hostAction_byRegularParticipant_throwsAccessDenied() {
        when(participantRepository.findByIdAndMeetingMeetingCode(200L, CODE))
                .thenReturn(Optional.of(guestParticipant));

        StompPrincipal guestPrincipal = new StompPrincipal(200L, null, JwtUtil.TOKEN_TYPE_JOIN, CODE);
        HostActionRequest muteRequest = new HostActionRequest(HostActionRequest.ActionType.MUTE, 100L, null);

        assertThatThrownBy(() -> signalingService.handleHostAction(CODE, guestPrincipal, muteRequest))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void hostAction_admitAndDeny_onlyApplyToWaitingParticipants() {
        StompPrincipal hostPrincipal = new StompPrincipal(100L, 1L, JwtUtil.TOKEN_TYPE_JOIN, CODE);
        when(participantRepository.findByIdAndMeetingMeetingCode(100L, CODE))
                .thenReturn(Optional.of(hostParticipant));

        MeetingParticipant waiting = MeetingParticipant.builder()
                .id(300L)
                .meeting(meeting)
                .displayName("Waiting User")
                .role(MeetingParticipant.Role.PARTICIPANT)
                .status(MeetingParticipant.Status.WAITING)
                .build();
        when(participantRepository.findByIdAndMeetingMeetingCode(300L, CODE))
                .thenReturn(Optional.of(waiting));

        signalingService.handleHostAction(
                CODE,
                hostPrincipal,
                new HostActionRequest(HostActionRequest.ActionType.ADMIT, 300L, null));

        assertThat(waiting.getStatus()).isEqualTo(MeetingParticipant.Status.ADMITTED);
        verify(participantRepository).save(waiting);

        // Already ADMITTED cannot be DENIED
        assertThatThrownBy(() -> signalingService.handleHostAction(
                CODE,
                hostPrincipal,
                new HostActionRequest(HostActionRequest.ActionType.DENY, 300L, null)))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void hostAction_coHostAllowed_andLockUpdatesMeeting() {
        MeetingParticipant coHost = MeetingParticipant.builder()
                .id(250L)
                .meeting(meeting)
                .displayName("CoHost")
                .role(MeetingParticipant.Role.CO_HOST)
                .status(MeetingParticipant.Status.ADMITTED)
                .build();
        when(participantRepository.findByIdAndMeetingMeetingCode(250L, CODE))
                .thenReturn(Optional.of(coHost));
        when(meetingRepository.findByMeetingCode(CODE)).thenReturn(Optional.of(meeting));

        StompPrincipal coHostPrincipal = new StompPrincipal(250L, null, JwtUtil.TOKEN_TYPE_JOIN, CODE);
        signalingService.handleHostAction(
                CODE,
                coHostPrincipal,
                new HostActionRequest(HostActionRequest.ActionType.LOCK, null, true));

        assertThat(meeting.isLocked()).isTrue();
        verify(meetingRepository).save(meeting);
    }

    @Test
    void relaySignal_addsFromIdWithoutParsingSdp() {
        when(participantRepository.findByIdAndMeetingMeetingCode(100L, CODE))
                .thenReturn(Optional.of(hostParticipant));
        when(participantRepository.findByIdAndMeetingMeetingCode(200L, CODE))
                .thenReturn(Optional.of(guestParticipant));

        StompPrincipal hostPrincipal = new StompPrincipal(100L, 1L, JwtUtil.TOKEN_TYPE_JOIN, CODE);
        StompPrincipal guestPrincipal = new StompPrincipal(200L, null, JwtUtil.TOKEN_TYPE_JOIN, CODE);

        signalingService.joinRoom(CODE, hostPrincipal, "sess-1");
        signalingService.joinRoom(CODE, guestPrincipal, "sess-2");

        ObjectNode sdpData = new ObjectMapper().createObjectNode();
        sdpData.put("sdp", "raw-unparsed-sdp-payload");
        sdpData.put("type", "offer");

        SignalMessage offer = SignalMessage.builder()
                .type("offer")
                .targetId(200L)
                .fromId(999L)
                .data(sdpData)
                .build();

        signalingService.relaySignal(CODE, hostPrincipal, offer);

        ArgumentCaptor<SignalMessage> captor = ArgumentCaptor.forClass(SignalMessage.class);
        verify(messagingTemplate).convertAndSendToUser(eq("200"), eq("/queue/signal"), captor.capture());
        SignalMessage relayed = captor.getValue();
        assertThat(relayed.getFromId()).isEqualTo(100L);
        assertThat(relayed.getTargetId()).isEqualTo(200L);
        assertThat(relayed.getData().get("sdp").asText()).isEqualTo("raw-unparsed-sdp-payload");
    }

    @Test
    void chat_privateAndPublic_persistToDbAndRouteProperly() {
        when(participantRepository.findByIdAndMeetingMeetingCode(100L, CODE))
                .thenReturn(Optional.of(hostParticipant));
        when(participantRepository.findByIdAndMeetingMeetingCode(200L, CODE))
                .thenReturn(Optional.of(guestParticipant));
        when(chatMessageRepository.save(any(ChatMessage.class))).thenAnswer(invocation -> {
            ChatMessage cm = invocation.getArgument(0);
            cm.setId(77L);
            cm.setSentAt(Instant.now());
            return cm;
        });

        StompPrincipal hostPrincipal = new StompPrincipal(100L, 1L, JwtUtil.TOKEN_TYPE_JOIN, CODE);
        StompPrincipal guestPrincipal = new StompPrincipal(200L, null, JwtUtil.TOKEN_TYPE_JOIN, CODE);
        signalingService.joinRoom(CODE, hostPrincipal, "sess-1");
        signalingService.joinRoom(CODE, guestPrincipal, "sess-2");

        signalingService.sendChat(CODE, hostPrincipal, new ChatMessageRequest("Secret hi", 200L));

        verify(messagingTemplate).convertAndSendToUser(eq("200"), eq("/queue/chat"), any(ChatMessageResponse.class));
        verify(messagingTemplate).convertAndSendToUser(eq("100"), eq("/queue/chat"), any(ChatMessageResponse.class));
        verify(messagingTemplate, never()).convertAndSend(eq("/topic/room/" + CODE + "/chat"), any(Object.class));

        signalingService.sendChat(CODE, hostPrincipal, new ChatMessageRequest("Hello all", null));
        verify(messagingTemplate).convertAndSend(eq("/topic/room/" + CODE + "/chat"), any(ChatMessageResponse.class));
    }

    @Test
    void sessionDisconnect_marksLeftInDbAndRemovesEmptyRoom() {
        when(participantRepository.findByIdAndMeetingMeetingCode(200L, CODE))
                .thenReturn(Optional.of(guestParticipant));

        StompPrincipal guestPrincipal = new StompPrincipal(200L, null, JwtUtil.TOKEN_TYPE_JOIN, CODE);
        signalingService.joinRoom(CODE, guestPrincipal, "sess-guest");
        assertThat(signalingService.getRoom(CODE)).isPresent();

        SessionDisconnectEvent event = new SessionDisconnectEvent(
                this,
                new GenericMessage<>(new byte[0]),
                "sess-guest",
                CloseStatus.NORMAL);
        signalingService.handleSessionDisconnect(event);

        assertThat(signalingService.getRoom(CODE)).isEmpty();
        assertThat(guestParticipant.getStatus()).isEqualTo(MeetingParticipant.Status.LEFT);
        assertThat(guestParticipant.getLeftAt()).isNotNull();
        verify(participantRepository).save(guestParticipant);
        verify(messagingTemplate).convertAndSend(eq("/topic/room/" + CODE + "/participants"), eq(List.of()));
    }

    @Test
    void leaveRoom_removesParticipantBroadcastsAndMarksLeftInDb() {
        when(participantRepository.findByIdAndMeetingMeetingCode(100L, CODE))
                .thenReturn(Optional.of(hostParticipant));
        when(participantRepository.findByIdAndMeetingMeetingCode(200L, CODE))
                .thenReturn(Optional.of(guestParticipant));

        StompPrincipal hostPrincipal = new StompPrincipal(100L, 1L, JwtUtil.TOKEN_TYPE_JOIN, CODE);
        StompPrincipal guestPrincipal = new StompPrincipal(200L, null, JwtUtil.TOKEN_TYPE_JOIN, CODE);

        signalingService.joinRoom(CODE, hostPrincipal, "sess-1");
        signalingService.joinRoom(CODE, guestPrincipal, "sess-2");

        signalingService.leaveRoom(CODE, guestPrincipal, "sess-2");

        assertThat(guestParticipant.getStatus()).isEqualTo(MeetingParticipant.Status.LEFT);
        assertThat(guestParticipant.getLeftAt()).isNotNull();
        verify(participantRepository).save(guestParticipant);
        assertThat(signalingService.getRoom(CODE)).isPresent();
        assertThat(signalingService.getRoom(CODE).get().getParticipants()).hasSize(1);
    }

    @Test
    void reaction_raiseHand_and_mediaState_updateRoomAndBroadcastToTopic() {
        when(participantRepository.findByIdAndMeetingMeetingCode(200L, CODE))
                .thenReturn(Optional.of(guestParticipant));

        StompPrincipal guestPrincipal = new StompPrincipal(200L, null, JwtUtil.TOKEN_TYPE_JOIN, CODE);
        signalingService.joinRoom(CODE, guestPrincipal, "sess-2");

        signalingService.sendReaction(CODE, guestPrincipal, new ReactionRequest("thumbs-up"));
        signalingService.raiseHand(CODE, guestPrincipal, new RaiseHandRequest(true));
        signalingService.updateMediaState(CODE, guestPrincipal, new MediaStateRequest(false, false));

        var roomParticipant = signalingService.getRoom(CODE).orElseThrow().getParticipant(200L).orElseThrow();
        assertThat(roomParticipant.isHandRaised()).isTrue();
        assertThat(roomParticipant.isMicEnabled()).isFalse();
        assertThat(roomParticipant.isCameraEnabled()).isFalse();

        ArgumentCaptor<RoomEventResponse> eventCaptor = ArgumentCaptor.forClass(RoomEventResponse.class);
        verify(messagingTemplate, org.mockito.Mockito.times(3))
                .convertAndSend(eq("/topic/room/" + CODE), eventCaptor.capture());
        assertThat(eventCaptor.getAllValues())
                .extracting(RoomEventResponse::getType)
                .containsExactly("REACTION", "RAISE_HAND", "MEDIA_STATE");
    }

    @Test
    void sendReaction_admittedParticipantBeforeRoomJoin_resolvesFromDbAndRejectsWaitingOrBlank() {
        when(participantRepository.findByIdAndMeetingMeetingCode(200L, CODE))
                .thenReturn(Optional.of(guestParticipant));

        StompPrincipal guestPrincipal = new StompPrincipal(200L, null, JwtUtil.TOKEN_TYPE_JOIN, CODE);
        signalingService.sendReaction(CODE, guestPrincipal, new ReactionRequest("👍"));

        ArgumentCaptor<RoomEventResponse> eventCaptor = ArgumentCaptor.forClass(RoomEventResponse.class);
        verify(messagingTemplate).convertAndSend(eq("/topic/room/" + CODE), eventCaptor.capture());
        assertThat(eventCaptor.getValue().getType()).isEqualTo("REACTION");
        assertThat(eventCaptor.getValue().getParticipantId()).isEqualTo(200L);
        assertThat(eventCaptor.getValue().getDisplayName()).isEqualTo("Guest");
        assertThat(eventCaptor.getValue().getEmoji()).isEqualTo("👍");

        MeetingParticipant waitingParticipant = MeetingParticipant.builder()
                .id(300L)
                .meeting(meeting)
                .displayName("Waiting")
                .role(MeetingParticipant.Role.PARTICIPANT)
                .status(MeetingParticipant.Status.WAITING)
                .build();
        when(participantRepository.findByIdAndMeetingMeetingCode(300L, CODE))
                .thenReturn(Optional.of(waitingParticipant));
        StompPrincipal waitingPrincipal = new StompPrincipal(300L, null, JwtUtil.TOKEN_TYPE_JOIN, CODE);

        assertThatThrownBy(() -> signalingService.sendReaction(CODE, waitingPrincipal, new ReactionRequest("👏")))
                .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> signalingService.sendReaction(CODE, guestPrincipal, new ReactionRequest("   ")))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void hostAction_admitSendsChatToken_and_denyDeletesWaiting() {
        JwtUtil realJwtUtil = new JwtUtil("0123456789abcdef0123456789abcdef", 86400000L, 604800000L);
        SignalingService tokenAwareService = new SignalingService(
                messagingTemplate,
                meetingRepository,
                participantRepository,
                chatMessageRepository,
                realJwtUtil,
                null,
                "mesh",
                4);

        StompPrincipal hostPrincipal = new StompPrincipal(100L, 1L, JwtUtil.TOKEN_TYPE_JOIN, CODE);
        when(participantRepository.findByIdAndMeetingMeetingCode(100L, CODE))
                .thenReturn(Optional.of(hostParticipant));

        MeetingParticipant waiting1 = MeetingParticipant.builder()
                .id(301L)
                .meeting(meeting)
                .displayName("Waiting One")
                .role(MeetingParticipant.Role.PARTICIPANT)
                .status(MeetingParticipant.Status.WAITING)
                .build();
        when(participantRepository.findByIdAndMeetingMeetingCode(301L, CODE))
                .thenReturn(Optional.of(waiting1));

        tokenAwareService.handleHostAction(
                CODE,
                hostPrincipal,
                new HostActionRequest(HostActionRequest.ActionType.ADMIT, 301L, null));

        assertThat(waiting1.getStatus()).isEqualTo(MeetingParticipant.Status.ADMITTED);
        assertThat(waiting1.getJoinedAt()).isNotNull();

        ArgumentCaptor<RoomEventResponse> chatAdmitCaptor = ArgumentCaptor.forClass(RoomEventResponse.class);
        verify(messagingTemplate).convertAndSendToUser(eq("301"), eq("/queue/chat"), chatAdmitCaptor.capture());
        assertThat(chatAdmitCaptor.getValue().getType()).isEqualTo("ADMITTED");
        assertThat(chatAdmitCaptor.getValue().getJoinToken()).isNotBlank();
        assertThat(realJwtUtil.parseWebSocketToken(chatAdmitCaptor.getValue().getJoinToken()).waiting()).isFalse();

        MeetingParticipant waiting2 = MeetingParticipant.builder()
                .id(302L)
                .meeting(meeting)
                .displayName("Waiting Two")
                .role(MeetingParticipant.Role.PARTICIPANT)
                .status(MeetingParticipant.Status.WAITING)
                .build();
        when(participantRepository.findByIdAndMeetingMeetingCode(302L, CODE))
                .thenReturn(Optional.of(waiting2));

        tokenAwareService.handleHostAction(
                CODE,
                hostPrincipal,
                new HostActionRequest(HostActionRequest.ActionType.DENY, 302L, null));

        verify(participantRepository).delete(waiting2);
        ArgumentCaptor<RoomEventResponse> chatDenyCaptor = ArgumentCaptor.forClass(RoomEventResponse.class);
        verify(messagingTemplate).convertAndSendToUser(eq("302"), eq("/queue/chat"), chatDenyCaptor.capture());
        assertThat(chatDenyCaptor.getValue().getType()).isEqualTo("DENIED");
    }

    @Test
    void hostAction_muteEnforcesLockUntilUnmute_andEndMarksMeetingEnded() {
        when(participantRepository.findByIdAndMeetingMeetingCode(100L, CODE))
                .thenReturn(Optional.of(hostParticipant));
        when(participantRepository.findByIdAndMeetingMeetingCode(200L, CODE))
                .thenReturn(Optional.of(guestParticipant));
        when(meetingRepository.findByMeetingCode(CODE)).thenReturn(Optional.of(meeting));
        when(meetingRepository.save(any(Meeting.class))).thenAnswer(inv -> inv.getArgument(0));
        when(participantRepository.findByMeetingIdAndStatusIn(eq(10L), any()))
                .thenReturn(List.of(hostParticipant, guestParticipant));

        StompPrincipal hostPrincipal = new StompPrincipal(100L, 1L, JwtUtil.TOKEN_TYPE_JOIN, CODE);
        StompPrincipal guestPrincipal = new StompPrincipal(200L, null, JwtUtil.TOKEN_TYPE_JOIN, CODE);

        signalingService.joinRoom(CODE, hostPrincipal, "sess-1");
        signalingService.joinRoom(CODE, guestPrincipal, "sess-2");

        signalingService.handleHostAction(
                CODE,
                hostPrincipal,
                new HostActionRequest(HostActionRequest.ActionType.MUTE, 200L, null));

        assertThatThrownBy(() -> signalingService.updateMediaState(CODE, guestPrincipal, new MediaStateRequest(true, true)))
                .isInstanceOf(IllegalStateException.class);

        signalingService.handleHostAction(
                CODE,
                hostPrincipal,
                new HostActionRequest(HostActionRequest.ActionType.UNMUTE, 200L, null));
        signalingService.updateMediaState(CODE, guestPrincipal, new MediaStateRequest(true, true));

        signalingService.handleHostAction(
                CODE,
                hostPrincipal,
                new HostActionRequest(HostActionRequest.ActionType.END, null, null));

        assertThat(meeting.getStatus()).isEqualTo(Meeting.Status.ENDED);
        assertThat(signalingService.getRoom(CODE)).isEmpty();
    }
}
