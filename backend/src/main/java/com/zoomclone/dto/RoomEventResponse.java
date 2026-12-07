package com.zoomclone.dto;

import com.zoomclone.entity.MeetingParticipant;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RoomEventResponse {

    private String type;
    private String meetingCode;
    private Long participantId;
    private String displayName;
    private Long targetParticipantId;
    private MeetingParticipant.Role role;
    private String emoji;
    private Boolean handRaised;
    private Boolean micEnabled;
    private Boolean cameraEnabled;
    private Boolean locked;
    private Instant timestamp;
}
