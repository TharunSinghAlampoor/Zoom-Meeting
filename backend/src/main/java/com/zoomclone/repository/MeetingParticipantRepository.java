package com.zoomclone.repository;

import com.zoomclone.entity.MeetingParticipant;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface MeetingParticipantRepository extends JpaRepository<MeetingParticipant, Long> {

    Optional<MeetingParticipant> findFirstByMeetingIdAndUserIdOrderByJoinedAtDesc(Long meetingId, Long userId);

    Optional<MeetingParticipant> findFirstByMeetingMeetingCodeAndUserIdOrderByJoinedAtDesc(
            String meetingCode,
            Long userId);

    Optional<MeetingParticipant> findFirstByUserIdOrderByJoinedAtDesc(Long userId);

    Optional<MeetingParticipant> findByIdAndMeetingMeetingCode(Long id, String meetingCode);

    List<MeetingParticipant> findByMeetingIdAndStatusIn(
            Long meetingId,
            Collection<MeetingParticipant.Status> statuses);

    void deleteByMeetingId(Long meetingId);
}
