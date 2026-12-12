package com.zoomclone.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.zoomclone.entity.Poll;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.List;

public final class PollDtos {

    private PollDtos() {
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CreateRequest {
        @NotBlank(message = "Poll question is required")
        @Size(max = 500, message = "Poll question must be at most 500 characters")
        private String question;

        private Poll.Type type;

        private boolean allowMultiple;

        private boolean launchImmediately;

        @NotEmpty(message = "At least 2 poll options are required")
        @Size(min = 2, max = 10, message = "Provide between 2 and 10 options")
        private List<@NotBlank(message = "Option text cannot be blank") @Size(max = 255) String> options;

        public CreateRequest(String question, boolean allowMultiple, boolean launchImmediately, List<String> options) {
            this.question = question;
            this.allowMultiple = allowMultiple;
            this.type = allowMultiple ? Poll.Type.MULTIPLE_CHOICE : Poll.Type.SINGLE_CHOICE;
            this.launchImmediately = launchImmediately;
            this.options = options;
        }
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class VoteRequest {
        private Long optionId;
        private List<Long> optionIds;

        public VoteRequest(List<Long> optionIds) {
            this.optionIds = optionIds;
        }

        public List<Long> resolveOptionIds() {
            if (optionIds != null && !optionIds.isEmpty()) {
                return optionIds;
            }
            if (optionId != null) {
                return List.of(optionId);
            }
            return List.of();
        }
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class OptionDto {
        private Long id;
        private int optionIndex;
        private int orderIndex;
        private String text;
        private long voteCount;
        private double percentage;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class PollDto {
        private Long id;
        private String meetingCode;
        private String question;
        private Poll.Type type;
        private boolean allowMultiple;
        private Poll.Status status;
        private long totalVoters;
        private long totalVotes;
        private List<OptionDto> options;
        private List<Long> mySelectedOptionIds;
        private Instant createdAt;
        private Instant launchedAt;
        private Instant endedAt;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public static class OptionResultDto {
        private Long id;
        private int orderIndex;
        private String text;
        private long voteCount;
        private double percentage;
        private List<String> voters;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class PollResultsDto {
        private Long pollId;
        private String meetingCode;
        private String question;
        private Poll.Type type;
        private Poll.Status status;
        private long totalVoters;
        private long totalVotes;
        private List<OptionResultDto> options;
        private Instant createdAt;
        private Instant launchedAt;
        private Instant endedAt;
    }
}
