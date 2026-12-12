package com.zoomclone.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.zoomclone.entity.CalendarEvent;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.List;

public final class CalendarDtos {

    private CalendarDtos() {
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class CreateCalendarEventRequest {
        @NotBlank(message = "Event title is required")
        @Size(max = 255, message = "Title cannot exceed 255 characters")
        private String title;

        @Size(max = 4000, message = "Description cannot exceed 4000 characters")
        private String description;

        @NotNull(message = "Start time is required")
        private Instant startTime;

        @NotNull(message = "End time is required")
        private Instant endTime;

        @Size(max = 32, message = "Meeting code cannot exceed 32 characters")
        private String meetingCode;

        @JsonAlias({"createMeeting", "autoGenerateMeeting", "autoGenerateMeetingCode"})
        private Boolean generateMeetingCode;

        @Size(max = 64, message = "Passcode cannot exceed 64 characters")
        private String passcode;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class CalendarEventDto {
        private Long id;
        private Long userId;
        private String title;
        private String description;
        private Instant startTime;
        private Instant endTime;
        private String meetingCode;
        private Instant createdAt;

        public static CalendarEventDto from(CalendarEvent event) {
            return CalendarEventDto.builder()
                    .id(event.getId())
                    .userId(event.getUser().getId())
                    .title(event.getTitle())
                    .description(event.getDescription())
                    .startTime(event.getStartTime())
                    .endTime(event.getEndTime())
                    .meetingCode(event.getMeetingCode())
                    .createdAt(event.getCreatedAt())
                    .build();
        }
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class ImportIcsRequest {
        @NotBlank(message = "Calendar (.ics) content is required")
        @Size(max = 1000000, message = "Calendar file is too large")
        private String icsContent;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class ImportIcsResponse {
        private int importedCount;
        private int skippedPastCount;
        private List<CalendarEventDto> events;
    }
}
