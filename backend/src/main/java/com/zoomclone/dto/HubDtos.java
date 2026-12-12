package com.zoomclone.dto;

import com.zoomclone.entity.HubAsset;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

public final class HubDtos {

    private HubDtos() {
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class CreateHubAssetRequest {
        @NotBlank(message = "Asset title is required")
        @Size(max = 255, message = "Title cannot exceed 255 characters")
        private String title;

        @NotNull(message = "Asset type is required")
        private HubAsset.AssetType type;

        private String contentJson;

        @Size(max = 1024, message = "File URL cannot exceed 1024 characters")
        private String fileUrl;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class UpdateHubAssetRequest {
        @Size(max = 255, message = "Title cannot exceed 255 characters")
        private String title;

        private HubAsset.AssetType type;

        private String contentJson;

        @Size(max = 1024, message = "File URL cannot exceed 1024 characters")
        private String fileUrl;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class HubAssetDto {
        private Long id;
        private Long userId;
        private String title;
        private HubAsset.AssetType type;
        private String contentJson;
        private String fileUrl;
        private Instant createdAt;
        private Instant updatedAt;

        public static HubAssetDto from(HubAsset asset) {
            return HubAssetDto.builder()
                    .id(asset.getId())
                    .userId(asset.getUser().getId())
                    .title(asset.getTitle())
                    .type(asset.getType())
                    .contentJson(asset.getContentJson())
                    .fileUrl(asset.getFileUrl())
                    .createdAt(asset.getCreatedAt())
                    .updatedAt(asset.getUpdatedAt())
                    .build();
        }
    }
}
