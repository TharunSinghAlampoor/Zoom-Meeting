package com.zoomclone.service;

import com.zoomclone.dto.CaptionRequest;
import com.zoomclone.dto.ChatMessageRequest;
import com.zoomclone.dto.ChatMessageResponse;
import com.zoomclone.dto.HostActionRequest;
import com.zoomclone.dto.MediaStateRequest;
import com.zoomclone.dto.RaiseHandRequest;
import com.zoomclone.dto.ReactionRequest;
import com.zoomclone.dto.RoomEventResponse;
import com.zoomclone.dto.RoomParticipantDto;
import com.zoomclone.dto.SignalMessage;
import com.zoomclone.entity.ChatMessage;
import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.entity.Recording;
import com.zoomclone.repository.ChatMessageRepository;
import com.zoomclone.repository.MeetingParticipantRepository;
import com.zoomclone.repository.MeetingRepository;
import com.zoomclone.repository.RecordingRepository;
import com.zoomclone.security.JwtUtil;
import com.zoomclone.security.StompPrincipal;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.EventListener;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicReference;

@Service
@Slf4j
public class SignalingService implements RoomEventPublisher {

    private static final Set<String> ALLOWED_SIGNAL_TYPES =
            Set.of("offer", "answer", "ice-candidate", "e2ee-key");

    private final SimpMessagingTemplate messagingTemplate;
    private final MeetingRepository meetingRepository;
    private final MeetingParticipantRepository participantRepository;
    private final ChatMessageRepository chatMessageRepository;
    private final JwtUtil jwtUtil;
    private final LiveKitService liveKitService;
    private final String configuredMediaMode;
    private final int sfuThreshold;
    private final RecordingRepository recordingRepository;
    private final EmailService emailService;

    public SignalingService(
            SimpMessagingTemplate messagingTemplate,
            MeetingRepository meetingRepository,
            MeetingParticipantRepository participantRepository,
            ChatMessageRepository chatMessageRepository) {
        this(messagingTemplate, meetingRepository, participantRepository, chatMessageRepository, null, null, "mesh", 4);
    }

    public SignalingService(
            SimpMessagingTemplate messagingTemplate,
            MeetingRepository meetingRepository,
            MeetingParticipantRepository participantRepository,
            ChatMessageRepository chatMessageRepository,
            JwtUtil jwtUtil,
            LiveKitService liveKitService,
            String configuredMediaMode,
            int sfuThreshold) {
        this(
                messagingTemplate,
                meetingRepository,
                participantRepository,
                chatMessageRepository,
                jwtUtil,
                liveKitService,
                configuredMediaMode,
                sfuThreshold,
                null,
                null);
    }

    @Autowired
    public SignalingService(
            SimpMessagingTemplate messagingTemplate,
            MeetingRepository meetingRepository,
            MeetingParticipantRepository participantRepository,
            ChatMessageRepository chatMessageRepository,
            @Autowired(required = false) JwtUtil jwtUtil,
            @Autowired(required = false) LiveKitService liveKitService,
            @Value("${app.media.mode:mesh}") String configuredMediaMode,
            @Value("${app.media.sfu-threshold:4}") int sfuThreshold,
            @Autowired(required = false) RecordingRepository recordingRepository,
            @Autowired(required = false) EmailService emailService) {
        this.messagingTemplate = messagingTemplate;
        this.meetingRepository = meetingRepository;
        this.participantRepository = participantRepository;
        this.chatMessageRepository = chatMessageRepository;
        this.jwtUtil = jwtUtil;
        this.liveKitService = liveKitService;
        this.configuredMediaMode = configuredMediaMode;
        this.sfuThreshold = sfuThreshold;
        this.recordingRepository = recordingRepository;
        this.emailService = emailService;
    }

    private final ConcurrentHashMap<String, Room> rooms = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, ActiveSession> activeSessions = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Long, String> breakoutMemberRooms = new ConcurrentHashMap<>();

    private record ActiveSession(String meetingCode, Long participantId) {
    }

