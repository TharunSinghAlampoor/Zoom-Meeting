package com.zoomclone.repository;

import com.zoomclone.entity.BreakoutAssignment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface BreakoutAssignmentRepository extends JpaRepository<BreakoutAssignment, Long> {

    @Query("""
            SELECT ba FROM BreakoutAssignment ba
            JOIN FETCH ba.breakoutRoom br
            JOIN FETCH ba.participant p
            WHERE br.meeting.id = :meetingId
            ORDER BY br.roomIndex ASC, p.id ASC
            """)
    List<BreakoutAssignment> findAllByMeetingId(@Param("meetingId") Long meetingId);

    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM BreakoutAssignment ba WHERE ba.participant.id = :participantId AND ba.breakoutRoom.meeting.id = :meetingId")
    void deleteByMeetingIdAndParticipantId(@Param("meetingId") Long meetingId, @Param("participantId") Long participantId);

    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM BreakoutAssignment ba WHERE ba.breakoutRoom.meeting.id = :meetingId")
    void deleteAllByMeetingId(@Param("meetingId") Long meetingId);
}
