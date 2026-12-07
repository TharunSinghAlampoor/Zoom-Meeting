package com.zoomclone.dto;

import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class HostActionRequest {

    public enum ActionType {
        MUTE,
        MUTE_ALL,
        REMOVE,
        LOCK,
        PROMOTE_CO_HOST,
        ADMIT,
        DENY
    }

    @NotNull(message = "Host action type is required")
    private ActionType type;

    private Long targetParticipantId;

    private Boolean locked;
}