    @Transactional
    public void joinRoom(String code, StompPrincipal principal, String sessionId) {
        MeetingParticipant participant = resolveJoinableParticipant(code, principal);
        if (participant.getMeeting().getStatus() == Meeting.Status.ENDED) {
            throw new IllegalStateException("Meeting has ended");
        }
        boolean wasLeft = participant.getStatus() == MeetingParticipant.Status.LEFT;
        if (wasLeft) {
            participant.setStatus(MeetingParticipant.Status.ADMITTED);
            participant.setLeftAt(null);
            participant = participantRepository.save(participant);
        }

        String avatarUrl = participant.getUser() != null ? participant.getUser().getAvatarUrl() : null;
        RoomParticipantDto dto = RoomParticipantDto.builder()
                .id(participant.getId())
                .displayName(participant.getDisplayName())
                .role(participant.getRole())
                .avatarUrl(avatarUrl)
                .micEnabled(true)
                .cameraEnabled(true)
                .handRaised(false)
                .mutedByHost(false)
                .build();

        Room room = rooms.computeIfAbsent(code, Room::new);
        boolean wasInRoom = room.containsParticipant(participant.getId());
        Room.JoinResult joinResult = room.join(dto);

        if (sessionId != null) {
            activeSessions.put(sessionId, new ActiveSession(code, participant.getId()));
        }

        messagingTemplate.convertAndSendToUser(
                String.valueOf(participant.getId()),
                "/queue/peers",
                joinResult.existingPeers());
        broadcastParticipants(code, joinResult.allParticipants());
        if (wasLeft || wasInRoom) {
            messagingTemplate.convertAndSend("/topic/room/" + code, RoomEventResponse.builder()
                    .type("PEER_JOINED")
                    .meetingCode(code)
                    .participantId(participant.getId())
                    .displayName(participant.getDisplayName())
                    .timestamp(Instant.now())
                    .build());
        }
    }

    @Transactional
    public void leaveRoom(String code, StompPrincipal principal, String sessionId) {
        Long participantId = resolveParticipantId(code, principal);
        breakoutMemberRooms.remove(participantId);
        removeParticipantAndMarkLeft(code, participantId, sessionId);
    }

    @EventListener
    @Transactional
    public void handleSessionDisconnect(SessionDisconnectEvent event) {
        String sessionId = event.getSessionId();
        ActiveSession removedSession = activeSessions.remove(sessionId);
        if (removedSession == null) {
            return;
        }

        boolean hasAnotherSession = activeSessions.values().stream()
                .anyMatch(s -> s.meetingCode().equals(removedSession.meetingCode())
                        && s.participantId().equals(removedSession.participantId()));

        if (!hasAnotherSession) {
            boolean isBreakoutRoom = JwtUtil.isBreakoutRoomCode(removedSession.meetingCode());
            boolean movingToBreakout = !isBreakoutRoom
                    && breakoutMemberRooms.containsKey(removedSession.participantId());
            if (isBreakoutRoom || movingToBreakout) {
                removeFromRoomAndBroadcast(removedSession.meetingCode(), removedSession.participantId());
            } else {
                removeParticipantAndMarkLeft(
                        removedSession.meetingCode(),
                        removedSession.participantId(),
                        null);
            }
        }
    }

    public void relaySignal(String code, StompPrincipal principal, SignalMessage message) {
        if (message.getType() == null || !ALLOWED_SIGNAL_TYPES.contains(message.getType())) {
            throw new IllegalArgumentException("Unsupported signal type: " + message.getType());
        }

        Room room = requireRoom(code);
        Long senderId = resolveParticipantIdInRoom(code, principal, room);

        if (message.getTargetId() == null || !room.containsParticipant(message.getTargetId())) {
            throw new IllegalArgumentException("Target participant is not in the room");
        }

        SignalMessage relayed = SignalMessage.builder()
                .type(message.getType())
                .targetId(message.getTargetId())
                .fromId(senderId)
                .data(message.getData())
                .build();

        messagingTemplate.convertAndSendToUser(
                String.valueOf(message.getTargetId()),
                "/queue/signal",
                relayed);
    }

    @Transactional
    public void sendChat(String code, StompPrincipal principal, ChatMessageRequest request) {
        Room room = requireRoom(code);
        Long senderId = resolveParticipantIdInRoom(code, principal, room);

        String baseCode = JwtUtil.extractBaseMeetingCode(code);
        MeetingParticipant senderParticipant = participantRepository
                .findByIdAndMeetingMeetingCode(senderId, baseCode)
                .orElseThrow(() -> new IllegalStateException("Participant not found in meeting"));

        if (senderParticipant.getStatus() != MeetingParticipant.Status.ADMITTED) {
            throw new AccessDeniedException("Only admitted participants can send chat messages");
        }

        if (request.getRecipientId() != null && !room.containsParticipant(request.getRecipientId())) {
            throw new IllegalArgumentException("Recipient participant is not in the room");
        }

        ChatMessage entity = ChatMessage.builder()
                .meeting(senderParticipant.getMeeting())
                .sender(senderParticipant.getUser())
                .senderParticipantId(senderId)
                .recipientParticipantId(request.getRecipientId())
                .senderName(senderParticipant.getDisplayName())
                .content(request.getContent().trim())
                .build();
        ChatMessage saved = chatMessageRepository.save(entity);

        ChatMessageResponse response = ChatMessageResponse.builder()
                .id(saved.getId())
                .meetingCode(code)
                .senderParticipantId(senderId)
                .senderName(saved.getSenderName())
                .recipientId(request.getRecipientId())
                .content(saved.getContent())
                .sentAt(saved.getSentAt())
                .build();

        if (request.getRecipientId() != null) {
            messagingTemplate.convertAndSendToUser(
                    String.valueOf(request.getRecipientId()),
                    "/queue/chat",
                    response);
            if (!request.getRecipientId().equals(senderId)) {
                messagingTemplate.convertAndSendToUser(
                        String.valueOf(senderId),
                        "/queue/chat",
                        response);
            }
        } else {
            messagingTemplate.convertAndSend("/topic/room/" + code + "/chat", response);
        }
    }

