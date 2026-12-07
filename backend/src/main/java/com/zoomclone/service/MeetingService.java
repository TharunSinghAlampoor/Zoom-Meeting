package com.zoomclone.service;

import com.zoomclone.dto.CreateMeetingRequest;
import com.zoomclone.dto.JoinMeetingRequest;
import com.zoomclone.dto.JoinMeetingResponse;
import com.zoomclone.dto.MeetingPublicResponse;
import com.zoomclone.dto.MeetingResponse;
import com.zoomclone.dto.PagedResponse;
import com.zoomclone.dto.UpdateMeetingRequest;
import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.entity.User;
import com.zoomclone.repository.MeetingParticipantRepository;
import com.zoomclone.repository.MeetingRepository;
import com.zoomclone.repository.UserRepository;
import com.zoomclone.security.JwtUtil;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.List;

@Service
@RequiredArgsConstructor
public class MeetingService {

    private static final int DEFAULT_DURATION_MINUTES = 60;
    private static final int MAX_CODE_GENERATION_ATTEMPTS = 20;
    private static final int MAX_PAGE_SIZE = 100;
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final MeetingRepository meetingRepository;
    private final MeetingParticipantRepository participantRepository;
    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtUtil jwtUtil;

    @Transactional
    public MeetingResponse createMeeting(Long userId, CreateMeetingRequest request) {
        User host = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found"));

        String encodedPasscode = (request.getPasscode() != null && !request.getPasscode().isBlank())
                ? passwordEncoder.encode(request.getPasscode())
                : null;

        Meeting meeting = Meeting.builder()
                .meetingCode(generateUniqueMeetingCode())
                .title(request.getTitle().trim())
                .host(host)
                .status(Meeting.Status.SCHEDULED)
                .passcode(encodedPasscode)
                .waitingRoomEnabled(Boolean.TRUE.equals(request.getWaitingRoomEnabled()))
                .locked(false)
                .scheduledAt(request.getScheduledStart())
                .durationMinutes(request.getDurationMinutes() != null
                        ? request.getDurationMinutes()
                        : DEFAULT_DURATION_MINUTES)
                .build();

        Meeting savedMeeting = meetingRepository.save(meeting);

        MeetingParticipant hostParticipant = MeetingParticipant.builder()
                .meeting(savedMeeting)
                .user(host)
                .displayName(host.getName())
                .role(MeetingParticipant.Role.HOST)
                .status(MeetingParticipant.Status.ADMITTED)
                .build();
        participantRepository.save(hostParticipant);

        return MeetingResponse.from(savedMeeting);
    }

    @Transactional(readOnly = true)
    public PagedResponse<MeetingResponse> getMyMeetings(Long userId, int page, int size) {
        int safePage = Math.max(0, page);
        int safeSize = Math.min(Math.max(1, size), MAX_PAGE_SIZE);
        Page<MeetingResponse> mapped = meetingRepository
                .findAllForUser(userId, PageRequest.of(safePage, safeSize))
                .map(MeetingResponse::from);
        return PagedResponse.from(mapped);
    }

    @Transactional(readOnly = true)
    public MeetingPublicResponse getMeetingByCode(String code) {
        Meeting meeting = findMeetingByCode(code);
        return MeetingPublicResponse.from(meeting);
    }

    @Transactional
    public JoinMeetingResponse joinMeeting(String code, Long userId, JoinMeetingRequest request) {
        Meeting meeting = findMeetingByCode(code);

        if (meeting.getStatus() == Meeting.Status.ENDED) {
            throw new ResponseStatusException(HttpStatus.GONE, "Meeting has ended");
        }
        if (meeting.isLocked()) {
            throw new ResponseStatusException(HttpStatus.LOCKED, "Meeting is locked");
        }
        if (meeting.getPasscode() != null) {
            String rawPasscode = request != null ? request.getPasscode() : null;
            if (rawPasscode == null || !passwordEncoder.matches(rawPasscode, meeting.getPasscode())) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid meeting passcode");
            }
        }

        User user = null;
        boolean isHost = false;
        String displayName;
        MeetingParticipant.Role role = MeetingParticipant.Role.PARTICIPANT;

        if (userId != null) {
            user = userRepository.findById(userId)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found"));
            isHost = user.getId().equals(meeting.getHost().getId());
            displayName = user.getName();
            if (isHost) {
                role = MeetingParticipant.Role.HOST;
            }
        } else {
            String rawDisplayName = request != null ? request.getDisplayName() : null;
            if (rawDisplayName == null || rawDisplayName.isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Display name is required for guests");
            }
            displayName = rawDisplayName.trim();
        }

        MeetingParticipant.Status participantStatus = (meeting.isWaitingRoomEnabled() && !isHost)
                ? MeetingParticipant.Status.WAITING
                : MeetingParticipant.Status.ADMITTED;

        MeetingParticipant participant = resolveOrCreateParticipant(meeting, user, displayName, role, participantStatus);
        MeetingParticipant savedParticipant = participantRepository.save(participant);

