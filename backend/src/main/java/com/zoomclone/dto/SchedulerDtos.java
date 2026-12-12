package com.zoomclone.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.zoomclone.entity.SchedulerBooking;
import com.zoomclone.entity.SchedulerBookingPage;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

public final class SchedulerDtos {

    private SchedulerDtos() {
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class CreateBookingPageRequest {
        @NotBlank(message = "Booking page title is required")
        @Size(max = 255, message = "Title cannot exceed 255 characters")
        private String title;

        @Size(max = 120, message = "Slug cannot exceed 120 characters")
        @Pattern(regexp = "^[a-zA-Z0-9-]*$", message = "Slug may only contain letters, numbers, and hyphens")
        private String slug;

        @Min(value = 5, message = "Duration must be at least 5 minutes")
        @Max(value = 480, message = "Duration cannot exceed 480 minutes")
        private Integer durationMinutes;

        @JsonAlias("isActive")
        private Boolean active;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class BookingPageDto {
        private Long id;
        private Long userId;
        private String hostName;
        private String title;
        private String slug;
        private Integer durationMinutes;

        @JsonProperty("isActive")
        private boolean isActive;

        private Instant createdAt;

        public static BookingPageDto from(SchedulerBookingPage page) {
            return BookingPageDto.builder()
                    .id(page.getId())
                    .userId(page.getUser().getId())
                    .hostName(page.getUser().getName())
                    .title(page.getTitle())
                    .slug(page.getSlug())
                    .durationMinutes(page.getDurationMinutes())
                    .isActive(page.isActive())
                    .createdAt(page.getCreatedAt())
                    .build();
        }
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class CreateBookingRequest {
        private Long bookingPageId;

        @Size(max = 120, message = "Slug cannot exceed 120 characters")
        private String slug;

        @NotBlank(message = "Client name is required")
        @Size(max = 100, message = "Client name cannot exceed 100 characters")
        private String clientName;

        @NotBlank(message = "Client email is required")
        @Email(message = "Client email must be a valid email address")
        @Size(max = 255, message = "Client email cannot exceed 255 characters")
        private String clientEmail;

        @NotNull(message = "Start time is required")
        private Instant startTime;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class BookingDto {
        private Long id;
        private Long bookingPageId;
        private String bookingPageSlug;
        private String bookingPageTitle;
        private String clientName;
        private String clientEmail;
        private Instant startTime;
        private SchedulerBooking.Status status;
        private Instant createdAt;

        public static BookingDto from(SchedulerBooking booking) {
            SchedulerBookingPage page = booking.getBookingPage();
            return BookingDto.builder()
                    .id(booking.getId())
                    .bookingPageId(page.getId())
                    .bookingPageSlug(page.getSlug())
                    .bookingPageTitle(page.getTitle())
                    .clientName(booking.getClientName())
                    .clientEmail(booking.getClientEmail())
                    .startTime(booking.getStartTime())
                    .status(booking.getStatus())
                    .createdAt(booking.getCreatedAt())
                    .build();
        }
    }
}