    public void sendReaction(String code, StompPrincipal principal, ReactionRequest request) {
        String emoji = request != null && request.getEmoji() != null ? request.getEmoji().trim() : "";
        if (emoji.isEmpty()) {
            throw new IllegalArgumentException("Emoji is required");
        }

        Room room = rooms.get(code);
        Long senderId = null;
        String displayName = null;

        if (room != null) {
            Long candidateId = resolveParticipantId(code, principal);
            Optional<RoomParticipantDto> inRoom = room.getParticipant(candidateId);
            if (inRoom.isPresent()) {
                senderId = candidateId;
                displayName = inRoom.get().getDisplayName();
            }
        }

        if (senderId == null) {
            MeetingParticipant participant = resolveAdmittedParticipant(code, principal);
            if (participant.getMeeting() != null
                    && participant.getMeeting().getStatus() == Meeting.Status.ENDED) {
                throw new IllegalStateException("Meeting has ended");
            }
            senderId = participant.getId();
            displayName = participant.getDisplayName();
        }

        RoomEventResponse event = RoomEventResponse.builder()
                .type("REACTION")
                .meetingCode(code)
                .participantId(senderId)
                .displayName(displayName)
                .emoji(emoji)
                .timestamp(Instant.now())
                .build();

        messagingTemplate.convertAndSend("/topic/room/" + code, event);
    }

    public void sendCaption(String code, StompPrincipal principal, CaptionRequest request) {
        Room room = requireRoom(code);
        Long senderId = resolveParticipantIdInRoom(code, principal, room);
        RoomParticipantDto participant = room.getParticipant(senderId)
                .orElseThrow(() -> new IllegalStateException("Participant not in room"));

        String cleanText = request.getText() != null ? request.getText().trim() : "";
        if (cleanText.isEmpty()) {
            return;
        }

        RoomEventResponse event = RoomEventResponse.builder()
                .type("CAPTION")
                .meetingCode(code)
                .participantId(senderId)
                .displayName(participant.getDisplayName())
                .captionText(cleanText)
                .captionFinal(request.isFinal())
                .timestamp(Instant.now())
                .build();

        messagingTemplate.convertAndSend("/topic/room/" + code, event);
    }

    public void raiseHand(String code, StompPrincipal principal, RaiseHandRequest request) {
        Room room = requireRoom(code);
        Long senderId = resolveParticipantIdInRoom(code, principal, room);
        RoomParticipantDto updated = room.setHandRaised(senderId, request.isRaised());

        RoomEventResponse event = RoomEventResponse.builder()
                .type("RAISE_HAND")
                .meetingCode(code)
                .participantId(senderId)
                .displayName(updated.getDisplayName())
                .handRaised(updated.isHandRaised())
                .timestamp(Instant.now())
                .build();

        messagingTemplate.convertAndSend("/topic/room/" + code, event);
    }

    public void updateMediaState(String code, StompPrincipal principal, MediaStateRequest request) {
        Room room = requireRoom(code);
        Long senderId = resolveParticipantIdInRoom(code, principal, room);
        RoomParticipantDto updated = room.updateMediaState(
                senderId,
                request.getMicEnabled(),
                request.getCameraEnabled(),
                request.getScreenSharing());

        RoomEventResponse event = RoomEventResponse.builder()
                .type("MEDIA_STATE")
                .meetingCode(code)
                .participantId(senderId)
                .displayName(updated.getDisplayName())
                .micEnabled(updated.isMicEnabled())
                .cameraEnabled(updated.isCameraEnabled())
                .screenSharing(updated.isScreenSharing())
                .timestamp(Instant.now())
                .build();

        messagingTemplate.convertAndSend("/topic/room/" + code, event);
    }

