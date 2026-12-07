package com.zoomclone.service;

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
import com.zoomclone.repository.ChatMessageRepository;
import com.zoomclone.repository.MeetingParticipantRepository;
import com.zoomclone.repository.MeetingRepository;
import com.zoomclone.security.JwtUtil;
import com.zoomclone.security.StompPrincipal;
import lombok.RequiredArgsConstructor;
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
@RequiredArgsConstructor
public class SignalingService {

    private static final Set<String> ALLOWED_SIGNAL_TYPES = Set.of("offer", "answer", "ice-candidate");

    private final SimpMessagingTemplate messagingTemplate;
    private final MeetingRepository meetingRepository;
    private final MeetingParticipantRepository participantRepository;
    private final ChatMessageRepository chatMessageRepository;

    private final ConcurrentHashMap<String, Room> rooms = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, ActiveSession> activeSessions = new ConcurrentHashMap<>();

    private record ActiveSession(String meetingCode, Long participantId) {
    }

    @Transactional(readOnly = true)
    public void joinRoom(String code, StompPrincipal principal, String sessionId) {
        MeetingParticipant participant = resolveAdmittedParticipant(code, principal);
        if (participant.getMeeting().getStatus() == Meeting.Status.ENDED) {
            throw new IllegalStateException("Meeting has ended");
        }

        RoomParticipantDto dto = RoomParticipantDto.builder()
                .id(participant.getId())
                .displayName(participant.getDisplayName())
                .role(participant.getRole())
                .micEnabled(true)
                .cameraEnabled(true)
                .handRaised(false)
                .build();

        Room room = rooms.computeIfAbsent(code, Room::new);
        Room.JoinResult joinResult = room.join(dto);

        if (sessionId != null) {
            activeSessions.put(sessionId, new ActiveSession(code, participant.getId()));
        }

        messagingTemplate.convertAndSendToUser(
                String.valueOf(participant.getId()),
                "/queue/peers",
                joinResult.existingPeers());
        broadcastParticipants(code, joinResult.allParticipants());
    }

    @Transactional
    public void leaveRoom(String code, StompPrincipal principal, String sessionId) {
        Long participantId = resolveParticipantId(code, principal);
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
            removeParticipantAndMarkLeft(
                    removedSession.meetingCode(),
                    removedSession.participantId(),
                    null);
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

        MeetingParticipant senderParticipant = participantRepository
                .findByIdAndMeetingMeetingCode(senderId, code)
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
        Room room = requireRoom(code);
        Long senderId = resolveParticipantIdInRoom(code, principal, room);
        RoomParticipantDto participant = room.getParticipant(senderId)
                .orElseThrow(() -> new IllegalStateException("Participant not in room"));

        RoomEventResponse event = RoomEventResponse.builder()
                .type("REACTION")
                .meetingCode(code)
                .participantId(senderId)
                .displayName(participant.getDisplayName())
                .emoji(request.getEmoji())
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
                request.getCameraEnabled());

