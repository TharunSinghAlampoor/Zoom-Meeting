package com.zoomclone.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class CreateMeetingRequest {

    @NotBlank(message = "Title is required")
    @Size(max = 255, message = "Title must be at most 255 characters")
    private String title;

    @Size(max = 64, message = "Passcode must be at most 64 characters")
    private String passcode;

    private Boolean waitingRoomEnabled;

    @JsonAlias("scheduledAt")
    private Instant scheduledStart;

    @Min(value = 1, message = "Duration must be at least 1 minute")
    @Max(value = 1440, message = "Duration must be at most 1440 minutes")
    private Integer durationMinutes;

    private Boolean autoGeneratePasscode;

    public CreateMeetingRequest(
            String title,
            String passcode,
            Boolean waitingRoomEnabled,
            Instant scheduledStart,
            Integer durationMinutes) {
        this.title = title;
        this.passcode = passcode;
        this.waitingRoomEnabled = waitingRoomEnabled;
        this.scheduledStart = scheduledStart;
        this.durationMinutes = durationMinutes;
    }
}