    @Transactional
    public void handleHostAction(String code, StompPrincipal principal, HostActionRequest request) {
        MeetingParticipant actor = resolveAdmittedParticipant(code, principal);
        if (actor.getRole() != MeetingParticipant.Role.HOST
                && actor.getRole() != MeetingParticipant.Role.CO_HOST) {
            throw new AccessDeniedException("Only HOST or CO_HOST can perform host actions");
        }

        Instant now = Instant.now();
        Long actorId = actor.getId();

        switch (request.getType()) {
            case MUTE -> {
                Long targetId = requireTargetId(request);
                Room room = requireRoom(code);
                RoomParticipantDto updated = room.mute(targetId);
                messagingTemplate.convertAndSendToUser(
                        String.valueOf(targetId),
                        "/queue/host-action",
                        RoomEventResponse.builder()
                                .type("MUTE")
                                .meetingCode(code)
                                .participantId(actorId)
                                .targetParticipantId(targetId)
                                .micEnabled(false)
                                .mutedByHost(true)
                                .timestamp(now)
                                .build());
                broadcastParticipants(code, room.getParticipants());
                messagingTemplate.convertAndSend("/topic/room/" + code, RoomEventResponse.builder()
                        .type("MUTE")
                        .meetingCode(code)
                        .participantId(actorId)
                        .targetParticipantId(targetId)
                        .displayName(updated.getDisplayName())
                        .micEnabled(false)
                        .mutedByHost(true)
                        .timestamp(now)
                        .build());
            }
            case UNMUTE -> {
                Long targetId = requireTargetId(request);
                Room room = requireRoom(code);
                RoomParticipantDto updated = room.unmute(targetId);
                messagingTemplate.convertAndSendToUser(
                        String.valueOf(targetId),
                        "/queue/host-action",
                        RoomEventResponse.builder()
                                .type("UNMUTE")
                                .meetingCode(code)
                                .participantId(actorId)
                                .targetParticipantId(targetId)
                                .micEnabled(true)
                                .mutedByHost(false)
                                .timestamp(now)
                                .build());
                broadcastParticipants(code, room.getParticipants());
                messagingTemplate.convertAndSend("/topic/room/" + code, RoomEventResponse.builder()
                        .type("UNMUTE")
                        .meetingCode(code)
                        .participantId(actorId)
                        .targetParticipantId(targetId)
                        .displayName(updated.getDisplayName())
                        .micEnabled(true)
                        .mutedByHost(false)
                        .timestamp(now)
                        .build());
            }
            case MUTE_ALL -> {
                Room room = requireRoom(code);
                List<RoomParticipantDto> participants = room.muteAllExcept(actorId);
                for (RoomParticipantDto p : participants) {
                    if (!p.getId().equals(actorId)) {
                        messagingTemplate.convertAndSendToUser(
                                String.valueOf(p.getId()),
                                "/queue/host-action",
                                RoomEventResponse.builder()
                                        .type("MUTE_ALL")
                                        .meetingCode(code)
                                        .participantId(actorId)
                                        .targetParticipantId(p.getId())
                                        .micEnabled(false)
                                        .mutedByHost(true)
                                        .timestamp(now)
                                        .build());
                    }
                }
                broadcastParticipants(code, participants);
                messagingTemplate.convertAndSend("/topic/room/" + code, RoomEventResponse.builder()
                        .type("MUTE_ALL")
                        .meetingCode(code)
                        .participantId(actorId)
                        .micEnabled(false)
                        .mutedByHost(true)
                        .timestamp(now)
                        .build());
            }
            case LOWER_ALL_HANDS -> {
                Room room = requireRoom(code);
                List<RoomParticipantDto> participants = room.lowerAllHands();
                broadcastParticipants(code, participants);
                messagingTemplate.convertAndSend("/topic/room/" + code, RoomEventResponse.builder()
                        .type("LOWER_ALL_HANDS")
                        .meetingCode(code)
                        .participantId(actorId)
                        .handRaised(false)
                        .timestamp(now)
                        .build());
            }
            case REMOVE -> {
                Long targetId = requireTargetId(request);
                MeetingParticipant target = findTargetParticipant(code, targetId);
                if (target.getRole() == MeetingParticipant.Role.HOST) {
                    throw new AccessDeniedException("Cannot remove the meeting host");
                }
                target.setStatus(MeetingParticipant.Status.REMOVED);
                target.setLeftAt(now);
                participantRepository.save(target);

                removeFromRoomAndBroadcast(code, targetId);
                activeSessions.entrySet().removeIf(entry ->
                        entry.getValue().meetingCode().equals(code)
                                && entry.getValue().participantId().equals(targetId));

                RoomEventResponse removeEvent = RoomEventResponse.builder()
                        .type("REMOVE")
                        .meetingCode(code)
                        .participantId(actorId)
                        .targetParticipantId(targetId)
                        .displayName(target.getDisplayName())
                        .timestamp(now)
                        .build();
                messagingTemplate.convertAndSendToUser(
                        String.valueOf(targetId),
                        "/queue/host-action",
                        removeEvent);
                messagingTemplate.convertAndSend("/topic/room/" + code, removeEvent);
            }
            case LOCK, UNLOCK -> {
                Meeting meeting = meetingRepository.findByMeetingCode(code)
                        .orElseThrow(() -> new IllegalStateException("Meeting not found"));
                boolean locked = request.getType() == HostActionRequest.ActionType.UNLOCK
                        ? false
                        : (request.getLocked() != null ? request.getLocked() : true);
                meeting.setLocked(locked);
                meetingRepository.save(meeting);

                messagingTemplate.convertAndSend("/topic/room/" + code, RoomEventResponse.builder()
                        .type("LOCK")
                        .meetingCode(code)
                        .participantId(actorId)
                        .locked(locked)
                        .timestamp(now)
                        .build());
            }
            case PROMOTE_CO_HOST -> {
                Long targetId = requireTargetId(request);
                MeetingParticipant target = findTargetParticipant(code, targetId);
                if (target.getRole() == MeetingParticipant.Role.HOST) {
                    throw new IllegalArgumentException("Meeting host already has full privileges");
                }
                target.setRole(MeetingParticipant.Role.CO_HOST);
                participantRepository.save(target);

                Room room = rooms.get(code);
                if (room != null && room.containsParticipant(targetId)) {
                    room.updateRole(targetId, MeetingParticipant.Role.CO_HOST);
                    broadcastParticipants(code, room.getParticipants());
                }

                messagingTemplate.convertAndSend("/topic/room/" + code, RoomEventResponse.builder()
                        .type("PROMOTE_CO_HOST")
                        .meetingCode(code)
                        .participantId(actorId)
                        .targetParticipantId(targetId)
                        .displayName(target.getDisplayName())
                        .role(MeetingParticipant.Role.CO_HOST)
                        .timestamp(now)
                        .build());
            }
            case DEMOTE_CO_HOST -> {
                if (actor.getRole() != MeetingParticipant.Role.HOST) {
                    throw new AccessDeniedException("Only HOST can demote co-hosts");
                }
                Long targetId = requireTargetId(request);
                MeetingParticipant target = findTargetParticipant(code, targetId);
                if (target.getRole() == MeetingParticipant.Role.HOST) {
                    throw new IllegalArgumentException("Cannot demote the meeting host");
                }
                target.setRole(MeetingParticipant.Role.PARTICIPANT);
                participantRepository.save(target);

                Room room = rooms.get(code);
                if (room != null && room.containsParticipant(targetId)) {
                    room.updateRole(targetId, MeetingParticipant.Role.PARTICIPANT);
                    broadcastParticipants(code, room.getParticipants());
                }

                messagingTemplate.convertAndSend("/topic/room/" + code, RoomEventResponse.builder()
                        .type("DEMOTE_CO_HOST")
                        .meetingCode(code)
                        .participantId(actorId)
                        .targetParticipantId(targetId)
                        .displayName(target.getDisplayName())
                        .role(MeetingParticipant.Role.PARTICIPANT)
                        .timestamp(now)
                        .build());
            }
            case ADMIT -> {
                Long targetId = requireTargetId(request);
                MeetingParticipant target = findTargetParticipant(code, targetId);
                if (target.getStatus() != MeetingParticipant.Status.WAITING) {
                    throw new IllegalStateException("Only WAITING participants can be admitted");
                }
                target.setStatus(MeetingParticipant.Status.ADMITTED);
                target.setJoinedAt(now);
                participantRepository.save(target);

                Meeting meeting = target.getMeeting();
                if (meeting.getStatus() == Meeting.Status.SCHEDULED) {
                    meeting.setStatus(Meeting.Status.ACTIVE);
                    if (meeting.getStartedAt() == null) {
                        meeting.setStartedAt(now);
                    }
                    meetingRepository.save(meeting);
                }

                String freshJoinToken = jwtUtil != null
                        ? jwtUtil.generateJoinToken(target.getId(), code, target.getRole())
                        : null;
                boolean livekitReady = liveKitService != null && liveKitService.isConfigured();
                int admittedCount = participantRepository
                        .findByMeetingIdAndStatusIn(meeting.getId(), List.of(MeetingParticipant.Status.ADMITTED))
                        .size();
                boolean useSfu = MeetingService.resolveUseSfu(
                        configuredMediaMode,
                        admittedCount,
                        sfuThreshold,
                        livekitReady);
                String freshLkToken = null;
                String lkUrl = null;
                if (useSfu && livekitReady) {
                    liveKitService.ensureRoomCreatedSafely(code);
                    freshLkToken = liveKitService.generateParticipantToken(
                            target.getId(),
                            target.getDisplayName(),
                            target.getRole(),
                            code);
                    lkUrl = liveKitService.getClientWebSocketUrl();
                }

                RoomEventResponse admitChatEvent = RoomEventResponse.builder()
                        .type("ADMITTED")
                        .meetingCode(code)
                        .participantId(actorId)
                        .targetParticipantId(targetId)
                        .displayName(target.getDisplayName())
                        .joinToken(freshJoinToken)
                        .mediaMode(useSfu ? "sfu" : "mesh")
                        .livekitToken(freshLkToken)
                        .livekitUrl(lkUrl)
                        .timestamp(now)
                        .build();
                messagingTemplate.convertAndSendToUser(
                        String.valueOf(targetId),
                        "/queue/chat",
                        admitChatEvent);

                RoomEventResponse admitEvent = RoomEventResponse.builder()
                        .type("ADMIT")
                        .meetingCode(code)
                        .participantId(actorId)
                        .targetParticipantId(targetId)
                        .displayName(target.getDisplayName())
                        .joinToken(freshJoinToken)
                        .mediaMode(useSfu ? "sfu" : "mesh")
                        .livekitToken(freshLkToken)
                        .livekitUrl(lkUrl)
                        .timestamp(now)
                        .build();
                messagingTemplate.convertAndSendToUser(
                        String.valueOf(targetId),
                        "/queue/host-action",
                        admitEvent);
                Room room = rooms.get(code);
                if (room != null) {
                    broadcastParticipants(code, room.getParticipants());
                }
                messagingTemplate.convertAndSend("/topic/room/" + code, admitEvent);
            }
            case DENY -> {
                Long targetId = requireTargetId(request);
                MeetingParticipant target = findTargetParticipant(code, targetId);
                if (target.getStatus() != MeetingParticipant.Status.WAITING) {
                    throw new IllegalStateException("Only WAITING participants can be denied");
                }
                String targetName = target.getDisplayName();
                participantRepository.delete(target);

                RoomEventResponse deniedEvent = RoomEventResponse.builder()
                        .type("DENIED")
                        .meetingCode(code)
                        .participantId(actorId)
                        .targetParticipantId(targetId)
                        .displayName(targetName)
                        .timestamp(now)
                        .build();
                messagingTemplate.convertAndSendToUser(
                        String.valueOf(targetId),
                        "/queue/chat",
                        deniedEvent);

                RoomEventResponse denyEvent = RoomEventResponse.builder()
                        .type("DENY")
                        .meetingCode(code)
                        .participantId(actorId)
                        .targetParticipantId(targetId)
                        .displayName(targetName)
                        .timestamp(now)
                        .build();
                messagingTemplate.convertAndSendToUser(
                        String.valueOf(targetId),
                        "/queue/host-action",
                        denyEvent);
                messagingTemplate.convertAndSend("/topic/room/" + code, denyEvent);
            }
            case END -> {
                if (actor.getRole() != MeetingParticipant.Role.HOST) {
                    throw new AccessDeniedException("Only HOST can end the meeting for all");
                }
                String baseCode = JwtUtil.extractBaseMeetingCode(code);
                Meeting meeting = meetingRepository.findByMeetingCode(baseCode)
                        .orElseThrow(() -> new IllegalStateException("Meeting not found"));
                meeting.setStatus(Meeting.Status.ENDED);
                if (meeting.getEndedAt() == null) {
                    meeting.setEndedAt(now);
                }
                Meeting saved = meetingRepository.save(meeting);
                List<MeetingParticipant> activeParticipants = participantRepository.findByMeetingIdAndStatusIn(
                        saved.getId(),
                        List.of(MeetingParticipant.Status.ADMITTED, MeetingParticipant.Status.WAITING));
                for (MeetingParticipant p : activeParticipants) {
                    p.setStatus(MeetingParticipant.Status.LEFT);
                    p.setLeftAt(now);
                }
                participantRepository.saveAll(activeParticipants);
                breakoutMemberRooms.clear();
                if (liveKitService != null) {
                    liveKitService.deleteRoomSafely(baseCode);
                }
                notifyRecordingReadyIfPresent(saved);
                notifyMeetingEnded(baseCode);
                if (!baseCode.equals(code)) {
                    notifyMeetingEnded(code);
                }
            }
        }
    }

