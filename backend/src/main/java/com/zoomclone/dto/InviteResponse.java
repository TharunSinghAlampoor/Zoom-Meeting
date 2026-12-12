package com.zoomclone.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class InviteResponse {

    private String meetingCode;
    private String provider;
    private boolean testMode;
    private int totalRequested;
    private int sentCount;
    private int failedCount;
    private List<String> sent;
    private List<String> failed;
    private List<RecipientResult> results;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class RecipientResult {
        private String email;
        private String status;
        private String messageId;
        private String error;
    }
}
