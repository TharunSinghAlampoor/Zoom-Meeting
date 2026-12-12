package com.zoomclone.service;

import com.zoomclone.dto.PollDtos;
import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.entity.Poll;
import com.zoomclone.entity.PollOption;
import com.zoomclone.entity.PollVote;
import com.zoomclone.entity.User;
import com.zoomclone.repository.PollOptionRepository;
import com.zoomclone.repository.PollRepository;
import com.zoomclone.repository.PollVoteRepository;
import com.zoomclone.repository.UserRepository;
import com.zoomclone.security.MeetingAccessHelper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class PollServiceTest {

    @Mock
    private PollRepository pollRepository;

    @Mock
    private PollOptionRepository pollOptionRepository;

    @Mock
    private PollVoteRepository pollVoteRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private RoomEventPublisher roomEventPublisher;

    private PollService pollService;

    private User hostUser;
    private Meeting meeting;
    private MeetingParticipant hostParticipant;
    private MeetingParticipant guestOne;
    private MeetingParticipant guestTwo;
    private MeetingAccessHelper.CallerContext hostCaller;
    private MeetingAccessHelper.CallerContext guestOneCaller;

    @BeforeEach
    void setUp() {
        pollService = new PollService(
                pollRepository,
                pollOptionRepository,
                pollVoteRepository,
                userRepository,
                roomEventPublisher
        );

        hostUser = User.builder().id(1L).email("host@example.com").name("Host User").build();
        meeting = Meeting.builder()
                .id(10L)
                .meetingCode("poll-test-123")
                .title("Poll Unit Meeting")
                .host(hostUser)
                .status(Meeting.Status.ACTIVE)
                .build();

        hostParticipant = participant(100L, "Host User", MeetingParticipant.Role.HOST);
        guestOne = participant(101L, "Alice", MeetingParticipant.Role.PARTICIPANT);
        guestTwo = participant(102L, "Bob", MeetingParticipant.Role.PARTICIPANT);
        hostCaller = new MeetingAccessHelper.CallerContext(meeting, 1L, hostParticipant);
        guestOneCaller = new MeetingAccessHelper.CallerContext(meeting, null, guestOne);
    }

    @Test
    void createPoll_persistsSingleChoiceDraftWithOrderedOptions() {
        AtomicLong optIdSeq = new AtomicLong(500L);
        when(userRepository.findById(1L)).thenReturn(Optional.of(hostUser));
        when(pollRepository.save(any(Poll.class))).thenAnswer(inv -> {
            Poll poll = inv.getArgument(0);
            poll.setId(55L);
            poll.setCreatedAt(Instant.now());
            return poll;
        });
        when(pollOptionRepository.save(any(PollOption.class))).thenAnswer(inv -> {
            PollOption opt = inv.getArgument(0);
            opt.setId(optIdSeq.incrementAndGet());
            return opt;
        });

        PollDtos.CreateRequest request = new PollDtos.CreateRequest();
        request.setQuestion("Preferred day?");
        request.setType(Poll.Type.SINGLE_CHOICE);
        request.setLaunchImmediately(false);
        request.setOptions(List.of("Monday", "Friday"));

        PollDtos.PollDto created = pollService.createPoll(hostCaller, request);

        assertEquals(55L, created.getId());
        assertEquals(Poll.Type.SINGLE_CHOICE, created.getType());
        assertEquals(Poll.Status.DRAFT, created.getStatus());
        assertEquals(2, created.getOptions().size());
        assertEquals("Monday", created.getOptions().get(0).getText());
        assertEquals(0, created.getOptions().get(0).getOrderIndex());
    }

    @Test
    void launchPoll_setsLaunchedStatusTimestampAndBroadcastsPollLaunched() {
        Poll draft = pollEntity(55L, Poll.Status.DRAFT, Poll.Type.SINGLE_CHOICE);
        PollOption opt1 = option(501L, draft, 0, "Monday");
        PollOption opt2 = option(502L, draft, 1, "Friday");

        when(pollRepository.findById(55L)).thenReturn(Optional.of(draft));
        when(pollRepository.save(any(Poll.class))).thenAnswer(inv -> inv.getArgument(0));
        when(pollOptionRepository.findByPollIdOrderByOptionIndexAsc(55L)).thenReturn(List.of(opt1, opt2));
        when(pollVoteRepository.findByPollIdIn(List.of(55L))).thenReturn(List.of());

        PollDtos.PollDto launched = pollService.launchPoll(hostCaller, 55L);

        assertEquals(Poll.Status.LAUNCHED, launched.getStatus());
        assertNotNull(launched.getLaunchedAt());
        verify(roomEventPublisher).broadcastPollEvent(
                eq("poll-test-123"),
                eq("poll_launched"),
                eq(100L),
                eq("Host User"),
                any(PollDtos.PollDto.class));
        verify(roomEventPublisher).broadcastRoomEvent(
                eq("poll-test-123"),
                eq("POLL_LAUNCHED"),
                eq(100L),
                eq("Host User"),
                any(PollDtos.PollDto.class));
    }

    @Test
    void submitVote_savesVoteUpsertsChangedOptionAndRejectsDuplicateVote() {
        Poll livePoll = pollEntity(55L, Poll.Status.LAUNCHED, Poll.Type.SINGLE_CHOICE);
        PollOption opt1 = option(501L, livePoll, 0, "Monday");
        PollOption opt2 = option(502L, livePoll, 1, "Friday");

        when(pollRepository.findById(55L)).thenReturn(Optional.of(livePoll));
        when(pollOptionRepository.findByPollIdOrderByOptionIndexAsc(55L)).thenReturn(List.of(opt1, opt2));
        when(pollVoteRepository.findByPollIdAndParticipantId(55L, 101L)).thenReturn(List.of());
        when(pollVoteRepository.save(any(PollVote.class))).thenAnswer(inv -> inv.getArgument(0));

        PollVote savedVote = PollVote.builder().id(901L).poll(livePoll).option(opt1).participant(guestOne).build();
        when(pollVoteRepository.findByPollIdIn(List.of(55L))).thenReturn(List.of(savedVote));

        PollDtos.VoteRequest initialReq = new PollDtos.VoteRequest();
        initialReq.setOptionId(501L);
        PollDtos.PollDto afterVote = pollService.submitVote(guestOneCaller, 55L, initialReq);

        assertEquals(1, afterVote.getTotalVoters());
        assertEquals(List.of(501L), afterVote.getMySelectedOptionIds());
        verify(roomEventPublisher).broadcastPollEvent(
                eq("poll-test-123"),
                eq("poll_update"),
                eq(101L),
                eq("Alice"),
                any(PollDtos.PollDto.class));

        // Submitting the identical option again must be rejected as a duplicate vote
        when(pollVoteRepository.findByPollIdAndParticipantId(55L, 101L)).thenReturn(List.of(savedVote));
        PollDtos.VoteRequest duplicateReq = new PollDtos.VoteRequest();
        duplicateReq.setOptionId(501L);

        ResponseStatusException duplicateEx = assertThrows(
                ResponseStatusException.class,
                () -> pollService.submitVote(guestOneCaller, 55L, duplicateReq));
        assertEquals(HttpStatus.CONFLICT, duplicateEx.getStatusCode());

        // Selecting a different option upserts seamlessly
        PollDtos.VoteRequest upsertReq = new PollDtos.VoteRequest();
        upsertReq.setOptionId(502L);
        pollService.submitVote(guestOneCaller, 55L, upsertReq);
        verify(pollVoteRepository).deleteByPollIdAndParticipantId(55L, 101L);
    }

    @Test
    void endPoll_andGetResults_computePercentagesAndProtectVoterNamesForNonHosts() {
        Poll livePoll = pollEntity(55L, Poll.Status.LAUNCHED, Poll.Type.SINGLE_CHOICE);
        PollOption opt1 = option(501L, livePoll, 0, "Monday");
        PollOption opt2 = option(502L, livePoll, 1, "Friday");

        List<PollVote> votes = List.of(
                PollVote.builder().id(1L).poll(livePoll).option(opt1).participant(hostParticipant).build(),
                PollVote.builder().id(2L).poll(livePoll).option(opt1).participant(guestOne).build(),
                PollVote.builder().id(3L).poll(livePoll).option(opt2).participant(guestTwo).build()
        );

        when(pollRepository.findById(55L)).thenReturn(Optional.of(livePoll));
        when(pollRepository.save(any(Poll.class))).thenAnswer(inv -> inv.getArgument(0));
        when(pollOptionRepository.findByPollIdOrderByOptionIndexAsc(55L)).thenReturn(List.of(opt1, opt2));
        when(pollVoteRepository.findByPollIdIn(List.of(55L))).thenReturn(votes);

        PollDtos.PollDto ended = pollService.endPoll(hostCaller, 55L);
        assertEquals(Poll.Status.ENDED, ended.getStatus());
        assertNotNull(ended.getEndedAt());
        verify(roomEventPublisher).broadcastPollEvent(
                eq("poll-test-123"),
                eq("poll_ended"),
                eq(100L),
                eq("Host User"),
                any(PollDtos.PollDto.class));

        PollDtos.PollResultsDto hostResults = pollService.getResults(meeting, 55L, true);
        assertEquals(3, hostResults.getTotalVotes());
        assertEquals(3, hostResults.getTotalVoters());
        assertEquals(2, hostResults.getOptions().get(0).getVoteCount());
        assertEquals(66.7, hostResults.getOptions().get(0).getPercentage());
        assertEquals(List.of("Host User", "Alice"), hostResults.getOptions().get(0).getVoters());
        assertEquals(33.3, hostResults.getOptions().get(1).getPercentage());
        assertEquals(List.of("Bob"), hostResults.getOptions().get(1).getVoters());

        PollDtos.PollResultsDto participantResults = pollService.getResults(meeting, 55L, false);
        assertNull(participantResults.getOptions().get(0).getVoters());
        assertNull(participantResults.getOptions().get(1).getVoters());
    }

    private MeetingParticipant participant(Long id, String name, MeetingParticipant.Role role) {
        return MeetingParticipant.builder()
                .id(id)
                .meeting(meeting)
                .displayName(name)
                .role(role)
                .status(MeetingParticipant.Status.ADMITTED)
                .build();
    }

    private Poll pollEntity(Long id, Poll.Status status, Poll.Type type) {
        return Poll.builder()
                .id(id)
                .meeting(meeting)
                .createdBy(hostUser)
                .createdByParticipantId(hostParticipant.getId())
                .question("Preferred day?")
                .type(type)
                .allowMultiple(type == Poll.Type.MULTIPLE_CHOICE)
                .status(status)
                .createdAt(Instant.now())
                .build();
    }

    private PollOption option(Long id, Poll poll, int idx, String text) {
        return PollOption.builder()
                .id(id)
                .poll(poll)
                .optionIndex(idx)
                .optionText(text)
                .build();
    }
}
