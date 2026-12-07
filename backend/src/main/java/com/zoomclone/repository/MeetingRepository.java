package com.zoomclone.repository;

import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingParticipant;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface MeetingRepository extends JpaRepository<Meeting, Long> {

    Optional<Meeting> findByMeetingCode(String meetingCode);

    boolean existsByMeetingCode(String meetingCode);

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
