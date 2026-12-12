package com.zoomclone.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.Size;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

@Getter
@Setter
@NoArgsConstructor
public class UpdateMeetingRequest {

    @Size(max = 255, message = "Title must be at most 255 characters")
    private String title;

    @Size(max = 64, message = "Passcode must be at most 64 characters")
    private String passcode;

    @JsonIgnore
    private boolean passcodeProvided;

    private Boolean clearPasscode;

    private Boolean regeneratePasscode;

    private Boolean locked;

    private Boolean waitingRoomEnabled;

    public void setPasscode(String passcode) {
        this.passcode = passcode;
        this.passcodeProvided = true;
    }
}
