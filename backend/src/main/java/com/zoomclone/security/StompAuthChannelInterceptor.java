package com.zoomclone.security;

import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.repository.MeetingParticipantRepository;
import com.zoomclone.repository.UserRepository;
import io.jsonwebtoken.JwtException;
import lombok.RequiredArgsConstructor;
import org.springframework.lang.NonNull;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageDeliveryException;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;

@Component
@RequiredArgsConstructor
public class StompAuthChannelInterceptor implements ChannelInterceptor {

    private static final String BEARER_PREFIX = "Bearer ";
    private static final String ROOM_PREFIX = "/app/room/";

    private final JwtUtil jwtUtil;
    private final MeetingParticipantRepository participantRepository;
    private final UserRepository userRepository;

    @Override
    public Message<?> preSend(@NonNull Message<?> message, @NonNull MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null || accessor.getCommand() == null) {
            return message;
        }

        if (StompCommand.CONNECT.equals(accessor.getCommand())) {
            authenticateConnect(accessor);
        } else if (StompCommand.SEND.equals(accessor.getCommand())) {
            authorizeRoomSend(accessor);
        }

        return message;
    }

    private void authenticateConnect(StompHeaderAccessor accessor) {
        String authHeader = findNativeHeaderIgnoreCase(accessor, "Authorization");
        if (authHeader == null || !authHeader.startsWith(BEARER_PREFIX)) {
            throw new MessageDeliveryException("Missing or invalid Authorization header");
        }

        String token = authHeader.substring(BEARER_PREFIX.length()).trim();
        if (token.isEmpty()) {
            throw new MessageDeliveryException("Empty bearer token");
        }

        JwtUtil.ParsedWebSocketToken parsed;
        try {
            parsed = jwtUtil.parseWebSocketToken(token);
        } catch (JwtException | IllegalArgumentException ex) {
            throw new MessageDeliveryException("Invalid or expired WebSocket token");
        }

        if (JwtUtil.TOKEN_TYPE_JOIN.equals(parsed.tokenType())) {
            String baseMeetingCode = JwtUtil.extractBaseMeetingCode(parsed.meetingCode());
            MeetingParticipant participant = participantRepository
                    .findByIdAndMeetingMeetingCode(parsed.subjectId(), baseMeetingCode)
                    .orElseThrow(() -> new MessageDeliveryException("Participant not found for join token"));

            if (participant.getStatus() == MeetingParticipant.Status.REMOVED) {
                throw new MessageDeliveryException("Participant is no longer active in this meeting");
            }

            Long userId = participant.getUser() != null ? participant.getUser().getId() : null;
            accessor.setUser(new StompPrincipal(
                    participant.getId(),
                    userId,
                    JwtUtil.TOKEN_TYPE_JOIN,
                    parsed.meetingCode(),
                    parsed.waiting()));
            return;
        }

        Long userId = parsed.subjectId();
        if (!userRepository.existsById(userId)) {
            throw new MessageDeliveryException("User not found for access token");
        }

        String meetingCode = findNativeHeaderIgnoreCase(accessor, "meetingCode");
        MeetingParticipant participant = (meetingCode != null && !meetingCode.isBlank())
                ? participantRepository
                        .findFirstByMeetingMeetingCodeAndUserIdOrderByJoinedAtDesc(meetingCode.trim(), userId)
                        .orElse(null)
                : participantRepository
                        .findFirstByUserIdOrderByJoinedAtDesc(userId)
                        .orElse(null);

        Long participantId = participant != null ? participant.getId() : null;
        String resolvedMeetingCode = participant != null
                ? participant.getMeeting().getMeetingCode()
                : meetingCode;
        accessor.setUser(new StompPrincipal(
                participantId,
                userId,
                JwtUtil.TOKEN_TYPE_ACCESS,
                resolvedMeetingCode));
    }

    private void authorizeRoomSend(StompHeaderAccessor accessor) {
        String destination = accessor.getDestination();
        if (destination == null || !destination.startsWith(ROOM_PREFIX)) {
            return;
        }

        if (!(accessor.getUser() instanceof StompPrincipal principal)) {
            throw new AccessDeniedException("Unauthenticated WebSocket session");
        }

        String roomCode = extractRoomCode(destination);
        if (roomCode == null || roomCode.isBlank()) {
            throw new AccessDeniedException("Invalid room destination");
        }

        String baseMeetingCode = JwtUtil.extractBaseMeetingCode(roomCode);
        MeetingParticipant participant;
        if (JwtUtil.TOKEN_TYPE_JOIN.equals(principal.getTokenType())) {
            if (!roomCode.equals(principal.getMeetingCode())) {
                throw new AccessDeniedException("Join token meetingCode does not match destination");
            }
            participant = participantRepository
                    .findByIdAndMeetingMeetingCode(principal.getParticipantId(), baseMeetingCode)
                    .orElseThrow(() -> new AccessDeniedException("Participant not found in room"));
        } else {
            participant = participantRepository
                    .findFirstByMeetingMeetingCodeAndUserIdOrderByJoinedAtDesc(baseMeetingCode, principal.getUserId())
                    .orElseThrow(() -> new AccessDeniedException("Participant not found in room"));
        }

        boolean isJoinFrame = destination.equals(ROOM_PREFIX + roomCode + "/join");
        boolean canSend = !principal.isWaiting()
                && (participant.getStatus() == MeetingParticipant.Status.ADMITTED
                        || (isJoinFrame && participant.getStatus() == MeetingParticipant.Status.LEFT));
        if (!canSend) {
            throw new AccessDeniedException("Only ADMITTED participants may send to a room");
        }
    }

    private String extractRoomCode(String destination) {
        String rest = destination.substring(ROOM_PREFIX.length());
        int slashIdx = rest.indexOf('/');
        return slashIdx > 0 ? rest.substring(0, slashIdx) : rest;
    }

    private String findNativeHeaderIgnoreCase(StompHeaderAccessor accessor, String headerName) {
        String direct = accessor.getFirstNativeHeader(headerName);
        if (direct != null) {
            return direct;
        }
        Map<String, List<String>> nativeHeaders = accessor.toNativeHeaderMap();
        if (nativeHeaders == null) {
            return null;
        }
        for (Map.Entry<String, List<String>> entry : nativeHeaders.entrySet()) {
            if (entry.getKey().equalsIgnoreCase(headerName)
                    && entry.getValue() != null
                    && !entry.getValue().isEmpty()) {
                return entry.getValue().get(0);
            }
        }
        return null;
    }
}
