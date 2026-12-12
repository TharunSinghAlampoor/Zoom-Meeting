package com.zoomclone.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * LiveKit SFU token payload returned when a meeting upgrades from mesh to SFU.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class LiveKitTokenResponse {

    private String mediaMode;
    private String livekitToken;
    private String livekitUrl;
}
