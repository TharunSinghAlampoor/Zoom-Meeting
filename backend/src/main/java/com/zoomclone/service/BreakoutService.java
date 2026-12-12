package com.zoomclone.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zoomclone.dto.BreakoutActionRequest;
import com.zoomclone.dto.BreakoutDtos;
import com.zoomclone.entity.BreakoutAssignment;
import com.zoomclone.entity.BreakoutRoom;
import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.repository.BreakoutAssignmentRepository;
import com.zoomclone.repository.BreakoutRoomRepository;
import com.zoomclone.repository.MeetingParticipantRepository;
import com.zoomclone.repository.MeetingRepository;
import com.zoomclone.security.JwtUtil;
import com.zoomclone.security.MeetingAccessHelper;
import com.zoomclone.security.StompPrincipal;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Manages up to 50 meeting breakout rooms backed by isolated LiveKit SFU rooms,
 * manual/automatic participant assignment, open/close lifecycle, STOMP signaling actions,
 * and room-wide broadcasts.
 */
@Service
public class BreakoutService {

    private static final int DEFAULT_BREAKOUT_DURATION_MINUTES = 10;

    private final BreakoutRoomRepository breakoutRoomRepository;
    private final BreakoutAssignmentRepository breakoutAssignmentRepository;
    private final MeetingParticipantRepository participantRepository;
    private final RoomEventPublisher roomEventPublisher;
    private final LiveKitService liveKitService;
    private final ObjectMapper objectMapper;
    private final JwtUtil jwtUtil;
    private final MeetingRepository meetingRepository;

    public BreakoutService(
            BreakoutRoomRepository breakoutRoomRepository,
            BreakoutAssignmentRepository breakoutAssignmentRepository,
            MeetingParticipantRepository participantRepository,
            RoomEventPublisher roomEventPublisher,
            LiveKitService liveKitService,
            ObjectMapper objectMapper) {
        this(
                breakoutRoomRepository,
                breakoutAssignmentRepository,
                participantRepository,
                roomEventPublisher,
                liveKitService,
                objectMapper,
                null,
                null);
    }

    @Autowired
    public BreakoutService(
            BreakoutRoomRepository breakoutRoomRepository,
            BreakoutAssignmentRepository breakoutAssignmentRepository,
            MeetingParticipantRepository participantRepository,
            RoomEventPublisher roomEventPublisher,
            LiveKitService liveKitService,
            ObjectMapper objectMapper,
            @Autowired(required = false) JwtUtil jwtUtil,
            @Autowired(required = false) MeetingRepository meetingRepository) {
        this.breakoutRoomRepository = breakoutRoomRepository;
        this.breakoutAssignmentRepository = breakoutAssignmentRepository;
        this.participantRepository = participantRepository;
        this.roomEventPublisher = roomEventPublisher;
        this.liveKitService = liveKitService;
        this.objectMapper = objectMapper;
        this.jwtUtil = jwtUtil;
        this.meetingRepository = meetingRepository;
    }

    @Transactional(readOnly = true)
    public BreakoutDtos.StateResponse getState(Meeting meeting) {
        return buildState(meeting, null);
    }

    @Transactional(readOnly = true)
    public BreakoutDtos.StateResponse getState(Meeting meeting, MeetingParticipant viewer) {
        return buildState(meeting, viewer);
    }

