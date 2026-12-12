package com.zoomclone.repository;

import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingParticipant;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface MeetingRepository extends JpaRepository<Meeting, Long> {

    Optional<Meeting> findByMeetingCode(String meetingCode);

    @Query("SELECT m FROM Meeting m JOIN FETCH m.host WHERE m.meetingCode = :meetingCode")
    Optional<Meeting> findByMeetingCodeWithHost(@Param("meetingCode") String meetingCode);

    boolean existsByMeetingCode(String meetingCode);

    long countByStatus(Meeting.Status status);

    @Query("SELECT m.host.id, COUNT(m) FROM Meeting m WHERE m.host.id IN :hostIds GROUP BY m.host.id")
    List<Object[]> countMeetingsByHostIds(@Param("hostIds") Collection<Long> hostIds);

    @Query(
            value = """
                    SELECT m FROM Meeting m
                    JOIN FETCH m.host h
                    WHERE (:status IS NULL OR m.status = :status)
                      AND (:q IS NULL
                           OR LOWER(m.meetingCode) LIKE LOWER(CONCAT('%', :q, '%'))
                           OR LOWER(m.title) LIKE LOWER(CONCAT('%', :q, '%'))
                           OR LOWER(h.name) LIKE LOWER(CONCAT('%', :q, '%'))
                           OR LOWER(h.email) LIKE LOWER(CONCAT('%', :q, '%')))
                    ORDER BY m.createdAt DESC, m.id DESC
                    """,
            countQuery = """
                    SELECT COUNT(m) FROM Meeting m
                    JOIN m.host h
                    WHERE (:status IS NULL OR m.status = :status)
                      AND (:q IS NULL
                           OR LOWER(m.meetingCode) LIKE LOWER(CONCAT('%', :q, '%'))
                           OR LOWER(m.title) LIKE LOWER(CONCAT('%', :q, '%'))
                           OR LOWER(h.name) LIKE LOWER(CONCAT('%', :q, '%'))
                           OR LOWER(h.email) LIKE LOWER(CONCAT('%', :q, '%')))
                    """
    )
    Page<Meeting> searchAdminMeetings(
            @Param("status") Meeting.Status status,
            @Param("q") String q,
            Pageable pageable);

    @Query("""
            SELECT m FROM Meeting m
            JOIN FETCH m.host
            WHERE m.status = com.zoomclone.entity.Meeting$Status.SCHEDULED
              AND m.reminderSentAt IS NULL
              AND m.scheduledAt IS NOT NULL
              AND m.scheduledAt >= :windowStart
              AND m.scheduledAt <= :windowEnd
            """)
    List<Meeting> findMeetingsNeedingReminder(
            @Param("windowStart") Instant windowStart,
            @Param("windowEnd") Instant windowEnd);

    @Query(
            value = """
                    SELECT m FROM Meeting m
                    WHERE m.host.id = :userId
                       OR EXISTS (
                           SELECT 1 FROM MeetingParticipant mp
                           WHERE mp.meeting = m
                             AND mp.user.id = :userId
                             AND mp.status = :admittedStatus
                       )
                    ORDER BY m.createdAt DESC, m.id DESC
                    """,
            countQuery = """
                    SELECT COUNT(m) FROM Meeting m
                    WHERE m.host.id = :userId
                       OR EXISTS (
                           SELECT 1 FROM MeetingParticipant mp
                           WHERE mp.meeting = m
                             AND mp.user.id = :userId
                             AND mp.status = :admittedStatus
                       )
                    """
    )
    Page<Meeting> findAllForUserByStatus(
            @Param("userId") Long userId,
            @Param("admittedStatus") MeetingParticipant.Status admittedStatus,
            Pageable pageable);

    default Page<Meeting> findAllForUser(Long userId, Pageable pageable) {
        return findAllForUserByStatus(userId, MeetingParticipant.Status.ADMITTED, pageable);
    }
}
