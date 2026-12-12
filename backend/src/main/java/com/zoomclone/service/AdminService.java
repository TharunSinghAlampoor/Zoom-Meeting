package com.zoomclone.service;

import com.zoomclone.dto.AdminDtos;
import com.zoomclone.dto.PagedResponse;
import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.User;
import com.zoomclone.repository.MeetingParticipantRepository;
import com.zoomclone.repository.MeetingRepository;
import com.zoomclone.repository.RecordingRepository;
import com.zoomclone.repository.RefreshTokenRepository;
import com.zoomclone.repository.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Administrative management operations: user search/ban/unban, system stats,
 * and cross-table meeting inspection/deletion strictly guarded by user.isAdmin.
 */
@Service
@Slf4j
public class AdminService {

    private static final int MAX_PAGE_SIZE = 100;

    private final UserRepository userRepository;
    private final MeetingRepository meetingRepository;
    private final MeetingParticipantRepository participantRepository;
    private final RecordingRepository recordingRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final JdbcTemplate jdbcTemplate;
    private final LiveKitService liveKitService;
    private final RoomEventPublisher signalingService;

    @Autowired
    public AdminService(
            UserRepository userRepository,
            MeetingRepository meetingRepository,
            MeetingParticipantRepository participantRepository,
            RecordingRepository recordingRepository,
            RefreshTokenRepository refreshTokenRepository,
            @Autowired(required = false) JdbcTemplate jdbcTemplate,
            @Autowired(required = false) LiveKitService liveKitService,
            @Autowired(required = false) RoomEventPublisher signalingService) {
        this.userRepository = userRepository;
        this.meetingRepository = meetingRepository;
        this.participantRepository = participantRepository;
        this.recordingRepository = recordingRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.jdbcTemplate = jdbcTemplate;
        this.liveKitService = liveKitService;
        this.signalingService = signalingService;
    }

    @Transactional(readOnly = true)
    public User requireAdmin(Long userId) {
        if (userId == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found"));
        if (user.isBanned() || !user.isAdmin()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Administrator access required");
        }
        return user;
    }

    @Transactional(readOnly = true)
    public PagedResponse<AdminDtos.AdminUserDto> listUsers(int page, int size, String search) {
        int safePage = Math.max(0, page);
        int safeSize = Math.min(Math.max(1, size), MAX_PAGE_SIZE);
        String q = normalizeSearch(search);

        Page<User> userPage = userRepository.searchAdminUsers(q, PageRequest.of(safePage, safeSize));
        List<Long> userIds = userPage.getContent().stream().map(User::getId).toList();
        Map<Long, Long> meetingCounts = new HashMap<>();
        if (!userIds.isEmpty()) {
            for (Object[] row : meetingRepository.countMeetingsByHostIds(userIds)) {
                meetingCounts.put(((Number) row[0]).longValue(), ((Number) row[1]).longValue());
            }
        }

        Page<AdminDtos.AdminUserDto> mapped = userPage.map(u -> AdminDtos.AdminUserDto.builder()
                .id(u.getId())
                .name(u.getName())
                .email(u.getEmail())
                .isAdmin(u.isAdmin())
                .isBanned(u.isBanned())
                .meetingCount(meetingCounts.getOrDefault(u.getId(), 0L))
                .createdAt(u.getCreatedAt())
                .build());
        return PagedResponse.from(mapped);
    }

    @Transactional(readOnly = true)
    public PagedResponse<AdminDtos.AdminMeetingDto> listMeetings(
            int page,
            int size,
            Meeting.Status status,
            String search) {
        int safePage = Math.max(0, page);
        int safeSize = Math.min(Math.max(1, size), MAX_PAGE_SIZE);
        String q = normalizeSearch(search);

        Page<Meeting> meetingPage = meetingRepository.searchAdminMeetings(status, q, PageRequest.of(safePage, safeSize));
        List<Long> meetingIds = meetingPage.getContent().stream().map(Meeting::getId).toList();
        Map<Long, Long> participantCounts = new HashMap<>();
        if (!meetingIds.isEmpty()) {
            for (Object[] row : participantRepository.countParticipantsByMeetingIds(meetingIds)) {
                participantCounts.put(((Number) row[0]).longValue(), ((Number) row[1]).longValue());
            }
        }

        Page<AdminDtos.AdminMeetingDto> mapped = meetingPage.map(m -> AdminDtos.AdminMeetingDto.builder()
                .id(m.getId())
                .meetingCode(m.getMeetingCode())
                .title(m.getTitle())
                .hostId(m.getHost().getId())
                .hostName(m.getHost().getName())
                .hostEmail(m.getHost().getEmail())
                .status(m.getStatus())
                .scheduledAt(m.getScheduledAt())
                .durationMinutes(m.getDurationMinutes())
                .participantCount(participantCounts.getOrDefault(m.getId(), 0L))
                .createdAt(m.getCreatedAt())
                .build());
        return PagedResponse.from(mapped);
    }

    @Transactional
    public AdminDtos.AdminUserDto setBanStatus(Long adminUserId, Long targetUserId, boolean banned) {
        if (banned && adminUserId != null && adminUserId.equals(targetUserId)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Administrators cannot ban their own account");
        }
        User target = userRepository.findById(targetUserId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));
        target.setBanned(banned);
        User saved = userRepository.save(target);
        if (banned && refreshTokenRepository != null) {
            refreshTokenRepository.revokeAllForUser(targetUserId);
        }

        long meetingCount = 0L;
        for (Object[] row : meetingRepository.countMeetingsByHostIds(List.of(saved.getId()))) {
            meetingCount = ((Number) row[1]).longValue();
        }
        log.info("[AdminService] Admin {} {} user {} ({})",
                adminUserId, banned ? "BANNED" : "UNBANNED", saved.getId(), saved.getEmail());

        return AdminDtos.AdminUserDto.builder()
                .id(saved.getId())
                .name(saved.getName())
                .email(saved.getEmail())
                .isAdmin(saved.isAdmin())
                .isBanned(saved.isBanned())
                .meetingCount(meetingCount)
                .createdAt(saved.getCreatedAt())
                .build();
    }

