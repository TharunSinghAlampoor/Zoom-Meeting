package com.zoomclone.repository;

import com.zoomclone.entity.ChatChannelMember;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;

public interface ChatChannelMemberRepository extends JpaRepository<ChatChannelMember, Long> {

    boolean existsByChannelIdAndUserId(Long channelId, Long userId);

    @Query("""
            SELECT m.channel.id, COUNT(m)
            FROM ChatChannelMember m
            WHERE m.channel.id IN :channelIds
            GROUP BY m.channel.id
            """)
    List<Object[]> countMembersByChannelIds(@Param("channelIds") Collection<Long> channelIds);

    @Query("""
            SELECT m FROM ChatChannelMember m
            JOIN FETCH m.user
            WHERE m.channel.id = :channelId
            ORDER BY m.joinedAt ASC, m.id ASC
            """)
    List<ChatChannelMember> findByChannelIdWithUsers(@Param("channelId") Long channelId);
}
