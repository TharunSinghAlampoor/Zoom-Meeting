package com.zoomclone.dto;

import com.zoomclone.entity.MeetingParticipant;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

/**
 * Lobby entry representing a participant waiting for host or co-host admission.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class WaitingParticipantDto {

    private Long id;
    private String displayName;
    private Instant joinedAt;

    public static WaitingParticipantDto from(MeetingParticipant participant) {
        return WaitingParticipantDto.builder()
                .id(participant.getId())
                .displayName(participant.getDisplayName())
                .joinedAt(participant.getJoinedAt())
                .build();
    }
}