    @Transactional
    public void deleteMeeting(Long meetingId) {
        Meeting meeting = meetingRepository.findById(meetingId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Meeting not found"));
        String meetingCode = meeting.getMeetingCode();
        Meeting.Status status = meeting.getStatus();

        if (jdbcTemplate != null) {
            jdbcTemplate.update(
                    "DELETE FROM poll_votes WHERE poll_id IN (SELECT id FROM polls WHERE meeting_id = ?)",
                    meetingId);
            jdbcTemplate.update(
                    "DELETE FROM poll_options WHERE poll_id IN (SELECT id FROM polls WHERE meeting_id = ?)",
                    meetingId);
            jdbcTemplate.update("DELETE FROM polls WHERE meeting_id = ?", meetingId);
            jdbcTemplate.update(
                    "DELETE FROM breakout_assignments WHERE breakout_room_id IN (SELECT id FROM breakout_rooms WHERE meeting_id = ?)",
                    meetingId);
            jdbcTemplate.update("DELETE FROM breakout_rooms WHERE meeting_id = ?", meetingId);
            jdbcTemplate.update("DELETE FROM chat_messages WHERE meeting_id = ?", meetingId);
            jdbcTemplate.update("DELETE FROM recordings WHERE meeting_id = ?", meetingId);
            jdbcTemplate.update("DELETE FROM meeting_invites WHERE meeting_id = ?", meetingId);
            jdbcTemplate.update("DELETE FROM meeting_participants WHERE meeting_id = ?", meetingId);
            jdbcTemplate.update("DELETE FROM meetings WHERE id = ?", meetingId);
        } else {
            participantRepository.deleteByMeetingId(meetingId);
            meetingRepository.delete(meeting);
        }

        if (liveKitService != null && status == Meeting.Status.ACTIVE) {
            liveKitService.deleteRoomSafely(meetingCode);
        }
        if (signalingService != null && status == Meeting.Status.ACTIVE) {
            signalingService.broadcastRoomEvent(meetingCode, "MEETING_ENDED", null, "Administrator", null);
        }
        log.info("[AdminService] Force-deleted meeting id={} code={}", meetingId, meetingCode);
    }

    @Transactional(readOnly = true)
    public AdminDtos.AdminStatsDto getStats() {
        long totalUsers = userRepository.count();
        long bannedUsers = userRepository.countByIsBannedTrue();
        long activeUsers = Math.max(0L, totalUsers - bannedUsers);
        long totalMeetings = meetingRepository.count();
        long activeMeetings = meetingRepository.countByStatus(Meeting.Status.ACTIVE);
        long scheduledMeetings = meetingRepository.countByStatus(Meeting.Status.SCHEDULED);
        long endedMeetings = meetingRepository.countByStatus(Meeting.Status.ENDED);
        long totalRecordings = recordingRepository != null ? recordingRepository.count() : 0L;
        long totalParticipants = participantRepository.count();

        return AdminDtos.AdminStatsDto.builder()
                .totalUsers(totalUsers)
                .activeUsers(activeUsers)
                .bannedUsers(bannedUsers)
                .totalMeetings(totalMeetings)
                .activeMeetings(activeMeetings)
                .scheduledMeetings(scheduledMeetings)
                .endedMeetings(endedMeetings)
                .totalRecordings(totalRecordings)
                .totalParticipants(totalParticipants)
                .build();
    }

    private static String normalizeSearch(String search) {
        if (search == null || search.isBlank()) {
            return null;
        }
        return search.trim();
    }
}
