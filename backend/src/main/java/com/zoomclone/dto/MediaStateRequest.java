package com.zoomclone.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class MediaStateRequest {

    private Boolean micEnabled;
    private Boolean cameraEnabled;
    private Boolean screenSharing;

    public MediaStateRequest(Boolean micEnabled, Boolean cameraEnabled) {
        this(micEnabled, cameraEnabled, null);
    }
}
