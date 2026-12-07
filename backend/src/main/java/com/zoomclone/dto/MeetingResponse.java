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
public class MeetingResponse {

    private Long id;
    private String meetingCode;
    private String title;
    private Long hostId;
    private String hostName;
    private Meeting.Status status;
    private boolean passcodeRequired;
    private boolean waitingRoomEnabled;
    private boolean locked;
    private Instant scheduledStart;
    private Integer durationMinutes;
    private Instant startedAt;
    private Instant endedAt;
    private Instant createdAt;
    private Instant updatedAt;

    public static MeetingResponse from(Meeting meeting) {
        return MeetingResponse.builder()
                .id(meeting.getId())
                .meetingCode(meeting.getMeetingCode())
                .title(meeting.getTitle())
                .hostId(meeting.getHost().getId())
                .hostName(meeting.getHost().getName())
                .status(meeting.getStatus())
                .passcodeRequired(meeting.getPasscode() != null)
                .waitingRoomEnabled(meeting.isWaitingRoomEnabled())
                .locked(meeting.isLocked())
                .scheduledStart(meeting.getScheduledAt())
                .durationMinutes(meeting.getDurationMinutes())
                .startedAt(meeting.getStartedAt())
                .endedAt(meeting.getEndedAt())
                .createdAt(meeting.getCreatedAt())
                .updatedAt(meeting.getUpdatedAt())
                .build();
    }
}
