package com.zoomclone.repository;

import com.zoomclone.entity.ChatChannelMessage;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;

public interface ChatChannelMessageRepository extends JpaRepository<ChatChannelMessage, Long> {

    @Query("""
            SELECT m FROM ChatChannelMessage m
            LEFT JOIN FETCH m.sender
            WHERE m.channel.id = :channelId
              AND (:since IS NULL OR m.sentAt >= :since)
            ORDER BY m.sentAt ASC, m.id ASC
            """)
    List<ChatChannelMessage> findChannelMessages(
            @Param("channelId") Long channelId,
            @Param("since") Instant since);
}
