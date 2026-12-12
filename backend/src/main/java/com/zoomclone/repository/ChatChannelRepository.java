package com.zoomclone.repository;

import com.zoomclone.entity.ChatChannel;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface ChatChannelRepository extends JpaRepository<ChatChannel, Long> {

    @Query("""
            SELECT DISTINCT c FROM ChatChannel c
            LEFT JOIN FETCH c.createdBy
            JOIN ChatChannelMember m ON m.channel.id = c.id
            WHERE m.user.id = :userId
            ORDER BY c.createdAt DESC, c.id DESC
            """)
    List<ChatChannel> findChannelsForUser(@Param("userId") Long userId);
}
