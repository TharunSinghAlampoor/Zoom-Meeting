package com.zoomclone.service;

import com.zoomclone.dto.CreateMeetingRequest;
import com.zoomclone.dto.InviteResponse;
import com.zoomclone.dto.JoinMeetingRequest;
import com.zoomclone.dto.JoinMeetingResponse;
import com.zoomclone.dto.LiveKitTokenResponse;
import com.zoomclone.dto.MeetingPublicResponse;
import com.zoomclone.dto.MeetingResponse;
import com.zoomclone.dto.PagedResponse;
import com.zoomclone.dto.UpdateMeetingRequest;
import com.zoomclone.dto.WaitingParticipantDto;
import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingInvite;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.entity.Recording;
import com.zoomclone.entity.User;
import com.zoomclone.repository.MeetingInviteRepository;
import com.zoomclone.repository.MeetingParticipantRepository;
import com.zoomclone.repository.MeetingRepository;
import com.zoomclone.repository.RecordingRepository;
import com.zoomclone.repository.UserRepository;
import com.zoomclone.security.JwtUtil;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

@Service
@Slf4j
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
    private final LiveKitService liveKitService;
    private final String configuredMediaMode;
    private final int sfuThreshold;
    private final RecordingRepository recordingRepository;
    private final MeetingInviteRepository meetingInviteRepository;
    private final EmailService emailService;

    public MeetingService(
            MeetingRepository meetingRepository,
            MeetingParticipantRepository participantRepository,
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            JwtUtil jwtUtil) {
        this(meetingRepository, participantRepository, userRepository, passwordEncoder, jwtUtil, null, "mesh", 4);
    }

    public MeetingService(
            MeetingRepository meetingRepository,
            MeetingParticipantRepository participantRepository,
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            JwtUtil jwtUtil,
            LiveKitService liveKitService,
            String configuredMediaMode,
            int sfuThreshold) {
        this(
                meetingRepository,
                participantRepository,
                userRepository,
                passwordEncoder,
                jwtUtil,
                liveKitService,
                configuredMediaMode,
                sfuThreshold,
                null,
                null,
                null);
    }

    @Autowired
    public MeetingService(
            MeetingRepository meetingRepository,
            MeetingParticipantRepository participantRepository,
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            JwtUtil jwtUtil,
            @Autowired(required = false) LiveKitService liveKitService,
            @Value("${app.media.mode:mesh}") String configuredMediaMode,
            @Value("${app.media.sfu-threshold:4}") int sfuThreshold,
            @Autowired(required = false) RecordingRepository recordingRepository,
            @Autowired(required = false) MeetingInviteRepository meetingInviteRepository,
            @Autowired(required = false) EmailService emailService) {
        this.meetingRepository = meetingRepository;
        this.participantRepository = participantRepository;
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtUtil = jwtUtil;
        this.liveKitService = liveKitService;
        this.configuredMediaMode = configuredMediaMode;
        this.sfuThreshold = sfuThreshold;
        this.recordingRepository = recordingRepository;
        this.meetingInviteRepository = meetingInviteRepository;
        this.emailService = emailService;
    }

    public String getConfiguredMediaMode() {
        return configuredMediaMode;
    }

    public static boolean resolveUseSfu(
            String configuredMode,
            int admittedCount,
            int sfuThreshold,
            boolean livekitReady) {
        if (!livekitReady) {
            return "sfu".equalsIgnoreCase(configuredMode);
        }
        if ("sfu".equalsIgnoreCase(configuredMode) || "auto".equalsIgnoreCase(configuredMode)) {
            return true;
        }
        return admittedCount > sfuThreshold;
    }

    @Transactional
    public MeetingResponse createMeeting(Long userId, CreateMeetingRequest request) {
        if (request.getScheduledStart() != null
                && request.getScheduledStart().isBefore(Instant.now().minusSeconds(60))) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Scheduled start time cannot be in the past");
        }

        User host = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found"));

        String rawPasscode = null;
        if (request.getPasscode() != null && !request.getPasscode().isBlank()) {
            rawPasscode = request.getPasscode().trim();
        } else if (Boolean.TRUE.equals(request.getAutoGeneratePasscode())) {
            rawPasscode = generateMeetingPasscode();
        }
        String encodedPasscode = rawPasscode != null ? passwordEncoder.encode(rawPasscode) : null;

        Meeting meeting = Meeting.builder()
                .meetingCode(generateUniqueMeetingCode())
                .title(request.getTitle().trim())
                .host(host)
                .status(Meeting.Status.SCHEDULED)
                .passcode(encodedPasscode)
                .hostPasscode(rawPasscode)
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

        return MeetingResponse.from(savedMeeting, userId);
    }

    @Transactional(readOnly = true)
    public PagedResponse<MeetingResponse> getMyMeetings(Long userId, int page, int size) {
        int safePage = Math.max(0, page);
        int safeSize = Math.min(Math.max(1, size), MAX_PAGE_SIZE);
        Page<MeetingResponse> mapped = meetingRepository
                .findAllForUser(userId, PageRequest.of(safePage, safeSize))
                .map(meeting -> MeetingResponse.from(meeting, userId));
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

        if (meeting.getPasscode() != null) {
            String rawPasscode = request != null ? request.getPasscode() : null;
            boolean hostDirectEntry = isHost && (rawPasscode == null || rawPasscode.isBlank());
            if (!hostDirectEntry
                    && (rawPasscode == null || !passwordEncoder.matches(rawPasscode, meeting.getPasscode()))) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid meeting passcode");
            }
        }

        MeetingParticipant existingUserParticipant = (user != null)
                ? participantRepository.findFirstByMeetingIdAndUserIdOrderByJoinedAtDesc(meeting.getId(), user.getId()).orElse(null)
                : null;
        if (existingUserParticipant != null && existingUserParticipant.getStatus() == MeetingParticipant.Status.REMOVED) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You were removed from this meeting by the host");
        }

        MeetingParticipant.Status participantStatus = (meeting.isWaitingRoomEnabled() && !isHost)
                ? ((existingUserParticipant != null && existingUserParticipant.getStatus() == MeetingParticipant.Status.ADMITTED)
                        ? MeetingParticipant.Status.ADMITTED
                        : MeetingParticipant.Status.WAITING)
                : MeetingParticipant.Status.ADMITTED;

        MeetingParticipant participant = resolveOrCreateParticipant(
                meeting,
                user,
                existingUserParticipant,
                displayName,
                role,
                participantStatus);
        MeetingParticipant savedParticipant = participantRepository.save(participant);

        boolean becameActive = false;
        if (participantStatus == MeetingParticipant.Status.ADMITTED
                && meeting.getStatus() == Meeting.Status.SCHEDULED) {
            meeting.setStatus(Meeting.Status.ACTIVE);
            if (meeting.getStartedAt() == null) {
                meeting.setStartedAt(Instant.now());
            }
            meeting = meetingRepository.save(meeting);
            becameActive = true;
        }

        int admittedCount = participantRepository
                .findByMeetingIdAndStatusIn(meeting.getId(), List.of(MeetingParticipant.Status.ADMITTED))
                .size();
        boolean livekitReady = liveKitService != null && liveKitService.isConfigured();
        boolean useSfu = resolveUseSfu(configuredMediaMode, admittedCount, sfuThreshold, livekitReady);
        String resolvedMode = useSfu ? "sfu" : "mesh";

        if (useSfu && livekitReady && (becameActive || admittedCount > sfuThreshold)) {
            liveKitService.ensureRoomCreatedSafely(meeting.getMeetingCode());
        }

        String joinToken = participantStatus == MeetingParticipant.Status.WAITING
                ? jwtUtil.generateWaitingToken(
                        savedParticipant.getId(),
                        meeting.getMeetingCode(),
                        savedParticipant.getRole())
                : jwtUtil.generateJoinToken(
                        savedParticipant.getId(),
                        meeting.getMeetingCode(),
                        savedParticipant.getRole());
        long tokenExpiresIn = participantStatus == MeetingParticipant.Status.WAITING
                ? jwtUtil.getWaitingExpirationSeconds()
                : jwtUtil.getJoinExpirationSeconds();

        String livekitToken = null;
        String livekitUrl = null;
        if (useSfu && livekitReady && participantStatus == MeetingParticipant.Status.ADMITTED) {
            livekitToken = liveKitService.generateParticipantToken(
                    savedParticipant.getId(),
                    savedParticipant.getDisplayName(),
                    savedParticipant.getRole(),
                    meeting.getMeetingCode());
            livekitUrl = liveKitService.getClientWebSocketUrl();
        }

        return JoinMeetingResponse.builder()
                .joinToken(joinToken)
                .tokenType("Bearer")
                .expiresIn(tokenExpiresIn)
                .meetingCode(meeting.getMeetingCode())
                .participantId(savedParticipant.getId())
                .displayName(savedParticipant.getDisplayName())
                .role(savedParticipant.getRole())
                .status(savedParticipant.getStatus())
                .meetingStatus(meeting.getStatus())
                .mediaMode(resolvedMode)
                .livekitToken(livekitToken)
                .livekitUrl(livekitUrl)
                .hostPasscode(savedParticipant.getRole() == MeetingParticipant.Role.HOST
                        ? meeting.getHostPasscode()
                        : null)
                .meeting(JoinMeetingResponse.MeetingSummary.builder()
                        .code(meeting.getMeetingCode())
                        .title(meeting.getTitle())
                        .hostName(meeting.getHost().getName())
                        .waitingRoomEnabled(meeting.isWaitingRoomEnabled())
                        .locked(meeting.isLocked())
                        .build())
                .build();
    }

    @Transactional(readOnly = true)
    public LiveKitTokenResponse issueLiveKitToken(String code, Long participantId, Long userId) {
        Meeting meeting = findMeetingByCode(code);
        if (meeting.getStatus() == Meeting.Status.ENDED) {
            throw new ResponseStatusException(HttpStatus.GONE, "Meeting has ended");
        }

        MeetingParticipant participant = null;
        if (participantId != null) {
            participant = participantRepository.findByIdAndMeetingMeetingCode(participantId, code).orElse(null);
        } else if (userId != null) {
            participant = participantRepository
                    .findFirstByMeetingMeetingCodeAndUserIdOrderByJoinedAtDesc(code, userId)
                    .orElse(null);
        }

        if (participant == null || participant.getStatus() != MeetingParticipant.Status.ADMITTED) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only admitted participants can obtain an SFU token");
        }

        if (liveKitService == null || !liveKitService.isConfigured()) {
            return LiveKitTokenResponse.builder()
                    .mediaMode("mesh")
                    .build();
        }

        liveKitService.ensureRoomCreatedSafely(code);
        String token = liveKitService.generateParticipantToken(
                participant.getId(),
                participant.getDisplayName(),
                participant.getRole(),
                code);
        return LiveKitTokenResponse.builder()
                .mediaMode("sfu")
                .livekitToken(token)
                .livekitUrl(liveKitService.getClientWebSocketUrl())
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
            meeting.setHostPasscode(null);
        } else if (Boolean.TRUE.equals(request.getRegeneratePasscode())) {
            String generatedPasscode = generateMeetingPasscode();
            meeting.setPasscode(passwordEncoder.encode(generatedPasscode));
            meeting.setHostPasscode(generatedPasscode);
        } else if (request.isPasscodeProvided()) {
            String newPasscode = request.getPasscode();
            if (newPasscode == null || newPasscode.isBlank()) {
                meeting.setPasscode(null);
                meeting.setHostPasscode(null);
            } else {
                String trimmedPasscode = newPasscode.trim();
                meeting.setPasscode(passwordEncoder.encode(trimmedPasscode));
                meeting.setHostPasscode(trimmedPasscode);
            }
        }

        if (request.getLocked() != null) {
            meeting.setLocked(request.getLocked());
        }
        if (request.getWaitingRoomEnabled() != null) {
            meeting.setWaitingRoomEnabled(request.getWaitingRoomEnabled());
        }

        Meeting savedUpdate = meetingRepository.save(meeting);
        return MeetingResponse.from(savedUpdate, userId);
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

        if (liveKitService != null) {
            liveKitService.deleteRoomSafely(saved.getMeetingCode());
        }

        notifyRecordingReadyIfPresent(saved);

        return MeetingResponse.from(saved, userId);
    }

    @Transactional
    public InviteResponse inviteToMeeting(String code, List<String> emails) {
        if (emailService == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Email service unavailable");
        }
        Meeting meeting = meetingRepository.findByMeetingCodeWithHost(code)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Meeting not found"));
        return emailService.sendInvites(meeting, emails);
    }

    @Transactional
    public void cancelMeetingByCode(String code, Long userId) {
        Meeting meeting = findMeetingByCode(code);
        cancelScheduledMeeting(meeting, userId);
    }

    @Transactional
    public void deleteMeeting(Long id, Long userId) {
        Meeting meeting = meetingRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Meeting not found"));
        cancelScheduledMeeting(meeting, userId);
    }

    private void cancelScheduledMeeting(Meeting meeting, Long userId) {
        verifyHost(meeting, userId);

        if (meeting.getStatus() != Meeting.Status.SCHEDULED) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Only scheduled meetings can be deleted");
        }

        sendCancelledEmailsSafely(meeting);

        if (meetingInviteRepository != null) {
            meetingInviteRepository.deleteByMeetingId(meeting.getId());
        }
        participantRepository.deleteByMeetingId(meeting.getId());
        meetingRepository.delete(meeting);
    }

    private void sendCancelledEmailsSafely(Meeting meeting) {
        if (emailService == null) {
            return;
        }
        try {
            Set<String> recipients = new LinkedHashSet<>();
            if (meeting.getHost() != null && EmailService.isValidEmail(meeting.getHost().getEmail())) {
                recipients.add(meeting.getHost().getEmail().trim());
            }
            List<MeetingParticipant> admitted = participantRepository.findAdmittedWithUserByMeetingId(meeting.getId());
            if (admitted != null) {
                for (MeetingParticipant participant : admitted) {
                    if (participant.getUser() != null && EmailService.isValidEmail(participant.getUser().getEmail())) {
                        recipients.add(participant.getUser().getEmail().trim());
                    }
                }
            }
            if (meetingInviteRepository != null) {
                List<MeetingInvite> invites = meetingInviteRepository.findByMeetingIdOrderBySentAtDescIdDesc(meeting.getId());
                if (invites != null) {
                    for (MeetingInvite invite : invites) {
                        if ("SENT".equalsIgnoreCase(invite.getStatus()) && EmailService.isValidEmail(invite.getRecipientEmail())) {
                            recipients.add(invite.getRecipientEmail().trim());
                        }
                    }
                }
            }
            if (!recipients.isEmpty()) {
                emailService.sendMeetingCancelled(meeting, recipients);
            }
        } catch (Exception ex) {
            log.warn("Unable to send cancellation emails for meeting {}: {}", meeting.getMeetingCode(), ex.getMessage());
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
            log.warn("Unable to send recording-ready email for meeting {}: {}", meeting.getMeetingCode(), ex.getMessage());
        }
    }

    @Transactional(readOnly = true)
    public List<WaitingParticipantDto> getWaitingParticipants(String code, Long userId) {
        Meeting meeting = findMeetingByCode(code);
        boolean isHost = meeting.getHost().getId().equals(userId);
        if (!isHost) {
            MeetingParticipant participant = participantRepository
                    .findFirstByMeetingIdAndUserIdOrderByJoinedAtDesc(meeting.getId(), userId)
                    .orElse(null);
            boolean isCoHost = participant != null
                    && participant.getStatus() == MeetingParticipant.Status.ADMITTED
                    && participant.getRole() == MeetingParticipant.Role.CO_HOST;
            if (!isCoHost) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only HOST or CO_HOST can view waiting users");
            }
        }
        return participantRepository.findByMeetingIdAndStatusIn(
                        meeting.getId(),
                        List.of(MeetingParticipant.Status.WAITING))
                .stream()
                .map(WaitingParticipantDto::from)
                .toList();
    }

    private MeetingParticipant resolveOrCreateParticipant(
            Meeting meeting,
            User user,
            MeetingParticipant existing,
            String displayName,
            MeetingParticipant.Role role,
            MeetingParticipant.Status status) {

        if (existing != null) {
            existing.setDisplayName(displayName);
            existing.setRole(role);
            existing.setStatus(status);
            existing.setLeftAt(null);
            return existing;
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

    private String generateMeetingPasscode() {
        return String.format("%06d", 100000 + SECURE_RANDOM.nextInt(900000));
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
