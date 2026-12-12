package com.zoomclone.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.zoomclone.entity.Meeting;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

public final class AdminDtos {

    private AdminDtos() {
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AdminUserDto {
        private Long id;
        private String name;
        private String email;

        @JsonProperty("isAdmin")
        private boolean isAdmin;

        @JsonProperty("isBanned")
        private boolean isBanned;

        private long meetingCount;
        private Instant createdAt;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AdminMeetingDto {
        private Long id;
        private String meetingCode;
        private String title;
        private Long hostId;
        private String hostName;
        private String hostEmail;
        private Meeting.Status status;
        private Instant scheduledAt;
        private Integer durationMinutes;
        private long participantCount;
        private Instant createdAt;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AdminStatsDto {
        private long totalUsers;
        private long activeUsers;
        private long bannedUsers;
        private long totalMeetings;
        private long activeMeetings;
        private long scheduledMeetings;
        private long endedMeetings;
        private long totalRecordings;
        private long totalParticipants;
    }
}