    private void notifyRecordingReadyIfPresent(Meeting meeting) {
        if (emailService == null || recordingRepository == null || meeting.getRecordingReadySentAt() != null) {
            return;
        }
        try {
            List<Recording> recordings = recordingRepository.findByMeetingIdOrderByStartedAtDescIdDesc(meeting.getId());
            Recording readyRecording = recordings.stream()
                    .filter(r -> r.getStatus() == Recording.Status.COMPLETED || r.getStatus() == Recording.Status.READY)
                    .findFirst()
                    .orElse(null);
            if (readyRecording != null && emailService.sendRecordingReady(meeting, readyRecording)) {
                meeting.setRecordingReadySentAt(Instant.now());
                meetingRepository.save(meeting);
            }
        } catch (Exception ex) {
            log.warn("Unable to send recording-ready email after STOMP END for {}: {}", meeting.getMeetingCode(), ex.getMessage());
        }
    }

    public Optional<Room> getRoom(String code) {
        return Optional.ofNullable(rooms.get(code));
    }

    public void notifyWaitingParticipant(String code, Long participantId, String displayName) {
        broadcastRoomEvent(code, "WAITING_JOIN", participantId, displayName, null);
    }

    /**
     * Broadcasts a typed room event payload (recording, breakout rooms, polls) to subscribers on /topic/room/{code}.
     */
    public void broadcastRoomEvent(String code, String type, Long participantId, String displayName, Object payload) {
        messagingTemplate.convertAndSend("/topic/room/" + code, RoomEventResponse.builder()
                .type(type)
                .meetingCode(code)
                .participantId(participantId)
                .displayName(displayName)
                .payload(payload)
                .timestamp(Instant.now())
                .build());
    }

