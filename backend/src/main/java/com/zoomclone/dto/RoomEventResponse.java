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
    private String captionText;
    private Boolean captionFinal;
    private Boolean handRaised;
    private Boolean micEnabled;
    private Boolean cameraEnabled;
    private Boolean mutedByHost;
    private Boolean screenSharing;
    private Boolean locked;
    private Boolean waitingRoomEnabled;
    private Boolean passcodeRequired;
    private String mediaMode;
    private String joinToken;
    private String livekitToken;
    private String livekitUrl;
    private Object payload;
    private Instant timestamp;
}
