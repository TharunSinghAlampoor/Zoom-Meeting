package com.zoomclone.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zoomclone.dto.BreakoutActionRequest;
import com.zoomclone.dto.BreakoutDtos;
import com.zoomclone.entity.BreakoutAssignment;
import com.zoomclone.entity.BreakoutRoom;
import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.entity.User;
import com.zoomclone.repository.BreakoutAssignmentRepository;
import com.zoomclone.repository.BreakoutRoomRepository;
import com.zoomclone.repository.MeetingParticipantRepository;
import com.zoomclone.security.MeetingAccessHelper;
import com.zoomclone.security.StompPrincipal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.access.AccessDeniedException;

import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class BreakoutRoomServiceTest {

    @Mock
    private BreakoutRoomRepository breakoutRoomRepository;

    @Mock
    private BreakoutAssignmentRepository breakoutAssignmentRepository;

    @Mock
    private MeetingParticipantRepository participantRepository;

    @Mock
    private RoomEventPublisher roomEventPublisher;

    @Mock
    private LiveKitService liveKitService;

    private ObjectMapper objectMapper;
    private BreakoutService breakoutService;

    private Meeting meeting;
    private MeetingParticipant hostParticipant;
    private MeetingParticipant guestOne;
    private MeetingParticipant guestTwo;
    private MeetingParticipant guestThree;
    private MeetingParticipant guestFour;
    private MeetingAccessHelper.CallerContext hostCaller;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        breakoutService = new BreakoutService(
                breakoutRoomRepository,
                breakoutAssignmentRepository,
                participantRepository,
                roomEventPublisher,
                liveKitService,
                objectMapper
        );

        User hostUser = User.builder().id(1L).email("host@example.com").name("Host User").build();
        meeting = Meeting.builder()
                .id(10L)
                .meetingCode("abc-def-ghi")
                .title("Breakout Unit Test")
                .host(hostUser)
                .status(Meeting.Status.ACTIVE)
                .build();

        hostParticipant = participant(100L, "Host User", MeetingParticipant.Role.HOST);
        guestOne = participant(101L, "Alice", MeetingParticipant.Role.PARTICIPANT);
        guestTwo = participant(102L, "Bob", MeetingParticipant.Role.PARTICIPANT);
        guestThree = participant(103L, "Charlie", MeetingParticipant.Role.PARTICIPANT);
        guestFour = participant(104L, "Diana", MeetingParticipant.Role.PARTICIPANT);
        hostCaller = new MeetingAccessHelper.CallerContext(meeting, 1L, hostParticipant);

        lenient().when(liveKitService.canIssueTokens()).thenReturn(false);
    }

    @Test
    void createRooms_createsNamedRoomsWithLiveKitSlugsAndAutoAssignsEvenly() {
        AtomicLong roomIdSeq = new AtomicLong(200L);
        when(breakoutRoomRepository.findByMeetingIdOrderByRoomIndexAsc(10L)).thenReturn(List.of());
        when(breakoutRoomRepository.save(any(BreakoutRoom.class))).thenAnswer(inv -> {
            BreakoutRoom room = inv.getArgument(0);
            room.setId(roomIdSeq.incrementAndGet());
            return room;
        });
        when(participantRepository.findByMeetingIdAndStatusIn(10L, List.of(MeetingParticipant.Status.ADMITTED)))
                .thenReturn(List.of(hostParticipant, guestOne, guestTwo, guestThree, guestFour));

        BreakoutDtos.CreateRequest request = new BreakoutDtos.CreateRequest(2, "auto", List.of("Room A", "Room B"));
        BreakoutDtos.StateResponse state = breakoutService.createRooms(hostCaller, request);

        assertEquals("abc-def-ghi", state.getMeetingCode());
        assertFalse(state.isOpen());

        ArgumentCaptor<BreakoutRoom> roomCaptor = ArgumentCaptor.forClass(BreakoutRoom.class);
        verify(breakoutRoomRepository, times(2)).save(roomCaptor.capture());
        List<BreakoutRoom> savedRooms = roomCaptor.getAllValues();
        assertEquals("Room A", savedRooms.get(0).getName());
        assertEquals("abc-def-ghi-breakout-1", savedRooms.get(0).getLivekitRoomName());
        assertEquals("Room B", savedRooms.get(1).getName());
        assertEquals("abc-def-ghi-breakout-2", savedRooms.get(1).getLivekitRoomName());

        ArgumentCaptor<BreakoutAssignment> assignCaptor = ArgumentCaptor.forClass(BreakoutAssignment.class);
        verify(breakoutAssignmentRepository, times(4)).save(assignCaptor.capture());
        long room1Count = assignCaptor.getAllValues().stream()
                .filter(a -> a.getBreakoutRoom().getRoomIndex() == 1)
                .count();
        long room2Count = assignCaptor.getAllValues().stream()
                .filter(a -> a.getBreakoutRoom().getRoomIndex() == 2)
                .count();
        assertEquals(2L, room1Count);
        assertEquals(2L, room2Count);

        verify(roomEventPublisher).broadcastRoomEvent(
                eq("abc-def-ghi"),
                eq("BREAKOUT_UPDATED"),
                eq(100L),
                eq("Host User"),
                any(BreakoutDtos.StateResponse.class));
    }

    @Test
    void assignParticipants_handlesBatchAssignmentsAndAutoAssign() {
        BreakoutRoom room1 = breakoutRoom(201L, 1, "Breakout Room 1", BreakoutRoom.Status.CREATED);
        BreakoutRoom room2 = breakoutRoom(202L, 2, "Breakout Room 2", BreakoutRoom.Status.CREATED);

        when(breakoutRoomRepository.findByMeetingIdOrderByRoomIndexAsc(10L)).thenReturn(List.of(room1, room2));
        when(participantRepository.findByIdAndMeetingMeetingCode(101L, "abc-def-ghi")).thenReturn(Optional.of(guestOne));
        when(participantRepository.findByIdAndMeetingMeetingCode(102L, "abc-def-ghi")).thenReturn(Optional.of(guestTwo));

        BreakoutDtos.AssignRequest batchReq = new BreakoutDtos.AssignRequest();
        batchReq.setAssignments(List.of(
                new BreakoutDtos.AssignmentItem(101L, 202L),
                new BreakoutDtos.AssignmentItem(102L, 201L)
        ));

        breakoutService.assignParticipants(hostCaller, batchReq);

        verify(breakoutAssignmentRepository).deleteByMeetingIdAndParticipantId(10L, 101L);
        verify(breakoutAssignmentRepository).deleteByMeetingIdAndParticipantId(10L, 102L);
        verify(breakoutAssignmentRepository, times(2)).save(any(BreakoutAssignment.class));

        when(participantRepository.findByMeetingIdAndStatusIn(10L, List.of(MeetingParticipant.Status.ADMITTED)))
                .thenReturn(List.of(guestOne, guestTwo));

        BreakoutDtos.AssignRequest autoReq = new BreakoutDtos.AssignRequest();
        autoReq.setAutoAssign(true);
        breakoutService.assignParticipants(hostCaller, autoReq);

        verify(breakoutAssignmentRepository).deleteAllByMeetingId(10L);
    }

    @Test
    void openRooms_createsLiveKitRoomsMintsBreakoutTokensAndNotifiesPeers() {
        BreakoutRoom room1 = breakoutRoom(201L, 1, "Breakout Room 1", BreakoutRoom.Status.CREATED);
        BreakoutRoom room2 = breakoutRoom(202L, 2, "Breakout Room 2", BreakoutRoom.Status.CREATED);

        BreakoutAssignment a1 = BreakoutAssignment.builder().id(1L).breakoutRoom(room1).participant(guestOne).build();
        BreakoutAssignment a2 = BreakoutAssignment.builder().id(2L).breakoutRoom(room2).participant(guestTwo).build();

        when(breakoutRoomRepository.findByMeetingIdOrderByRoomIndexAsc(10L)).thenReturn(List.of(room1, room2));
        when(breakoutAssignmentRepository.findAllByMeetingId(10L)).thenReturn(List.of(a1, a2));
        when(liveKitService.canIssueTokens()).thenReturn(true);
        when(liveKitService.getClientWebSocketUrl()).thenReturn("wss://demo.livekit.cloud");
        when(liveKitService.generateParticipantToken(101L, "Alice", MeetingParticipant.Role.PARTICIPANT, "abc-def-ghi-breakout-1"))
                .thenReturn("jwt-room-1");
        when(liveKitService.generateParticipantToken(102L, "Bob", MeetingParticipant.Role.PARTICIPANT, "abc-def-ghi-breakout-2"))
                .thenReturn("jwt-room-2");

        BreakoutDtos.StateResponse state = breakoutService.openRooms(hostCaller);

        assertTrue(state.isOpen());
        assertEquals(BreakoutRoom.Status.OPEN, room1.getStatus());
        assertEquals(BreakoutRoom.Status.OPEN, room2.getStatus());
        assertNull(room1.getClosedAt());
        verify(liveKitService).ensureRoomCreatedSafely("abc-def-ghi-breakout-1");
        verify(liveKitService).ensureRoomCreatedSafely("abc-def-ghi-breakout-2");

        ArgumentCaptor<BreakoutDtos.MyAssignmentDto> assignmentCaptor = ArgumentCaptor.forClass(BreakoutDtos.MyAssignmentDto.class);
        verify(roomEventPublisher).sendUserHostAction(
                eq(101L),
                eq("abc-def-ghi"),
                eq("BREAKOUT_ASSIGNED"),
                eq("Alice"),
                assignmentCaptor.capture());
        assertEquals("jwt-room-1", assignmentCaptor.getValue().getBreakoutToken());
        assertEquals("abc-def-ghi-breakout-1", assignmentCaptor.getValue().getLivekitRoomName());

        verify(roomEventPublisher).sendUserHostAction(
                eq(102L),
                eq("abc-def-ghi"),
                eq("BREAKOUT_ASSIGNED"),
                eq("Bob"),
                any(BreakoutDtos.MyAssignmentDto.class));

        verify(roomEventPublisher).broadcastRoomEvent(
                eq("abc-def-ghi"),
                eq("BREAKOUT_OPENED"),
                eq(100L),
                eq("Host User"),
                any(BreakoutDtos.StateResponse.class));
    }

    @Test
    void closeRooms_marksClosedSetsClosedAtDeletesLiveKitRoomsAndBroadcasts() {
        BreakoutRoom room1 = breakoutRoom(201L, 1, "Breakout Room 1", BreakoutRoom.Status.OPEN);
        BreakoutRoom room2 = breakoutRoom(202L, 2, "Breakout Room 2", BreakoutRoom.Status.OPEN);

        when(breakoutRoomRepository.findByMeetingIdOrderByRoomIndexAsc(10L)).thenReturn(List.of(room1, room2));
        when(breakoutAssignmentRepository.findAllByMeetingId(10L)).thenReturn(List.of());

        BreakoutDtos.StateResponse state = breakoutService.closeRooms(hostCaller);

        assertFalse(state.isOpen());
        assertEquals(BreakoutRoom.Status.CLOSED, room1.getStatus());
        assertEquals(BreakoutRoom.Status.CLOSED, room2.getStatus());
        assertNotNull(room1.getClosedAt());
        assertNotNull(room2.getClosedAt());
        verify(liveKitService).deleteRoomSafely("abc-def-ghi-breakout-1");
        verify(liveKitService).deleteRoomSafely("abc-def-ghi-breakout-2");
        verify(roomEventPublisher).broadcastRoomEvent(
                eq("abc-def-ghi"),
                eq("BREAKOUT_CLOSED"),
                eq(100L),
                eq("Host User"),
                any(BreakoutDtos.StateResponse.class));
    }

    @Test
    void broadcastMessage_sendsLiveKitDataToOpenRoomsAndStompEvent() throws Exception {
        BreakoutRoom openRoom = breakoutRoom(201L, 1, "Breakout Room 1", BreakoutRoom.Status.OPEN);
        BreakoutRoom closedRoom = breakoutRoom(202L, 2, "Breakout Room 2", BreakoutRoom.Status.CLOSED);

        when(breakoutRoomRepository.findByMeetingIdOrderByRoomIndexAsc(10L)).thenReturn(List.of(openRoom, closedRoom));

        breakoutService.broadcastMessage(hostCaller, "  Two minutes remaining  ");

        ArgumentCaptor<String> jsonCaptor = ArgumentCaptor.forClass(String.class);
        verify(liveKitService).sendDataToRoomSafely(eq("abc-def-ghi-breakout-1"), jsonCaptor.capture());
        verify(liveKitService, never()).sendDataToRoomSafely(eq("abc-def-ghi-breakout-2"), any());

        JsonNode packet = objectMapper.readTree(jsonCaptor.getValue());
        assertEquals("BREAKOUT_BROADCAST", packet.get("type").asText());
        assertEquals("Two minutes remaining", packet.get("message").asText());
        assertEquals("abc-def-ghi", packet.get("meetingCode").asText());

        verify(roomEventPublisher).broadcastRoomEvent(
                eq("abc-def-ghi"),
                eq("BREAKOUT_BROADCAST"),
                anyLong(),
                eq("Host User"),
                any());
    }

    @Test
    void handleStompBreakoutAction_routesOpenBroadcastCloseForHostAndRejectsGuest() {
        BreakoutRoom room1 = breakoutRoom(201L, 1, "Breakout Room 1", BreakoutRoom.Status.CREATED);
        when(breakoutRoomRepository.findByMeetingIdOrderByRoomIndexAsc(10L)).thenReturn(List.of(room1));
        when(breakoutAssignmentRepository.findAllByMeetingId(10L)).thenReturn(List.of());
        when(participantRepository.findByIdAndMeetingMeetingCode(100L, "abc-def-ghi"))
                .thenReturn(Optional.of(hostParticipant));
        when(participantRepository.findByIdAndMeetingMeetingCode(101L, "abc-def-ghi"))
                .thenReturn(Optional.of(guestOne));

        StompPrincipal hostPrincipal = new StompPrincipal(100L, 1L, "join", "abc-def-ghi");
        StompPrincipal guestPrincipal = new StompPrincipal(101L, null, "join", "abc-def-ghi");

        assertThrows(AccessDeniedException.class, () -> breakoutService.handleStompBreakoutAction(
                "abc-def-ghi",
                guestPrincipal,
                new BreakoutActionRequest(BreakoutActionRequest.ActionType.OPEN, null, 10)));

        BreakoutDtos.StateResponse opened = breakoutService.handleStompBreakoutAction(
                "abc-def-ghi",
                hostPrincipal,
                new BreakoutActionRequest(BreakoutActionRequest.ActionType.OPEN, null, 10));
        assertTrue(opened.isOpen());
        assertNotNull(opened.getClosesAt());

        breakoutService.handleStompBreakoutAction(
                "abc-def-ghi",
                hostPrincipal,
                new BreakoutActionRequest(BreakoutActionRequest.ActionType.BROADCAST, "Heads up", null));
        verify(roomEventPublisher).broadcastRoomEvent(
                eq("abc-def-ghi"), eq("BREAKOUT_BROADCAST"), eq(100L), eq("Host User"), any());

        BreakoutDtos.StateResponse closed = breakoutService.handleStompBreakoutAction(
                "abc-def-ghi",
                hostPrincipal,
                new BreakoutActionRequest(BreakoutActionRequest.ActionType.CLOSE, null, null));
        assertFalse(closed.isOpen());
        assertNull(closed.getClosesAt());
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

    private BreakoutRoom breakoutRoom(Long id, int index, String name, BreakoutRoom.Status status) {
        return BreakoutRoom.builder()
                .id(id)
                .meeting(meeting)
                .roomIndex(index)
                .name(name)
                .livekitRoomName("abc-def-ghi-breakout-" + index)
                .status(status)
                .build();
    }
}
