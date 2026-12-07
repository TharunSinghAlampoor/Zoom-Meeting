package com.zoomclone.dto;

import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingParticipant;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class JoinMeetingResponse {

    private String joinToken;
    private String tokenType;
    private long expiresIn;
    private String meetingCode;
    private Long participantId;
    private String displayName;
    private MeetingParticipant.Role role;
    private MeetingParticipant.Status status;
    private Meeting.Status meetingStatus;
}
