package com.zoomclone.security;

import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.repository.MeetingParticipantRepository;
import com.zoomclone.repository.MeetingRepository;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Resolves caller identity (user access JWT or room join JWT) and enforces meeting/host authorization uniformly.
 */
@Component
@RequiredArgsConstructor
public class MeetingAccessHelper {

    private static final String BEARER_PREFIX = "Bearer ";

    private final JwtUtil jwtUtil;
    private final MeetingRepository meetingRepository;
    private final MeetingParticipantRepository participantRepository;

    public record CallerContext(Meeting meeting, Long userId, MeetingParticipant participant) {
        public Long participantId() {
            return participant != null ? participant.getId() : null;
        }

        public boolean isHost() {
            if (meeting != null && userId != null && meeting.getHost().getId().equals(userId)) {
                return true;
            }
            return participant != null && participant.getRole() == MeetingParticipant.Role.HOST;
        }
    }

    public CallerContext requireAdmittedCaller(String meetingCode, Authentication authentication, String authHeader) {
        Meeting meeting = meetingRepository.findByMeetingCode(meetingCode)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Meeting not found"));

        Long userId = SecurityUtils.extractOptionalUserId(authentication);
        if (userId != null) {
            MeetingParticipant participant = participantRepository
                    .findFirstByMeetingIdAndUserIdOrderByJoinedAtDesc(meeting.getId(), userId)
                    .orElse(null);
            if (participant != null && participant.getStatus() == MeetingParticipant.Status.ADMITTED) {
                return new CallerContext(meeting, userId, participant);
            }
            if (meeting.getHost().getId().equals(userId)) {
                return new CallerContext(meeting, userId, participant);
            }
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You must be admitted to access this meeting");
        }

        Long participantId = extractParticipantIdFromJoinHeader(meetingCode, authHeader);
        if (participantId == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication or join token required");
        }

        MeetingParticipant participant = participantRepository
                .findByIdAndMeetingMeetingCode(participantId, meetingCode)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "Participant not found"));
        if (participant.getStatus() != MeetingParticipant.Status.ADMITTED) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only admitted participants can access this meeting");
        }
        return new CallerContext(meeting, null, participant);
    }

    public CallerContext requireHostCaller(String meetingCode, Authentication authentication, String authHeader) {
        CallerContext context = requireAdmittedCaller(meetingCode, authentication, authHeader);
        if (!context.isHost()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the meeting host can perform this action");
        }
        return context;
    }

    public Long resolveOptionalUserIdFromHeaderOrQuery(Authentication authentication, String authHeader, String tokenParam) {
        return resolveOptionalUserIdFromHeaderOrQuery(authentication, authHeader, tokenParam, null);
    }

    public Long resolveOptionalUserIdFromHeaderOrQuery(
            Authentication authentication,
            String authHeader,
            String tokenParam,
            Long recordingId) {
        Long userId = SecurityUtils.extractOptionalUserId(authentication);
        if (userId != null) {
            return userId;
        }
        String bearer = extractBearer(authHeader);
        if (bearer != null) {
            try {
                return jwtUtil.extractUserId(bearer);
            } catch (JwtException | IllegalArgumentException ex) {
                return null;
            }
        }
        if (tokenParam == null || tokenParam.isBlank()) {
            return null;
        }
        String rawQueryToken = tokenParam.trim();
        if (recordingId != null) {
            try {
                return jwtUtil.extractMediaTokenUserId(rawQueryToken, recordingId);
            } catch (JwtException | IllegalArgumentException ignored) {
                // Fall through to check whether a valid user access token was passed by legacy clients.
            }
        }
        try {
            return jwtUtil.extractUserId(rawQueryToken);
        } catch (JwtException | IllegalArgumentException ex) {
            return null;
        }
    }

    private Long extractParticipantIdFromJoinHeader(String meetingCode, String authHeader) {
        String raw = extractBearer(authHeader);
        if (raw == null) {
            return null;
        }
        try {
            Claims claims = jwtUtil.parseJoinClaims(raw);
            if (!meetingCode.equals(claims.get("meetingCode", String.class))) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Join token does not match meeting");
            }
            if (Boolean.TRUE.equals(claims.get("waiting", Boolean.class))) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Waiting participant cannot access admitted endpoint");
            }
            return Long.valueOf(claims.getSubject());
        } catch (JwtException | IllegalArgumentException ex) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid join token");
        }
    }

    private static String extractBearer(String authHeader) {
        if (authHeader != null && authHeader.startsWith(BEARER_PREFIX)) {
            String trimmed = authHeader.substring(BEARER_PREFIX.length()).trim();
            return trimmed.isEmpty() ? null : trimmed;
        }
        return null;
    }
}
