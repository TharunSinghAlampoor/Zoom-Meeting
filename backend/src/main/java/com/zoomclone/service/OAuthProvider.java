package com.zoomclone.service;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Locale;

/**
 * Supported real-world OAuth 2.0 / OpenID Connect identity providers.
 */
public enum OAuthProvider {
    GOOGLE(
            "google",
            "Google",
            "https://accounts.google.com/o/oauth2/v2/auth",
            "https://oauth2.googleapis.com/token",
            "https://openidconnect.googleapis.com/v1/userinfo",
            "openid email profile",
            true,
            false,
            List.of("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET")
    ),
    FACEBOOK(
            "facebook",
            "Facebook",
            "https://www.facebook.com/v20.0/dialog/oauth",
            "https://graph.facebook.com/v20.0/oauth/access_token",
            "https://graph.facebook.com/v20.0/me?fields=id,name,email,picture.type(large)",
            "email,public_profile",
            false,
            false,
            List.of("FACEBOOK_CLIENT_ID", "FACEBOOK_CLIENT_SECRET")
    ),
    X(
            "x",
            "X",
            "https://x.com/i/oauth2/authorize",
            "https://api.x.com/2/oauth2/token",
            "https://api.x.com/2/users/me?user.fields=profile_image_url,confirmed_email",
            "tweet.read users.read users.email",
            true,
            true,
            List.of("X_CLIENT_ID", "X_CLIENT_SECRET")
    ),
    MICROSOFT(
            "microsoft",
            "Microsoft",
            "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
            "https://login.microsoftonline.com/common/oauth2/v2.0/token",
            "https://graph.microsoft.com/v1.0/me",
            "openid email profile https://graph.microsoft.com/User.Read",
            true,
            false,
            List.of("MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET")
    );

    private final String id;
    private final String displayName;
    private final String authorizeUrl;
    private final String tokenUrl;
    private final String userInfoUrl;
    private final String scopes;
    private final boolean pkceEnabled;
    private final boolean basicAuthOnToken;
    private final List<String> requiredEnvKeys;

    OAuthProvider(
            String id,
            String displayName,
            String authorizeUrl,
            String tokenUrl,
            String userInfoUrl,
            String scopes,
            boolean pkceEnabled,
            boolean basicAuthOnToken,
            List<String> requiredEnvKeys) {
        this.id = id;
        this.displayName = displayName;
        this.authorizeUrl = authorizeUrl;
        this.tokenUrl = tokenUrl;
        this.userInfoUrl = userInfoUrl;
        this.scopes = scopes;
        this.pkceEnabled = pkceEnabled;
        this.basicAuthOnToken = basicAuthOnToken;
        this.requiredEnvKeys = requiredEnvKeys;
    }

    public String getId() {
        return id;
    }

    public String getDisplayName() {
        return displayName;
    }

    public String getAuthorizeUrl() {
        return authorizeUrl;
    }

    public String getTokenUrl() {
        return tokenUrl;
    }

    public String getUserInfoUrl() {
        return userInfoUrl;
    }

    public String getScopes() {
        return scopes;
    }

    public boolean isPkceEnabled() {
        return pkceEnabled;
    }

    public boolean isBasicAuthOnToken() {
        return basicAuthOnToken;
    }

    public List<String> getRequiredEnvKeys() {
        return requiredEnvKeys;
    }

    public static OAuthProvider fromId(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "OAuth provider is required");
        }
        String normalized = raw.trim().toLowerCase(Locale.ROOT);
        if ("twitter".equals(normalized)) {
            return X;
        }
        for (OAuthProvider provider : values()) {
            if (provider.id.equals(normalized)) {
                return provider;
            }
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported OAuth provider: " + raw);
    }
}
