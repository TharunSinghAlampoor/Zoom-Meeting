package com.zoomclone.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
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
        UNMUTE,
        MUTE_ALL,
        LOWER_ALL_HANDS,
        REMOVE,
        LOCK,
        UNLOCK,
        PROMOTE_CO_HOST,
        DEMOTE_CO_HOST,
        ADMIT,
        DENY,
        END
    }

    @NotNull(message = "Host action type is required")
    private ActionType type;

    @JsonAlias("targetId")
    private Long targetParticipantId;

    private Boolean locked;
}
