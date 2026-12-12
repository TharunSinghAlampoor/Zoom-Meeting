package com.zoomclone.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.zoomclone.entity.BreakoutRoom;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.List;

public final class BreakoutDtos {

    private BreakoutDtos() {
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CreateRequest {
        @Min(value = 1, message = "At least 1 breakout room is required")
        @Max(value = 50, message = "At most 50 breakout rooms are allowed")
        private int count;

        private String assignmentMode; // "manual" | "auto"
        private List<String> names;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AssignmentItem {
        @NotNull(message = "participantId is required")
        private Long participantId;

        @JsonAlias("breakoutRoomId")
        private Long roomId; // null moves peer back to main session
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AssignRequest {
        private Long participantId;

        @JsonAlias("roomId")
        private Long breakoutRoomId; // null unassigns to main room

        @Valid
        private List<AssignmentItem> assignments;

        @JsonAlias("auto")
        private Boolean autoAssign;

        public AssignRequest(Long participantId, Long breakoutRoomId) {
            this.participantId = participantId;
            this.breakoutRoomId = breakoutRoomId;
        }
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class BroadcastRequest {
        @NotBlank(message = "Broadcast message cannot be empty")
        @Size(max = 500, message = "Broadcast message must be at most 500 characters")
        private String message;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AssignedPeerDto {
        private Long participantId;
        private String displayName;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class MyAssignmentDto {
        private Long roomId;
        private int roomIndex;
        private String roomName;
        private String breakoutRoom;
        private String livekitRoomName;
        private String token;
        private String breakoutToken;
        private String signalingToken;
        private String livekitUrl;
        private Instant closesAt;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ParticipantTokenDto {
        private Long participantId;
        private String displayName;
        private Long roomId;
        private String roomName;
        private String breakoutRoom;
        private String token;
        private String signalingToken;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class RoomDto {
        private Long id;
        private int roomIndex;
        private String name;
        private String livekitRoomName;
        private BreakoutRoom.Status status;
        private Instant closedAt;
        private int participantCount;
        private List<AssignedPeerDto> participants;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class StateResponse {
        private String meetingCode;
        private boolean open;
        private Instant closesAt;
        private List<RoomDto> rooms;
        private MyAssignmentDto myAssignment;

        @JsonInclude(JsonInclude.Include.NON_NULL)
        private List<ParticipantTokenDto> participantTokens;
    }
}
