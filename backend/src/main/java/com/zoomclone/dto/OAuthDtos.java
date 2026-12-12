package com.zoomclone.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.List;
import java.util.Map;

public final class OAuthDtos {

    private OAuthDtos() {
    }

    public record ProviderStatus(
            String id,
            String displayName,
            boolean configured,
            String callbackUrl,
            List<String> requiredEnvKeys
    ) {
    }

    public record ProvidersResponse(
            Map<String, ProviderStatus> providers
    ) {
    }

    public record AuthorizeResponse(
            String provider,
            String displayName,
            String authorizationUrl
    ) {
    }

    public record ExchangeRequest(
            @NotBlank(message = "OAuth exchange code is required")
            String code
    ) {
    }

    public record CompleteSocialSignupRequest(
            @NotBlank(message = "Pending OAuth token is required")
            String pendingToken,

            @NotBlank(message = "Full name is required")
            @Size(max = 100, message = "Name must be at most 100 characters")
            String name,

            @NotBlank(message = "Email is required")
            @Email(message = "Please enter a valid email address")
            String email
    ) {
    }

    public record OAuthUserProfile(
            String providerId,
            String providerUserId,
            String name,
            String email,
            boolean emailVerified,
            String avatarUrl
    ) {
    }
}
