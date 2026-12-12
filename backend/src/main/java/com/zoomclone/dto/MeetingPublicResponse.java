package com.zoomclone.dto;

import com.zoomclone.entity.Meeting;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MeetingPublicResponse {

    private String meetingCode;
    private String title;
    private Long hostId;
    private String hostName;
    private Meeting.Status status;
    private Instant scheduledStart;
    private Integer durationMinutes;
    private boolean passcodeRequired;
    private boolean waitingRoomEnabled;
    private boolean locked;

    public static MeetingPublicResponse from(Meeting meeting) {
        return MeetingPublicResponse.builder()
                .meetingCode(meeting.getMeetingCode())
                .title(meeting.getTitle())
                .hostId(meeting.getHost() != null ? meeting.getHost().getId() : null)
                .hostName(meeting.getHost().getName())
                .status(meeting.getStatus())
                .scheduledStart(meeting.getScheduledAt())
                .durationMinutes(meeting.getDurationMinutes())
                .passcodeRequired(meeting.getPasscode() != null)
                .waitingRoomEnabled(meeting.isWaitingRoomEnabled())
                .locked(meeting.isLocked())
                .build();
    }
}