    @Override
    public void sendUserHostAction(Long participantId, String meetingCode, String type, String displayName, Object payload) {
        if (participantId == null) {
            return;
        }
        messagingTemplate.convertAndSendToUser(
                String.valueOf(participantId),
                "/queue/host-action",
                RoomEventResponse.builder()
                        .type(type)
                        .meetingCode(meetingCode)
                        .participantId(participantId)
                        .targetParticipantId(participantId)
                        .displayName(displayName)
                        .payload(payload)
                        .timestamp(Instant.now())
                        .build());
    }

    @Override
    public void setBreakoutAssignment(Long participantId, String breakoutRoomCode) {
        if (participantId == null) {
            return;
        }
        if (breakoutRoomCode == null || breakoutRoomCode.isBlank()) {
            breakoutMemberRooms.remove(participantId);
        } else {
            breakoutMemberRooms.put(participantId, breakoutRoomCode);
        }
    }

    @Override
    public void clearBreakoutAssignmentsForMeeting(String meetingCode) {
        if (meetingCode == null || meetingCode.isBlank()) {
            return;
        }
        String prefix = meetingCode + "-breakout-";
        breakoutMemberRooms.entrySet().removeIf(entry -> entry.getValue().startsWith(prefix));
    }

    @Override
    public void broadcastPollEvent(String code, String type, Long participantId, String displayName, Object payload) {
        messagingTemplate.convertAndSend("/topic/room/" + code + "/poll", RoomEventResponse.builder()
                .type(type)
                .meetingCode(code)
                .participantId(participantId)
                .displayName(displayName)
                .payload(payload)
                .timestamp(Instant.now())
                .build());
    }

