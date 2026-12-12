package com.zoomclone.dto;

import com.zoomclone.entity.Recording;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

/**
 * API representation of a meeting recording and its optional WebVTT subtitle track.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RecordingResponse {

    private Long id;
    private String meetingCode;
    private String meetingTitle;
    private String title;
    private String egressId;
    private String fileUrl;
    private String storageKey;
    private String publicId;
    private String mode;
    private Recording.Status status;
    private Integer durationSeconds;
    private Long fileSizeBytes;
    private Long sizeBytes;
    private String mimeType;
    private String subtitleVtt;
    private String errorMessage;
    private Instant startedAt;
    private Instant endedAt;

    public static RecordingResponse from(Recording r) {
        return RecordingResponse.builder()
                .id(r.getId())
                .meetingCode(r.getMeeting().getMeetingCode())
                .meetingTitle(r.getMeeting().getTitle())
                .title(r.getTitle())
                .egressId(r.getEgressId())
                .fileUrl(r.getFileUrl())
                .storageKey(r.getStorageKey())
                .publicId(r.getPublicId())
                .mode(r.getMode())
                .status(r.getStatus())
                .durationSeconds(r.getDurationSeconds())
                .fileSizeBytes(r.getFileSizeBytes())
                .sizeBytes(r.getFileSizeBytes())
                .mimeType(r.getMimeType())
                .subtitleVtt(r.getSubtitleVtt())
                .errorMessage(r.getErrorMessage())
                .startedAt(r.getStartedAt())
                .endedAt(r.getEndedAt())
                .build();
    }
}
