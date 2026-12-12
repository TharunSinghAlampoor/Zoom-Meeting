package com.zoomclone.repository;

import com.zoomclone.entity.Recording;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface RecordingRepository extends JpaRepository<Recording, Long> {

    Optional<Recording> findFirstByMeetingIdAndStatusOrderByStartedAtDesc(Long meetingId, Recording.Status status);

    Optional<Recording> findByEgressId(String egressId);

    List<Recording> findByMeetingIdOrderByStartedAtDescIdDesc(Long meetingId);

    @Query("""
            SELECT r FROM Recording r
            JOIN FETCH r.meeting m
            WHERE m.host.id = :userId OR r.recordedBy.id = :userId
            ORDER BY r.startedAt DESC, r.id DESC
            """)
    List<Recording> findAllForUser(@Param("userId") Long userId);
}