    public void notifyMeetingEnded(String code) {
        rooms.remove(code);
        activeSessions.entrySet().removeIf(entry -> entry.getValue().meetingCode().equals(code));
        messagingTemplate.convertAndSend("/topic/room/" + code, RoomEventResponse.builder()
                .type("MEETING_ENDED")
                .meetingCode(code)
                .timestamp(Instant.now())
                .build());
    }

    public void notifyMeetingSettingsUpdated(String code, boolean locked, boolean waitingRoomEnabled) {
        notifyMeetingSettingsUpdated(code, locked, waitingRoomEnabled, null);
    }

    public void notifyMeetingSettingsUpdated(
            String code,
            boolean locked,
            boolean waitingRoomEnabled,
            Boolean passcodeRequired) {
        messagingTemplate.convertAndSend("/topic/room/" + code, RoomEventResponse.builder()
                .type("MEETING_UPDATED")
                .meetingCode(code)
                .locked(locked)
                .waitingRoomEnabled(waitingRoomEnabled)
                .passcodeRequired(passcodeRequired)
                .timestamp(Instant.now())
                .build());
    }

    public void notifyMediaModeSwitch(String code, String mediaMode) {
        messagingTemplate.convertAndSend("/topic/room/" + code, RoomEventResponse.builder()
                .type("MEDIA_MODE_SWITCH")
                .meetingCode(code)
                .mediaMode(mediaMode)
                .timestamp(Instant.now())
                .build());
    }

    private void removeParticipantAndMarkLeft(String code, Long participantId, String sessionId) {
        if (sessionId != null) {
            activeSessions.remove(sessionId);
        }

        boolean removedFromRoom = removeFromRoomAndBroadcast(code, participantId);

        participantRepository.findByIdAndMeetingMeetingCode(participantId, JwtUtil.extractBaseMeetingCode(code))
                .ifPresent(participant -> {
                    if (participant.getStatus() == MeetingParticipant.Status.ADMITTED
                            || participant.getStatus() == MeetingParticipant.Status.WAITING) {
                        participant.setStatus(MeetingParticipant.Status.LEFT);
                        participant.setLeftAt(Instant.now());
                        participantRepository.save(participant);
                    }
                });

        if (!removedFromRoom && rooms.containsKey(code)) {
            Room room = rooms.get(code);
            if (room != null) {
                broadcastParticipants(code, room.getParticipants());
            }
        }
    }

