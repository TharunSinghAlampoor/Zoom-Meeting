package com.zoomclone.repository;

import com.zoomclone.entity.ChatMessage;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;

public interface ChatMessageRepository extends JpaRepository<ChatMessage, Long> {

    @Query("""
            SELECT c FROM ChatMessage c
            WHERE c.meeting.id = :meetingId
              AND (:since IS NULL OR c.sentAt >= :since)
              AND (
                  c.recipientParticipantId IS NULL
                  OR c.senderParticipantId = :participantId
                  OR c.recipientParticipantId = :participantId
              )
            ORDER BY c.sentAt ASC, c.id ASC
            """)
    List<ChatMessage> findVisibleHistory(
            @Param("meetingId") Long meetingId,
            @Param("participantId") Long participantId,
            @Param("since") Instant since);
}