    @Transactional
    public BreakoutDtos.StateResponse createRooms(
            MeetingAccessHelper.CallerContext caller,
            BreakoutDtos.CreateRequest request) {
        Meeting meeting = caller.meeting();
        List<BreakoutRoom> existing = breakoutRoomRepository.findByMeetingIdOrderByRoomIndexAsc(meeting.getId());
        for (BreakoutRoom room : existing) {
            if (room.getStatus() == BreakoutRoom.Status.OPEN && isNonBlank(room.getLivekitRoomName())) {
                liveKitService.deleteRoomSafely(room.getLivekitRoomName());
            }
        }

        breakoutAssignmentRepository.deleteAllByMeetingId(meeting.getId());
        breakoutRoomRepository.deleteByMeetingId(meeting.getId());

        List<BreakoutRoom> created = new ArrayList<>();
        for (int i = 0; i < request.getCount(); i++) {
            int roomIndex = i + 1;
            String customName = (request.getNames() != null && i < request.getNames().size()
                    && isNonBlank(request.getNames().get(i)))
                    ? request.getNames().get(i).trim()
                    : "Breakout Room " + roomIndex;
            created.add(breakoutRoomRepository.save(BreakoutRoom.builder()
                    .meeting(meeting)
                    .roomIndex(roomIndex)
                    .name(customName)
                    .livekitRoomName(breakoutRoomSlug(meeting.getMeetingCode(), roomIndex))
                    .status(BreakoutRoom.Status.CREATED)
                    .build()));
        }

        if ("auto".equalsIgnoreCase(request.getAssignmentMode())) {
            distributeEvenly(meeting, created);
        }

        BreakoutDtos.StateResponse publicState = buildState(meeting, null);
        publishRoomEvent(
                meeting.getMeetingCode(),
                "BREAKOUT_UPDATED",
                caller.participantId(),
                callerDisplayName(caller),
                publicState);
        return buildState(meeting, caller.participant());
    }

    @Transactional
    public BreakoutDtos.StateResponse assignParticipants(
            MeetingAccessHelper.CallerContext caller,
            BreakoutDtos.AssignRequest request) {
        Meeting meeting = caller.meeting();
        List<BreakoutRoom> rooms = breakoutRoomRepository.findByMeetingIdOrderByRoomIndexAsc(meeting.getId());
        if (rooms.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Create breakout rooms first");
        }

        Map<Long, BreakoutRoom> roomById = rooms.stream()
                .collect(Collectors.toMap(BreakoutRoom::getId, Function.identity()));
        List<TouchedAssignment> touched = new ArrayList<>();

        if (Boolean.TRUE.equals(request.getAutoAssign())) {
            breakoutAssignmentRepository.deleteAllByMeetingId(meeting.getId());
            touched.addAll(distributeEvenly(meeting, rooms));
        } else if (request.getAssignments() != null && !request.getAssignments().isEmpty()) {
            for (BreakoutDtos.AssignmentItem item : request.getAssignments()) {
                touched.add(assignSingle(meeting, item.getParticipantId(), item.getRoomId(), roomById));
            }
        } else if (request.getParticipantId() != null) {
            touched.add(assignSingle(meeting, request.getParticipantId(), request.getBreakoutRoomId(), roomById));
        } else {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Provide autoAssign=true, assignments list, or participantId");
        }

        boolean anyOpen = rooms.stream().anyMatch(r -> r.getStatus() == BreakoutRoom.Status.OPEN);
        if (anyOpen) {
            for (TouchedAssignment change : touched) {
                boolean activeInRoom = change.room() != null && change.room().getStatus() == BreakoutRoom.Status.OPEN;
                roomEventPublisher.setBreakoutAssignment(
                        change.participant().getId(),
                        activeInRoom ? change.room().getLivekitRoomName() : null);
                BreakoutDtos.MyAssignmentDto assignmentDto = activeInRoom
                        ? buildMyAssignment(change.participant(), change.room())
                        : BreakoutDtos.MyAssignmentDto.builder().build();
                roomEventPublisher.sendUserHostAction(
                        change.participant().getId(),
                        meeting.getMeetingCode(),
                        "BREAKOUT_ASSIGNED",
                        change.participant().getDisplayName(),
                        assignmentDto);
            }
        }

        BreakoutDtos.StateResponse publicState = buildState(meeting, null);
        publishToMainAndOpenBreakouts(
                meeting.getMeetingCode(),
                rooms,
                "BREAKOUT_UPDATED",
                caller.participantId(),
                callerDisplayName(caller),
                publicState,
                false);
        return buildState(meeting, caller.participant());
    }

