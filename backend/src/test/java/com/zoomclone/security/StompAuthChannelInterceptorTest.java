package com.zoomclone.security;

import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.entity.User;
import com.zoomclone.repository.MeetingParticipantRepository;
import com.zoomclone.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageDeliveryException;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.access.AccessDeniedException;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class StompAuthChannelInterceptorTest {

    private static final String SECRET = "test-secret-key-that-is-more-than-32-bytes-long";

    @Mock
    private MeetingParticipantRepository participantRepository;

    @Mock
    private UserRepository userRepository;

    private JwtUtil jwtUtil;
    private StompAuthChannelInterceptor interceptor;
    private MessageChannel channel;

    @BeforeEach
    void setUp() {
        jwtUtil = new JwtUtil(SECRET, 3600000L);
        interceptor = new StompAuthChannelInterceptor(jwtUtil, participantRepository, userRepository);
        channel = mock(MessageChannel.class);
    }

    @Test
    void connect_invalidOrMissingToken_rejected() {
        StompHeaderAccessor missingAccessor = StompHeaderAccessor.create(StompCommand.CONNECT);
        missingAccessor.setLeaveMutable(true);
        Message<byte[]> missingMsg = MessageBuilder.createMessage(new byte[0], missingAccessor.getMessageHeaders());

        assertThatThrownBy(() -> interceptor.preSend(missingMsg, channel))
                .isInstanceOf(MessageDeliveryException.class);

        StompHeaderAccessor badAccessor = StompHeaderAccessor.create(StompCommand.CONNECT);
        badAccessor.setNativeHeader("Authorization", "Bearer invalid.jwt.token");
        badAccessor.setLeaveMutable(true);
        Message<byte[]> badMsg = MessageBuilder.createMessage(new byte[0], badAccessor.getMessageHeaders());

        assertThatThrownBy(() -> interceptor.preSend(badMsg, channel))
                .isInstanceOf(MessageDeliveryException.class);
    }

    @Test
    void connect_validJoinToken_setsPrincipalToParticipantId() {
        Meeting meeting = Meeting.builder().id(10L).meetingCode("123-456-7890").build();
        MeetingParticipant participant = MeetingParticipant.builder()
                .id(55L)
                .meeting(meeting)
                .role(MeetingParticipant.Role.PARTICIPANT)
                .status(MeetingParticipant.Status.ADMITTED)
                .build();
        when(participantRepository.findByIdAndMeetingMeetingCode(55L, "123-456-7890"))
                .thenReturn(Optional.of(participant));

        String joinToken = jwtUtil.generateJoinToken(55L, "123-456-7890", MeetingParticipant.Role.PARTICIPANT);

        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.CONNECT);
        accessor.setNativeHeader("Authorization", "Bearer " + joinToken);
        accessor.setLeaveMutable(true);
        Message<byte[]> msg = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

        interceptor.preSend(msg, channel);

        assertThat(accessor.getUser()).isInstanceOf(StompPrincipal.class);
        assertThat(accessor.getUser().getName()).isEqualTo("55");
    }

    @Test
    void connect_validAccessToken_setsPrincipalToParticipantId() {
        User user = User.builder().id(7L).name("Alice").email("alice@example.com").build();
        Meeting meeting = Meeting.builder().id(10L).meetingCode("123-456-7890").host(user).build();
        MeetingParticipant participant = MeetingParticipant.builder()
                .id(88L)
                .meeting(meeting)
                .user(user)
                .role(MeetingParticipant.Role.HOST)
                .status(MeetingParticipant.Status.ADMITTED)
                .build();
        when(userRepository.existsById(7L)).thenReturn(true);
        when(participantRepository.findFirstByUserIdOrderByJoinedAtDesc(7L))
                .thenReturn(Optional.of(participant));

        String accessToken = jwtUtil.generateToken(user);

        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.CONNECT);
        accessor.setNativeHeader("Authorization", "Bearer " + accessToken);
        accessor.setLeaveMutable(true);
        Message<byte[]> msg = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

        interceptor.preSend(msg, channel);

        assertThat(accessor.getUser()).isInstanceOf(StompPrincipal.class);
        assertThat(accessor.getUser().getName()).isEqualTo("88");
    }

    @Test
    void send_rejectsMismatchedMeetingCodeAndWaitingParticipants() {
        StompPrincipal joinPrincipal = new StompPrincipal(55L, null, JwtUtil.TOKEN_TYPE_JOIN, "123-456-7890");

        StompHeaderAccessor mismatchAccessor = StompHeaderAccessor.create(StompCommand.SEND);
        mismatchAccessor.setDestination("/app/room/999-999-9999/chat");
        mismatchAccessor.setUser(joinPrincipal);
        mismatchAccessor.setLeaveMutable(true);
        Message<byte[]> mismatchMsg = MessageBuilder.createMessage(new byte[0], mismatchAccessor.getMessageHeaders());

        assertThatThrownBy(() -> interceptor.preSend(mismatchMsg, channel))
                .isInstanceOf(AccessDeniedException.class);

        MeetingParticipant waiting = MeetingParticipant.builder()
                .id(55L)
                .status(MeetingParticipant.Status.WAITING)
                .build();
        when(participantRepository.findByIdAndMeetingMeetingCode(55L, "123-456-7890"))
                .thenReturn(Optional.of(waiting));

        StompHeaderAccessor waitingAccessor = StompHeaderAccessor.create(StompCommand.SEND);
        waitingAccessor.setDestination("/app/room/123-456-7890/chat");
        waitingAccessor.setUser(joinPrincipal);
        waitingAccessor.setLeaveMutable(true);
        Message<byte[]> waitingMsg = MessageBuilder.createMessage(new byte[0], waitingAccessor.getMessageHeaders());

        assertThatThrownBy(() -> interceptor.preSend(waitingMsg, channel))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void connect_withWaitingToken_allowsConnect_butRejectsRoomSend() {
        String waitingToken = jwtUtil.generateWaitingToken(55L, "123-456-7890", MeetingParticipant.Role.PARTICIPANT);
        MeetingParticipant waiting = MeetingParticipant.builder()
                .id(55L)
                .status(MeetingParticipant.Status.WAITING)
                .build();
        when(participantRepository.findByIdAndMeetingMeetingCode(55L, "123-456-7890"))
                .thenReturn(Optional.of(waiting));

        StompHeaderAccessor connectAccessor = StompHeaderAccessor.create(StompCommand.CONNECT);
        connectAccessor.addNativeHeader("Authorization", "Bearer " + waitingToken);
        connectAccessor.setLeaveMutable(true);
        Message<byte[]> connectMsg = MessageBuilder.createMessage(new byte[0], connectAccessor.getMessageHeaders());
        interceptor.preSend(connectMsg, channel);

        StompPrincipal waitingPrincipal = (StompPrincipal) connectAccessor.getUser();
        assertThat(waitingPrincipal).isNotNull();
        assertThat(waitingPrincipal.isWaiting()).isTrue();

        StompHeaderAccessor sendAccessor = StompHeaderAccessor.create(StompCommand.SEND);
        sendAccessor.setDestination("/app/room/123-456-7890/join");
        sendAccessor.setUser(waitingPrincipal);
        sendAccessor.setLeaveMutable(true);
        Message<byte[]> sendMsg = MessageBuilder.createMessage(new byte[0], sendAccessor.getMessageHeaders());

        assertThatThrownBy(() -> interceptor.preSend(sendMsg, channel))
                .isInstanceOf(AccessDeniedException.class);
    }
}