        if (participantStatus == MeetingParticipant.Status.ADMITTED
                && meeting.getStatus() == Meeting.Status.SCHEDULED) {
            meeting.setStatus(Meeting.Status.ACTIVE);
            if (meeting.getStartedAt() == null) {
                meeting.setStartedAt(Instant.now());
            }
            meeting = meetingRepository.save(meeting);
        }

        String joinToken = jwtUtil.generateJoinToken(
                savedParticipant.getId(),
                meeting.getMeetingCode(),
                savedParticipant.getRole());

        return JoinMeetingResponse.builder()
                .joinToken(joinToken)
                .tokenType("Bearer")
                .expiresIn(jwtUtil.getJoinExpirationSeconds())
                .meetingCode(meeting.getMeetingCode())
                .participantId(savedParticipant.getId())
                .displayName(savedParticipant.getDisplayName())
                .role(savedParticipant.getRole())
                .status(savedParticipant.getStatus())
                .meetingStatus(meeting.getStatus())
                .build();
    }

    @Transactional
    public MeetingResponse updateMeeting(String code, Long userId, UpdateMeetingRequest request) {
        Meeting meeting = findMeetingByCode(code);
        verifyHost(meeting, userId);

        if (request.getTitle() != null) {
            if (request.getTitle().isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Title must not be blank");
            }
            meeting.setTitle(request.getTitle().trim());
        }

        if (Boolean.TRUE.equals(request.getClearPasscode())) {
            meeting.setPasscode(null);
        } else if (request.isPasscodeProvided()) {
            String newPasscode = request.getPasscode();
            meeting.setPasscode(newPasscode == null || newPasscode.isBlank()
                    ? null
                    : passwordEncoder.encode(newPasscode));
        }

        if (request.getLocked() != null) {
            meeting.setLocked(request.getLocked());
        }
        if (request.getWaitingRoomEnabled() != null) {
            meeting.setWaitingRoomEnabled(request.getWaitingRoomEnabled());
        }

        Meeting saved = meetingRepository.save(meeting);
        return MeetingResponse.from(saved);
    }

    @Transactional
    public MeetingResponse endMeeting(String code, Long userId) {
        Meeting meeting = findMeetingByCode(code);
        verifyHost(meeting, userId);

        Instant now = Instant.now();
        meeting.setStatus(Meeting.Status.ENDED);
        if (meeting.getEndedAt() == null) {
            meeting.setEndedAt(now);
        }
        Meeting saved = meetingRepository.save(meeting);

        List<MeetingParticipant> activeParticipants = participantRepository.findByMeetingIdAndStatusIn(
                saved.getId(),
                List.of(MeetingParticipant.Status.ADMITTED, MeetingParticipant.Status.WAITING));

        for (MeetingParticipant participant : activeParticipants) {
            participant.setStatus(MeetingParticipant.Status.LEFT);
            participant.setLeftAt(now);
        }
        participantRepository.saveAll(activeParticipants);

        return MeetingResponse.from(saved);
    }

    @Transactional
    public void deleteMeeting(Long id, Long userId) {
        Meeting meeting = meetingRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Meeting not found"));
        verifyHost(meeting, userId);

        if (meeting.getStatus() != Meeting.Status.SCHEDULED) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Only scheduled meetings can be deleted");
        }

        participantRepository.deleteByMeetingId(meeting.getId());
        meetingRepository.delete(meeting);
    }

    private MeetingParticipant resolveOrCreateParticipant(
            Meeting meeting,
            User user,
            String displayName,
            MeetingParticipant.Role role,
            MeetingParticipant.Status status) {

        if (user != null) {
            MeetingParticipant existing = participantRepository
                    .findFirstByMeetingIdAndUserIdOrderByJoinedAtDesc(meeting.getId(), user.getId())
                    .orElse(null);
            if (existing != null) {
                existing.setDisplayName(displayName);
                existing.setRole(role);
                existing.setStatus(status);
                existing.setLeftAt(null);
                return existing;
            }
        }

        return MeetingParticipant.builder()
                .meeting(meeting)
                .user(user)
                .displayName(displayName)
                .role(role)
                .status(status)
                .build();
    }

    private Meeting findMeetingByCode(String code) {
        return meetingRepository.findByMeetingCode(code)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Meeting not found"));
    }

    private void verifyHost(Meeting meeting, Long userId) {
        if (!meeting.getHost().getId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the meeting host can perform this action");
        }
    }

    private String generateUniqueMeetingCode() {
        for (int attempt = 0; attempt < MAX_CODE_GENERATION_ATTEMPTS; attempt++) {
            String code = String.format(
                    "%03d-%03d-%04d",
                    SECURE_RANDOM.nextInt(1000),
                    SECURE_RANDOM.nextInt(1000),
                    SECURE_RANDOM.nextInt(10000));
            if (!meetingRepository.existsByMeetingCode(code)) {
                return code;
            }
        }
        throw new ResponseStatusException(
                HttpStatus.INTERNAL_SERVER_ERROR,
                "Unable to generate a unique meeting code");
    }
}
