package com.zoomclone.repository;

import com.zoomclone.entity.BreakoutRoom;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface BreakoutRoomRepository extends JpaRepository<BreakoutRoom, Long> {

    List<BreakoutRoom> findByMeetingIdOrderByRoomIndexAsc(Long meetingId);

    void deleteByMeetingId(Long meetingId);
}