    @Transactional
    public BreakoutDtos.StateResponse assignParticipant(
            MeetingAccessHelper.CallerContext caller,
            BreakoutDtos.AssignRequest request) {
        return assignParticipants(caller, request);
    }

    @Transactional
    public BreakoutDtos.StateResponse openRooms(MeetingAccessHelper.CallerContext caller) {
        return openRooms(caller, DEFAULT_BREAKOUT_DURATION_MINUTES);
    }

    @Transactional
    public BreakoutDtos.StateResponse openRooms(
            MeetingAccessHelper.CallerContext caller,
            Integer durationMinutes) {
        Meeting meeting = caller.meeting();
        List<BreakoutRoom> rooms = breakoutRoomRepository.findByMeetingIdOrderByRoomIndexAsc(meeting.getId());
        if (rooms.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Create breakout rooms first");
        }

        int validMinutes = durationMinutes != null && durationMinutes > 0
                ? Math.min(180, durationMinutes)
                : DEFAULT_BREAKOUT_DURATION_MINUTES;
        Instant closesAt = Instant.now().plus(Duration.ofMinutes(validMinutes));

        for (BreakoutRoom room : rooms) {
            if (!isNonBlank(room.getLivekitRoomName())) {
                room.setLivekitRoomName(breakoutRoomSlug(meeting.getMeetingCode(), room.getRoomIndex()));
            }
            room.setStatus(BreakoutRoom.Status.OPEN);
            room.setClosedAt(null);
            room.setClosesAt(closesAt);
            liveKitService.ensureRoomCreatedSafely(room.getLivekitRoomName());
        }
        breakoutRoomRepository.saveAll(rooms);

        List<BreakoutAssignment> assignments = breakoutAssignmentRepository.findAllByMeetingId(meeting.getId());
        List<BreakoutDtos.ParticipantTokenDto> participantTokens = new ArrayList<>();
        for (BreakoutAssignment ba : assignments) {
            BreakoutDtos.MyAssignmentDto myAssignment = buildMyAssignment(ba.getParticipant(), ba.getBreakoutRoom());
            roomEventPublisher.setBreakoutAssignment(
                    ba.getParticipant().getId(),
                    myAssignment.getLivekitRoomName());
            participantTokens.add(BreakoutDtos.ParticipantTokenDto.builder()
                    .participantId(ba.getParticipant().getId())
                    .displayName(ba.getParticipant().getDisplayName())
                    .roomId(myAssignment.getRoomId())
                    .roomName(myAssignment.getRoomName())
                    .breakoutRoom(myAssignment.getLivekitRoomName())
                    .token(myAssignment.getToken())
                    .signalingToken(myAssignment.getSignalingToken())
                    .build());
            roomEventPublisher.sendUserHostAction(
                    ba.getParticipant().getId(),
                    meeting.getMeetingCode(),
                    "BREAKOUT_ASSIGNED",
                    ba.getParticipant().getDisplayName(),
                    myAssignment);
        }

        BreakoutDtos.StateResponse publicState = buildState(meeting, null);
        publishRoomEvent(
                meeting.getMeetingCode(),
                "BREAKOUT_OPENED",
                caller.participantId(),
                callerDisplayName(caller),
                publicState);

        BreakoutDtos.StateResponse hostResponse = buildState(meeting, caller.participant());
        hostResponse.setParticipantTokens(participantTokens);
        return hostResponse;
    }

