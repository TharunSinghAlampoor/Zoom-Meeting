package com.zoomclone.repository;

import com.zoomclone.entity.PollVote;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface PollVoteRepository extends JpaRepository<PollVote, Long> {

    @Query("""
            SELECT pv FROM PollVote pv
            JOIN FETCH pv.participant p
            JOIN FETCH pv.option o
            WHERE pv.poll.id IN :pollIds
            ORDER BY pv.votedAt ASC, pv.id ASC
            """)
    List<PollVote> findByPollIdIn(@Param("pollIds") List<Long> pollIds);

    List<PollVote> findByPollIdAndParticipantId(Long pollId, Long participantId);

    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM PollVote pv WHERE pv.poll.id = :pollId AND pv.participant.id = :participantId")
    void deleteByPollIdAndParticipantId(@Param("pollId") Long pollId, @Param("participantId") Long participantId);
}
