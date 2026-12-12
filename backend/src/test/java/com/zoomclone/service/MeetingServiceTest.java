package com.zoomclone.service;

import com.zoomclone.dto.CreateMeetingRequest;
import com.zoomclone.dto.JoinMeetingRequest;
import com.zoomclone.dto.JoinMeetingResponse;
import com.zoomclone.dto.MeetingResponse;
import com.zoomclone.dto.UpdateMeetingRequest;
import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.entity.User;
import com.zoomclone.repository.MeetingParticipantRepository;
import com.zoomclone.repository.MeetingRepository;
import com.zoomclone.repository.UserRepository;
import com.zoomclone.security.JwtUtil;
import io.jsonwebtoken.Claims;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.atLeast;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class MeetingServiceTest {

    private static final String TEST_SECRET = "test-secret-key-that-is-more-than-32-bytes-long";

    @Mock
    private MeetingRepository meetingRepository;

    @Mock
    private MeetingParticipantRepository participantRepository;

    @Mock
    private UserRepository userRepository;

    private PasswordEncoder passwordEncoder;
    private JwtUtil jwtUtil;
    private MeetingService meetingService;

    @BeforeEach
    void setUp() {
        passwordEncoder = spy(new BCryptPasswordEncoder());
        jwtUtil = new JwtUtil(TEST_SECRET, 3600000L);
        meetingService = new MeetingService(
                meetingRepository,
                participantRepository,
                userRepository,
                passwordEncoder,
                jwtUtil);
    }

    @Test
    void createMeeting_retriesCollisionHashesPasscodeAndCreatesHostParticipant() {
        User host = User.builder().id(1L).name("Host User").email("host@example.com").build();
        when(userRepository.findById(1L)).thenReturn(Optional.of(host));
        when(meetingRepository.existsByMeetingCode(anyString())).thenReturn(true, false);
        when(meetingRepository.save(any(Meeting.class))).thenAnswer(invocation -> {
            Meeting m = invocation.getArgument(0);
            m.setId(10L);
            m.setCreatedAt(Instant.now());
            m.setUpdatedAt(Instant.now());
            return m;
        });
        when(participantRepository.save(any(MeetingParticipant.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));

        CreateMeetingRequest request = new CreateMeetingRequest(
                "Weekly Sync",
                "secret42",
                true,
                null,
                45);

        MeetingResponse response = meetingService.createMeeting(1L, request);

        verify(meetingRepository, atLeast(2)).existsByMeetingCode(anyString());
        assertThat(response.getMeetingCode()).matches("\\d{3}-\\d{3}-\\d{4}");
        assertThat(response.getTitle()).isEqualTo("Weekly Sync");
        assertThat(response.isPasscodeRequired()).isTrue();
        assertThat(response.isWaitingRoomEnabled()).isTrue();
        assertThat(response.getDurationMinutes()).isEqualTo(45);
        assertThat(response.getStatus()).isEqualTo(Meeting.Status.SCHEDULED);

        ArgumentCaptor<Meeting> meetingCaptor = ArgumentCaptor.forClass(Meeting.class);
        verify(meetingRepository).save(meetingCaptor.capture());
        assertThat(meetingCaptor.getValue().getPasscode()).isNotEqualTo("secret42");
        assertThat(passwordEncoder.matches("secret42", meetingCaptor.getValue().getPasscode())).isTrue();

        ArgumentCaptor<MeetingParticipant> participantCaptor = ArgumentCaptor.forClass(MeetingParticipant.class);
        verify(participantRepository).save(participantCaptor.capture());
        MeetingParticipant hostParticipant = participantCaptor.getValue();
        assertThat(hostParticipant.getRole()).isEqualTo(MeetingParticipant.Role.HOST);
        assertThat(hostParticipant.getStatus()).isEqualTo(MeetingParticipant.Status.ADMITTED);
        assertThat(hostParticipant.getUser()).isEqualTo(host);
    }

    @Test
    void joinMeeting_wrongPasscode_throwsUnauthorized() {
        User host = User.builder().id(1L).name("Host").build();
        Meeting meeting = Meeting.builder()
                .id(10L)
                .meetingCode("123-456-7890")
                .title("Protected")
                .host(host)
                .status(Meeting.Status.SCHEDULED)
                .passcode(passwordEncoder.encode("correct-pass"))
                .locked(false)
                .build();
        when(meetingRepository.findByMeetingCode("123-456-7890")).thenReturn(Optional.of(meeting));

        assertThatThrownBy(() -> meetingService.joinMeeting(
                "123-456-7890",
                null,
                new JoinMeetingRequest("Guest", "wrong-pass")))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.UNAUTHORIZED));

        verify(participantRepository, never()).save(any());
    }

    @Test
    void joinMeeting_lockedMeeting_throwsLocked() {
        User host = User.builder().id(1L).name("Host").build();
        Meeting meeting = Meeting.builder()
                .id(10L)
                .meetingCode("123-456-7890")
                .title("Locked Room")
                .host(host)
                .status(Meeting.Status.ACTIVE)
                .locked(true)
                .build();
        when(meetingRepository.findByMeetingCode("123-456-7890")).thenReturn(Optional.of(meeting));

        assertThatThrownBy(() -> meetingService.joinMeeting(
                "123-456-7890",
                null,
                new JoinMeetingRequest("Guest", null)))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.LOCKED));
    }

    @Test
    void joinMeeting_waitingRoomEnabled_setsGuestWaitingAndKeepsMeetingScheduled() {
        User host = User.builder().id(1L).name("Host").build();
        Meeting meeting = Meeting.builder()
                .id(10L)
                .meetingCode("123-456-7890")
                .title("Waiting Room")
                .host(host)
                .status(Meeting.Status.SCHEDULED)
                .waitingRoomEnabled(true)
                .locked(false)
                .build();
        when(meetingRepository.findByMeetingCode("123-456-7890")).thenReturn(Optional.of(meeting));
        when(participantRepository.save(any(MeetingParticipant.class))).thenAnswer(invocation -> {
            MeetingParticipant p = invocation.getArgument(0);
            p.setId(55L);
            return p;
        });

        JoinMeetingResponse response = meetingService.joinMeeting(
                "123-456-7890",
                null,
                new JoinMeetingRequest("Guest Alice", null));

        assertThat(response.getStatus()).isEqualTo(MeetingParticipant.Status.WAITING);
        assertThat(response.getRole()).isEqualTo(MeetingParticipant.Role.PARTICIPANT);
        assertThat(response.getMeetingStatus()).isEqualTo(Meeting.Status.SCHEDULED);
        assertThat(response.getParticipantId()).isEqualTo(55L);

        Claims joinClaims = jwtUtil.parseJoinClaims(response.getJoinToken());
        assertThat(joinClaims.getSubject()).isEqualTo("55");
        assertThat(joinClaims.get("meetingCode", String.class)).isEqualTo("123-456-7890");
        assertThat(joinClaims.get("role", String.class)).isEqualTo("PARTICIPANT");
        assertThat(joinClaims.get("typ", String.class)).isEqualTo("join");
    }

    @Test
    void endMeeting_nonHost_throwsForbidden() {
        User host = User.builder().id(1L).name("Host").build();
        Meeting meeting = Meeting.builder()
                .id(10L)
                .meetingCode("123-456-7890")
                .title("Team Standup")
                .host(host)
                .status(Meeting.Status.ACTIVE)
                .build();
        when(meetingRepository.findByMeetingCode("123-456-7890")).thenReturn(Optional.of(meeting));

        assertThatThrownBy(() -> meetingService.endMeeting("123-456-7890", 99L))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.FORBIDDEN));

        verify(meetingRepository, never()).save(any());
    }

    @Test
    void endMeeting_host_marksAdmittedAndWaitingParticipantsLeft() {
        User host = User.builder().id(1L).name("Host").build();
        Meeting meeting = Meeting.builder()
                .id(10L)
                .meetingCode("123-456-7890")
                .title("Team Standup")
                .host(host)
                .status(Meeting.Status.ACTIVE)
                .build();
        MeetingParticipant p1 = MeetingParticipant.builder()
                .id(100L)
                .meeting(meeting)
                .displayName("Host")
                .status(MeetingParticipant.Status.ADMITTED)
                .build();
        MeetingParticipant p2 = MeetingParticipant.builder()
                .id(101L)
                .meeting(meeting)
                .displayName("Waiting Guest")
                .status(MeetingParticipant.Status.WAITING)
                .build();

        when(meetingRepository.findByMeetingCode("123-456-7890")).thenReturn(Optional.of(meeting));
        when(meetingRepository.save(any(Meeting.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(participantRepository.findByMeetingIdAndStatusIn(
                10L,
                List.of(MeetingParticipant.Status.ADMITTED, MeetingParticipant.Status.WAITING)))
                .thenReturn(List.of(p1, p2));

        MeetingResponse response = meetingService.endMeeting("123-456-7890", 1L);

        assertThat(response.getStatus()).isEqualTo(Meeting.Status.ENDED);
        assertThat(response.getEndedAt()).isNotNull();
        assertThat(p1.getStatus()).isEqualTo(MeetingParticipant.Status.LEFT);
        assertThat(p1.getLeftAt()).isNotNull();
        assertThat(p2.getStatus()).isEqualTo(MeetingParticipant.Status.LEFT);
        assertThat(p2.getLeftAt()).isNotNull();
        verify(participantRepository).saveAll(List.of(p1, p2));
    }

    @Test
    void deleteMeeting_nonScheduled_throwsConflict() {
        User host = User.builder().id(1L).name("Host").build();
        Meeting meeting = Meeting.builder()
                .id(10L)
                .meetingCode("123-456-7890")
                .title("Active Meeting")
                .host(host)
                .status(Meeting.Status.ACTIVE)
                .build();
        when(meetingRepository.findById(10L)).thenReturn(Optional.of(meeting));

        assertThatThrownBy(() -> meetingService.deleteMeeting(10L, 1L))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.CONFLICT));

        verify(meetingRepository, never()).delete(any());
    }

    @Test
    void createMeeting_autoGeneratesSixDigitPasscodeWhenRequested() {
        User host = User.builder().id(1L).name("Alice").email("alice@example.com").build();
        when(userRepository.findById(1L)).thenReturn(Optional.of(host));
        when(meetingRepository.existsByMeetingCode(anyString())).thenReturn(false);
        when(meetingRepository.save(any(Meeting.class))).thenAnswer(inv -> {
            Meeting m = inv.getArgument(0);
            m.setId(55L);
            return m;
        });
        when(participantRepository.save(any(MeetingParticipant.class))).thenAnswer(inv -> inv.getArgument(0));

        CreateMeetingRequest request = new CreateMeetingRequest();
        request.setTitle("Auto Passcode Sync");
        request.setAutoGeneratePasscode(true);
        request.setDurationMinutes(30);

        MeetingResponse response = meetingService.createMeeting(1L, request);

        assertThat(response.isPasscodeRequired()).isTrue();
        assertThat(response.getHostPasscode()).matches("\\d{6}");

        ArgumentCaptor<Meeting> captor = ArgumentCaptor.forClass(Meeting.class);
        verify(meetingRepository).save(captor.capture());
        assertThat(captor.getValue().getHostPasscode()).isEqualTo(response.getHostPasscode());
        assertThat(passwordEncoder.matches(response.getHostPasscode(), captor.getValue().getPasscode())).isTrue();
    }

    @Test
    void updateMeeting_changesAndRegeneratesPasscodeForHost() {
        User host = User.builder().id(1L).name("Host").build();
        Meeting meeting = Meeting.builder()
                .id(10L)
                .meetingCode("123-456-7890")
                .title("Team Standup")
                .host(host)
                .status(Meeting.Status.SCHEDULED)
                .passcode(passwordEncoder.encode("111222"))
                .hostPasscode("111222")
                .build();
        when(meetingRepository.findByMeetingCode("123-456-7890")).thenReturn(Optional.of(meeting));
        when(meetingRepository.save(any(Meeting.class))).thenAnswer(inv -> inv.getArgument(0));

        UpdateMeetingRequest customReq = new UpdateMeetingRequest();
        customReq.setPasscode("custom99");
        MeetingResponse customRes = meetingService.updateMeeting("123-456-7890", 1L, customReq);
        assertThat(customRes.isPasscodeRequired()).isTrue();
        assertThat(customRes.getHostPasscode()).isEqualTo("custom99");
        assertThat(passwordEncoder.matches("custom99", meeting.getPasscode())).isTrue();

        UpdateMeetingRequest regenReq = new UpdateMeetingRequest();
        regenReq.setRegeneratePasscode(true);
        MeetingResponse regenRes = meetingService.updateMeeting("123-456-7890", 1L, regenReq);
        assertThat(regenRes.isPasscodeRequired()).isTrue();
        assertThat(regenRes.getHostPasscode()).matches("\\d{6}");
        assertThat(passwordEncoder.matches(regenRes.getHostPasscode(), meeting.getPasscode())).isTrue();
    }

    @Test
    void createMeeting_pastScheduledStart_throwsBadRequest() {
        CreateMeetingRequest request = new CreateMeetingRequest();
        request.setTitle("Expired Morning Meeting");
        request.setScheduledStart(Instant.now().minusSeconds(3600));
        request.setDurationMinutes(60);

        assertThatThrownBy(() -> meetingService.createMeeting(1L, request))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.BAD_REQUEST));

        verify(meetingRepository, never()).save(any());
    }
}