    @Transactional
    public BreakoutDtos.StateResponse closeRooms(MeetingAccessHelper.CallerContext caller) {
        Meeting meeting = caller.meeting();
        List<BreakoutRoom> rooms = breakoutRoomRepository.findByMeetingIdOrderByRoomIndexAsc(meeting.getId());
        Instant now = Instant.now();
        List<String> previouslyOpenSlugs = new ArrayList<>();

        for (BreakoutRoom room : rooms) {
            if (isNonBlank(room.getLivekitRoomName())) {
                previouslyOpenSlugs.add(room.getLivekitRoomName());
                liveKitService.deleteRoomSafely(room.getLivekitRoomName());
            }
            room.setStatus(BreakoutRoom.Status.CLOSED);
            room.setClosedAt(now);
            room.setClosesAt(null);
        }
        breakoutRoomRepository.saveAll(rooms);
        roomEventPublisher.clearBreakoutAssignmentsForMeeting(meeting.getMeetingCode());

        BreakoutDtos.StateResponse publicState = buildState(meeting, null);
        publishRoomEvent(
                meeting.getMeetingCode(),
                "BREAKOUT_CLOSED",
                caller.participantId(),
                callerDisplayName(caller),
                publicState);
        for (String slug : previouslyOpenSlugs) {
            publishRoomEvent(
                    slug,
                    "BREAKOUT_CLOSED",
                    caller.participantId(),
                    callerDisplayName(caller),
                    publicState);
        }
        return buildState(meeting, caller.participant());
    }

    @Transactional(readOnly = true)
    public void broadcastMessage(MeetingAccessHelper.CallerContext caller, String message) {
        if (!isNonBlank(message)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Broadcast message cannot be empty");
        }
        Meeting meeting = caller.meeting();
        String trimmed = message.trim();
        String senderName = callerDisplayName(caller);

        String dataJson = serializeBroadcastPacket(meeting.getMeetingCode(), senderName, trimmed);
        List<BreakoutRoom> rooms = breakoutRoomRepository.findByMeetingIdOrderByRoomIndexAsc(meeting.getId());
        for (BreakoutRoom room : rooms) {
            if (room.getStatus() == BreakoutRoom.Status.OPEN && isNonBlank(room.getLivekitRoomName())) {
                liveKitService.sendDataToRoomSafely(room.getLivekitRoomName(), dataJson);
            }
        }

        Map<String, Object> payload = Map.of("message", trimmed);
        publishToMainAndOpenBreakouts(
                meeting.getMeetingCode(),
                rooms,
                "BREAKOUT_BROADCAST",
                caller.participantId(),
                senderName,
                payload,
                true);
    }

    @Transactional
    public BreakoutDtos.StateResponse handleStompBreakoutAction(
            String code,
            StompPrincipal principal,
            BreakoutActionRequest request) {
        if (principal == null || request == null || request.getType() == null) {
            throw new IllegalArgumentException("Valid principal and breakout action type are required");
        }
        MeetingAccessHelper.CallerContext hostCaller = resolveHostCallerFromStomp(code, principal);
        return switch (request.getType()) {
            case OPEN -> openRooms(hostCaller, request.getDurationMinutes());
            case CLOSE -> closeRooms(hostCaller);
            case BROADCAST -> {
                broadcastMessage(hostCaller, request.getMessage());
                yield getState(hostCaller.meeting(), hostCaller.participant());
            }
        };
    }

    @Transactional
    public BreakoutDtos.StateResponse joinRoomAsHost(
            MeetingAccessHelper.CallerContext caller,
            Long roomId) {
        if (caller.participantId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Host must join the room before switching breakout rooms");
        }
        return assignParticipants(caller, new BreakoutDtos.AssignRequest(
                caller.participantId(),
                roomId != null && roomId > 0 ? roomId : null));
    }

    private List<TouchedAssignment> distributeEvenly(Meeting meeting, List<BreakoutRoom> rooms) {
        List<MeetingParticipant> admittedNonHost = participantRepository
                .findByMeetingIdAndStatusIn(meeting.getId(), List.of(MeetingParticipant.Status.ADMITTED))
                .stream()
                .filter(p -> p.getRole() != MeetingParticipant.Role.HOST)
                .toList();

        List<TouchedAssignment> saved = new ArrayList<>();
        for (int i = 0; i < admittedNonHost.size(); i++) {
            MeetingParticipant participant = admittedNonHost.get(i);
            BreakoutRoom targetRoom = rooms.get(i % rooms.size());
            breakoutAssignmentRepository.save(BreakoutAssignment.builder()
                    .breakoutRoom(targetRoom)
                    .participant(participant)
                    .build());
            saved.add(new TouchedAssignment(participant, targetRoom));
        }
        return saved;
    }

