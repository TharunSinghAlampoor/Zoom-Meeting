package com.zoomclone.repository;

import com.zoomclone.entity.MeetingInvite;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface MeetingInviteRepository extends JpaRepository<MeetingInvite, Long> {

    List<MeetingInvite> findByMeetingIdOrderBySentAtDescIdDesc(Long meetingId);

    void deleteByMeetingId(Long meetingId);
}
