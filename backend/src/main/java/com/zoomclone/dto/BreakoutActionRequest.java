package com.zoomclone.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class BreakoutActionRequest {

    public enum ActionType {
        OPEN,
        CLOSE,
        BROADCAST
    }

    @NotNull(message = "Breakout action type is required")
    private ActionType type;

    private String message;

    @Min(1)
    @Max(180)
    private Integer durationMinutes;
}
