package com.zoomclone.repository;

import com.zoomclone.entity.PollOption;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface PollOptionRepository extends JpaRepository<PollOption, Long> {

    List<PollOption> findByPollIdOrderByOptionIndexAsc(Long pollId);

    List<PollOption> findByPollIdInOrderByPollIdAscOptionIndexAsc(List<Long> pollIds);
}