        RoomEventResponse event = RoomEventResponse.builder()
                .type("MEDIA_STATE")
                .meetingCode(code)
                .participantId(senderId)
                .displayName(updated.getDisplayName())
                .micEnabled(updated.isMicEnabled())
                .cameraEnabled(updated.isCameraEnabled())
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
                        .timestamp(now)
                        .build());
            }
            case MUTE_ALL -> {
                Room room = requireRoom(code);
                List<RoomParticipantDto> participants = room.muteAllExcept(actorId);
                broadcastParticipants(code, participants);
                messagingTemplate.convertAndSend("/topic/room/" + code, RoomEventResponse.builder()
                        .type("MUTE_ALL")
                        .meetingCode(code)
                        .participantId(actorId)
                        .micEnabled(false)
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
            case LOCK -> {
                Meeting meeting = meetingRepository.findByMeetingCode(code)
                        .orElseThrow(() -> new IllegalStateException("Meeting not found"));
                boolean locked = request.getLocked() != null ? request.getLocked() : true;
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
            case ADMIT -> {
                Long targetId = requireTargetId(request);
                MeetingParticipant target = findTargetParticipant(code, targetId);
                if (target.getStatus() != MeetingParticipant.Status.WAITING) {
                    throw new IllegalStateException("Only WAITING participants can be admitted");
                }
                target.setStatus(MeetingParticipant.Status.ADMITTED);
                participantRepository.save(target);

                Meeting meeting = target.getMeeting();
                if (meeting.getStatus() == Meeting.Status.SCHEDULED) {
                    meeting.setStatus(Meeting.Status.ACTIVE);
                    if (meeting.getStartedAt() == null) {
                        meeting.setStartedAt(now);
                    }
                    meetingRepository.save(meeting);
                }

                RoomEventResponse admitEvent = RoomEventResponse.builder()
                        .type("ADMIT")
                        .meetingCode(code)
                        .participantId(actorId)
                        .targetParticipantId(targetId)
                        .displayName(target.getDisplayName())
                        .timestamp(now)
                        .build();
                messagingTemplate.convertAndSendToUser(
                        String.valueOf(targetId),
                        "/queue/host-action",
                        admitEvent);
                messagingTemplate.convertAndSend("/topic/room/" + code, admitEvent);
            }
            case DENY -> {
                Long targetId = requireTargetId(request);
                MeetingParticipant target = findTargetParticipant(code, targetId);
                if (target.getStatus() != MeetingParticipant.Status.WAITING) {
                    throw new IllegalStateException("Only WAITING participants can be denied");
                }
                target.setStatus(MeetingParticipant.Status.REMOVED);
                target.setLeftAt(now);
                participantRepository.save(target);

                RoomEventResponse denyEvent = RoomEventResponse.builder()
                        .type("DENY")
                        .meetingCode(code)
                        .participantId(actorId)
                        .targetParticipantId(targetId)
                        .displayName(target.getDisplayName())
                        .timestamp(now)
                        .build();
                messagingTemplate.convertAndSendToUser(
                        String.valueOf(targetId),
                        "/queue/host-action",
                        denyEvent);
                messagingTemplate.convertAndSend("/topic/room/" + code, denyEvent);
            }
        }
    }

    public Optional<Room> getRoom(String code) {
        return Optional.ofNullable(rooms.get(code));
    }

    private void removeParticipantAndMarkLeft(String code, Long participantId, String sessionId) {
        if (sessionId != null) {
            activeSessions.remove(sessionId);
        }

        boolean removedFromRoom = removeFromRoomAndBroadcast(code, participantId);

        participantRepository.findByIdAndMeetingMeetingCode(participantId, code)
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
        if (principal == null) {
            throw new AccessDeniedException("Authentication required");
        }

        MeetingParticipant participant;
        if (JwtUtil.TOKEN_TYPE_JOIN.equals(principal.getTokenType())) {
            if (!code.equals(principal.getMeetingCode())) {
                throw new AccessDeniedException("Join token does not match room " + code);
            }
            participant = participantRepository
                    .findByIdAndMeetingMeetingCode(principal.getParticipantId(), code)
                    .orElseThrow(() -> new AccessDeniedException("Participant not found"));
        } else {
            Long userId = principal.getUserId();
            if (userId == null) {
                throw new AccessDeniedException("User identity missing");
            }
            participant = participantRepository
                    .findFirstByMeetingMeetingCodeAndUserIdOrderByJoinedAtDesc(code, userId)
                    .orElseThrow(() -> new AccessDeniedException("Participant has not joined room " + code));
        }

        if (participant.getStatus() != MeetingParticipant.Status.ADMITTED) {
            throw new AccessDeniedException("Participant is not admitted to the room");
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
        return participantRepository
                .findFirstByMeetingMeetingCodeAndUserIdOrderByJoinedAtDesc(code, principal.getUserId())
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
        return participantRepository.findByIdAndMeetingMeetingCode(targetId, code)
                .orElseThrow(() -> new IllegalArgumentException("Target participant not found in meeting"));
    }

    private Long requireTargetId(HostActionRequest request) {
        if (request.getTargetParticipantId() == null) {
            throw new IllegalArgumentException("targetParticipantId is required for " + request.getType());
        }
        return request.getTargetParticipantId();
    }
}
