package com.zoomclone.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Response payload containing a time-limited stream or download URL for a recording.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PresignedUrlResponse {

    private Long recordingId;
    private String url;
    private long expiresInSeconds;
    private String mimeType;
    private String storageKey;
}
