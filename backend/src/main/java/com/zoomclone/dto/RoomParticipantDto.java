package com.zoomclone.dto;

import com.zoomclone.entity.MeetingParticipant;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RoomParticipantDto {

    private Long id;
    private String displayName;
    private MeetingParticipant.Role role;
    private String avatarUrl;
    private boolean micEnabled;
    private boolean cameraEnabled;
    private boolean handRaised;
    private boolean mutedByHost;
    private boolean screenSharing;
}
