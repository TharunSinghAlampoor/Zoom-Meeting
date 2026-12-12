package com.zoomclone.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.zoomclone.entity.User;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

/**
 * Public user details returned by registration, login, and profile endpoints without password hashes.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UserResponse {

    private Long id;
    private String name;
    private String email;
    private String avatarUrl;
    private String authProvider;

    @JsonProperty("isAdmin")
    private boolean isAdmin;

    @JsonProperty("isBanned")
    private boolean isBanned;

    private boolean emailVerified;

    private UserPreferencesDto preferences;

    private Instant createdAt;
    private Instant updatedAt;

    public static UserResponse from(User user) {
        return from(user, new UserPreferencesDto());
    }

    public static UserResponse from(User user, UserPreferencesDto preferences) {
        return UserResponse.builder()
                .id(user.getId())
                .name(user.getName())
                .email(user.getEmail())
                .avatarUrl(user.getAvatarUrl())
                .authProvider(user.getAuthProvider() != null ? user.getAuthProvider() : "LOCAL")
                .isAdmin(user.isAdmin())
                .isBanned(user.isBanned())
                .emailVerified(user.isEmailVerified())
                .preferences(preferences != null ? preferences : new UserPreferencesDto())
                .createdAt(user.getCreatedAt())
                .updatedAt(user.getUpdatedAt())
                .build();
    }
}
