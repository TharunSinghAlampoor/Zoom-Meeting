package com.zoomclone.repository;

import com.zoomclone.entity.MeetingParticipant;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface MeetingParticipantRepository extends JpaRepository<MeetingParticipant, Long> {

    @Query("""
            SELECT mp FROM MeetingParticipant mp
            LEFT JOIN FETCH mp.user
            WHERE mp.meeting.id = :meetingId
              AND mp.status = com.zoomclone.entity.MeetingParticipant$Status.ADMITTED
            """)
    List<MeetingParticipant> findAdmittedWithUserByMeetingId(@Param("meetingId") Long meetingId);

    Optional<MeetingParticipant> findFirstByMeetingIdAndUserIdOrderByJoinedAtDesc(Long meetingId, Long userId);

    Optional<MeetingParticipant> findFirstByMeetingMeetingCodeAndUserIdOrderByJoinedAtDesc(
            String meetingCode,
            Long userId);

    Optional<MeetingParticipant> findFirstByUserIdOrderByJoinedAtDesc(Long userId);

    Optional<MeetingParticipant> findByIdAndMeetingMeetingCode(Long id, String meetingCode);

    List<MeetingParticipant> findByMeetingIdAndStatusIn(
            Long meetingId,
            Collection<MeetingParticipant.Status> statuses);

    @Query("SELECT mp.meeting.id, COUNT(mp) FROM MeetingParticipant mp WHERE mp.meeting.id IN :meetingIds GROUP BY mp.meeting.id")
    List<Object[]> countParticipantsByMeetingIds(@Param("meetingIds") Collection<Long> meetingIds);

    void deleteByMeetingId(Long meetingId);
}
