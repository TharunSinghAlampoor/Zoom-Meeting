package com.zoomclone.repository;

import com.zoomclone.entity.Poll;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface PollRepository extends JpaRepository<Poll, Long> {

    List<Poll> findByMeetingIdOrderByCreatedAtDescIdDesc(Long meetingId);

    @Query("SELECT p.meeting.meetingCode FROM Poll p WHERE p.id = :pollId")
    Optional<String> findMeetingCodeById(@Param("pollId") Long pollId);
}