    private TouchedAssignment assignSingle(
            Meeting meeting,
            Long participantId,
            Long roomId,
            Map<Long, BreakoutRoom> roomById) {
        MeetingParticipant participant = participantRepository
                .findByIdAndMeetingMeetingCode(participantId, meeting.getMeetingCode())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Participant not found"));

        breakoutAssignmentRepository.deleteByMeetingIdAndParticipantId(meeting.getId(), participant.getId());

        BreakoutRoom targetRoom = null;
        if (roomId != null) {
            targetRoom = roomById.get(roomId);
            if (targetRoom == null) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Breakout room not found");
            }
            breakoutAssignmentRepository.save(BreakoutAssignment.builder()
                    .breakoutRoom(targetRoom)
                    .participant(participant)
                    .build());
        }
        return new TouchedAssignment(participant, targetRoom);
    }

    private BreakoutDtos.StateResponse buildState(Meeting meeting, MeetingParticipant viewer) {
        List<BreakoutRoom> rooms = breakoutRoomRepository.findByMeetingIdOrderByRoomIndexAsc(meeting.getId());
        List<BreakoutAssignment> assignments = breakoutAssignmentRepository.findAllByMeetingId(meeting.getId());

        Map<Long, List<BreakoutDtos.AssignedPeerDto>> grouped = new LinkedHashMap<>();
        for (BreakoutRoom room : rooms) {
            grouped.put(room.getId(), new ArrayList<>());
        }

        BreakoutRoom viewerOpenRoom = null;
        for (BreakoutAssignment ba : assignments) {
            grouped.computeIfAbsent(ba.getBreakoutRoom().getId(), k -> new ArrayList<>())
                    .add(BreakoutDtos.AssignedPeerDto.builder()
                            .participantId(ba.getParticipant().getId())
                            .displayName(ba.getParticipant().getDisplayName())
                            .build());
            if (viewer != null
                    && ba.getParticipant().getId().equals(viewer.getId())
                    && ba.getBreakoutRoom().getStatus() == BreakoutRoom.Status.OPEN) {
                viewerOpenRoom = ba.getBreakoutRoom();
            }
        }

        boolean anyOpen = rooms.stream().anyMatch(r -> r.getStatus() == BreakoutRoom.Status.OPEN);
        Instant closesAt = rooms.stream()
                .filter(r -> r.getStatus() == BreakoutRoom.Status.OPEN && r.getClosesAt() != null)
                .map(BreakoutRoom::getClosesAt)
                .findFirst()
                .orElse(null);

        List<BreakoutDtos.RoomDto> roomDtos = rooms.stream()
                .map(r -> {
                    List<BreakoutDtos.AssignedPeerDto> peers = grouped.getOrDefault(r.getId(), List.of());
                    return BreakoutDtos.RoomDto.builder()
                            .id(r.getId())
                            .roomIndex(r.getRoomIndex())
                            .name(r.getName())
                            .livekitRoomName(r.getLivekitRoomName())
                            .status(r.getStatus())
                            .closedAt(r.getClosedAt())
                            .participantCount(peers.size())
                            .participants(peers)
                            .build();
                })
                .toList();

        BreakoutDtos.MyAssignmentDto myAssignment = (viewer != null && viewerOpenRoom != null)
                ? buildMyAssignment(viewer, viewerOpenRoom)
                : null;

        return BreakoutDtos.StateResponse.builder()
                .meetingCode(meeting.getMeetingCode())
                .open(anyOpen)
                .closesAt(closesAt)
                .rooms(roomDtos)
                .myAssignment(myAssignment)
                .build();
    }

    private BreakoutDtos.MyAssignmentDto buildMyAssignment(MeetingParticipant participant, BreakoutRoom room) {
        String lkRoomName = isNonBlank(room.getLivekitRoomName())
                ? room.getLivekitRoomName()
                : breakoutRoomSlug(room.getMeeting().getMeetingCode(), room.getRoomIndex());
        String lkToken = liveKitService.canIssueTokens()
                ? liveKitService.generateParticipantToken(
                        participant.getId(),
                        participant.getDisplayName(),
                        participant.getRole(),
                        lkRoomName)
                : null;
        String wsToken = jwtUtil != null
                ? jwtUtil.generateJoinToken(participant.getId(), lkRoomName, participant.getRole())
                : null;
        return BreakoutDtos.MyAssignmentDto.builder()
                .roomId(room.getId())
                .roomIndex(room.getRoomIndex())
                .roomName(room.getName())
                .breakoutRoom(lkRoomName)
                .livekitRoomName(lkRoomName)
                .token(lkToken)
                .breakoutToken(lkToken)
                .signalingToken(wsToken)
                .livekitUrl(liveKitService.getClientWebSocketUrl())
                .closesAt(room.getClosesAt())
                .build();
    }

    private MeetingAccessHelper.CallerContext resolveHostCallerFromStomp(String code, StompPrincipal principal) {
        String baseCode = JwtUtil.extractBaseMeetingCode(code);
        Meeting meeting = meetingRepository != null
                ? meetingRepository.findByMeetingCode(baseCode).orElse(null)
                : null;
        MeetingParticipant participant;
        if (JwtUtil.TOKEN_TYPE_JOIN.equals(principal.getTokenType())) {
            participant = participantRepository
                    .findByIdAndMeetingMeetingCode(principal.getParticipantId(), baseCode)
                    .orElseThrow(() -> new AccessDeniedException("Participant not found in meeting"));
        } else {
            participant = participantRepository
                    .findFirstByMeetingMeetingCodeAndUserIdOrderByJoinedAtDesc(baseCode, principal.getUserId())
                    .orElseThrow(() -> new AccessDeniedException("Host participant not found in meeting"));
        }
        if (participant.getRole() != MeetingParticipant.Role.HOST) {
            throw new AccessDeniedException("Only the meeting host can manage breakout rooms");
        }
        Meeting resolvedMeeting = meeting != null ? meeting : participant.getMeeting();
        Long userId = participant.getUser() != null ? participant.getUser().getId() : principal.getUserId();
        return new MeetingAccessHelper.CallerContext(resolvedMeeting, userId, participant);
    }

    private void publishToMainAndOpenBreakouts(
            String mainCode,
            List<BreakoutRoom> rooms,
            String type,
            Long participantId,
            String displayName,
            Object payload,
            boolean openOnly) {
        publishRoomEvent(mainCode, type, participantId, displayName, payload);
        for (BreakoutRoom room : rooms) {
            if (isNonBlank(room.getLivekitRoomName())
                    && (!openOnly || room.getStatus() == BreakoutRoom.Status.OPEN)) {
                publishRoomEvent(room.getLivekitRoomName(), type, participantId, displayName, payload);
            }
        }
    }

    private String serializeBroadcastPacket(String meetingCode, String senderName, String message) {
        try {
            return objectMapper.writeValueAsString(Map.of(
                    "type", "BREAKOUT_BROADCAST",
                    "meetingCode", meetingCode,
                    "senderName", senderName,
                    "message", message));
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Unable to serialize breakout broadcast packet", ex);
        }
    }

    private void publishRoomEvent(
            String meetingCode,
            String type,
            Long participantId,
            String displayName,
            Object payload) {
        roomEventPublisher.broadcastRoomEvent(meetingCode, type, participantId, displayName, payload);
    }

    private static String breakoutRoomSlug(String meetingCode, int roomIndex) {
        return meetingCode + "-breakout-" + roomIndex;
    }

    private static String callerDisplayName(MeetingAccessHelper.CallerContext caller) {
        return caller.participant() != null ? caller.participant().getDisplayName() : "Host";
    }

    private static boolean isNonBlank(String value) {
        return value != null && !value.isBlank();
    }

    private record TouchedAssignment(MeetingParticipant participant, BreakoutRoom room) {
    }
}
