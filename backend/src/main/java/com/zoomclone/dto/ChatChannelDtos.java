package com.zoomclone.dto;

import com.zoomclone.entity.ChatChannel;
import com.zoomclone.entity.ChatChannelMessage;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.List;

public final class ChatChannelDtos {

    private ChatChannelDtos() {
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class CreateChatChannelRequest {
        @NotBlank(message = "Channel name is required")
        @Size(max = 120, message = "Channel name cannot exceed 120 characters")
        private String name;

        @NotNull(message = "Channel type is required")
        private ChatChannel.ChannelType type;

        private List<Long> memberIds;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class ChatChannelDto {
        private Long id;
        private String name;
        private ChatChannel.ChannelType type;
        private Long createdByUserId;
        private String createdByName;
        private long memberCount;
        private Instant createdAt;

        public static ChatChannelDto from(ChatChannel channel, long memberCount) {
            return ChatChannelDto.builder()
                    .id(channel.getId())
                    .name(channel.getName())
                    .type(channel.getType())
                    .createdByUserId(channel.getCreatedBy() != null ? channel.getCreatedBy().getId() : null)
                    .createdByName(channel.getCreatedBy() != null ? channel.getCreatedBy().getName() : null)
                    .memberCount(memberCount)
                    .createdAt(channel.getCreatedAt())
                    .build();
        }
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class SendChannelMessageRequest {
        @NotBlank(message = "Message content is required")
        @Size(max = 4000, message = "Message content cannot exceed 4000 characters")
        private String content;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class ChannelMessageDto {
        private Long id;
        private Long channelId;
        private Long senderId;
        private String senderName;
        private String senderAvatarUrl;
        private String content;
        private Instant sentAt;

        public static ChannelMessageDto from(ChatChannelMessage message) {
            return ChannelMessageDto.builder()
                    .id(message.getId())
                    .channelId(message.getChannel().getId())
                    .senderId(message.getSender() != null ? message.getSender().getId() : null)
                    .senderName(message.getSenderName())
                    .senderAvatarUrl(message.getSender() != null ? message.getSender().getAvatarUrl() : null)
                    .content(message.getContent())
                    .sentAt(message.getSentAt())
                    .build();
        }
    }
}