    private boolean removeFromRoomAndBroadcast(String code, Long participantId) {
        AtomicReference<List<RoomParticipantDto>> remainingRef = new AtomicReference<>();
        AtomicReference<Boolean> removedRef = new AtomicReference<>(false);

        rooms.computeIfPresent(code, (k, room) -> {
            if (room.removeParticipant(participantId).isPresent()) {
                removedRef.set(true);
            }
            if (room.isEmpty()) {
                remainingRef.set(List.of());
                return null;
            }
            remainingRef.set(room.getParticipants());
            return room;
        });

        if (Boolean.TRUE.equals(removedRef.get())) {
            broadcastParticipants(code, remainingRef.get());
            return true;
        }
        return false;
    }

    private void broadcastParticipants(String code, List<RoomParticipantDto> participants) {
        messagingTemplate.convertAndSend("/topic/room/" + code + "/participants", participants);
    }

    private Room requireRoom(String code) {
        Room room = rooms.get(code);
        if (room == null) {
            throw new IllegalStateException("Room is not active: " + code);
        }
        return room;
    }

    private MeetingParticipant resolveAdmittedParticipant(String code, StompPrincipal principal) {
        MeetingParticipant participant = resolveParticipantForRoom(code, principal);
        if (participant.getStatus() != MeetingParticipant.Status.ADMITTED) {
            throw new AccessDeniedException("Participant is not admitted to the room");
        }
        return participant;
    }

    private MeetingParticipant resolveJoinableParticipant(String code, StompPrincipal principal) {
        MeetingParticipant participant = resolveParticipantForRoom(code, principal);
        if (participant.getStatus() != MeetingParticipant.Status.ADMITTED
                && participant.getStatus() != MeetingParticipant.Status.LEFT) {
            throw new AccessDeniedException("Participant is not admitted to the room");
        }
        return participant;
    }

    private MeetingParticipant resolveParticipantForRoom(String code, StompPrincipal principal) {
        if (principal == null) {
            throw new AccessDeniedException("Authentication required");
        }

        String baseCode = JwtUtil.extractBaseMeetingCode(code);
        MeetingParticipant participant;
        if (JwtUtil.TOKEN_TYPE_JOIN.equals(principal.getTokenType())) {
            if (!code.equals(principal.getMeetingCode())) {
                throw new AccessDeniedException("Join token does not match room " + code);
            }
            participant = participantRepository
                    .findByIdAndMeetingMeetingCode(principal.getParticipantId(), baseCode)
                    .orElseThrow(() -> new AccessDeniedException("Participant not found"));
        } else {
            Long userId = principal.getUserId();
            if (userId == null) {
                throw new AccessDeniedException("User identity missing");
            }
            participant = participantRepository
                    .findFirstByMeetingMeetingCodeAndUserIdOrderByJoinedAtDesc(baseCode, userId)
                    .orElseThrow(() -> new AccessDeniedException("Participant has not joined room " + baseCode));
        }

        return participant;
    }

    private Long resolveParticipantId(String code, StompPrincipal principal) {
        if (principal == null) {
            throw new AccessDeniedException("Authentication required");
        }
        if (JwtUtil.TOKEN_TYPE_JOIN.equals(principal.getTokenType())) {
            if (!code.equals(principal.getMeetingCode())) {
                throw new AccessDeniedException("Join token does not match room " + code);
            }
            return principal.getParticipantId();
        }
        String baseCode = JwtUtil.extractBaseMeetingCode(code);
        return participantRepository
                .findFirstByMeetingMeetingCodeAndUserIdOrderByJoinedAtDesc(baseCode, principal.getUserId())
                .map(MeetingParticipant::getId)
                .orElseThrow(() -> new AccessDeniedException("Participant not found for room"));
    }

    private Long resolveParticipantIdInRoom(String code, StompPrincipal principal, Room room) {
        Long participantId = resolveParticipantId(code, principal);
        if (!room.containsParticipant(participantId)) {
            throw new AccessDeniedException("Participant must join the room first");
        }
        return participantId;
    }

    private MeetingParticipant findTargetParticipant(String code, Long targetId) {
        return participantRepository.findByIdAndMeetingMeetingCode(targetId, JwtUtil.extractBaseMeetingCode(code))
                .orElseThrow(() -> new IllegalArgumentException("Target participant not found in meeting"));
    }

    private Long requireTargetId(HostActionRequest request) {
        if (request.getTargetParticipantId() == null) {
            throw new IllegalArgumentException("targetParticipantId is required for " + request.getType());
        }
        return request.getTargetParticipantId();
    }
}
