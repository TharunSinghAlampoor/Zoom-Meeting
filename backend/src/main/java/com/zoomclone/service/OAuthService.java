package com.zoomclone.service;

import com.zoomclone.config.OAuthProperties;
import com.zoomclone.dto.AuthResponse;
import com.zoomclone.dto.OAuthDtos.AuthorizeResponse;
import com.zoomclone.dto.OAuthDtos.CompleteSocialSignupRequest;
import com.zoomclone.dto.OAuthDtos.OAuthUserProfile;
import com.zoomclone.dto.OAuthDtos.ProviderStatus;
import com.zoomclone.dto.OAuthDtos.ProvidersResponse;
import com.zoomclone.entity.OAuthAccount;
import com.zoomclone.entity.User;
import com.zoomclone.repository.OAuthAccountRepository;
import com.zoomclone.repository.UserRepository;
import lombok.Getter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Handles real-world OAuth 2.0 authorization URLs, PKCE & CSRF state validation,
 * provider callback verification, user linking/creation, and short-lived exchange codes.
 */
@Service
@Slf4j
public class OAuthService {

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final long STATE_TTL_MINUTES = 10L;
    private static final long EXCHANGE_TTL_SECONDS = 120L;
    private static final int MAX_PENDING_ENTRIES = 2000;

    private final OAuthProperties properties;
    private final OAuthHttpGateway httpGateway;
    private final UserRepository userRepository;
    private final OAuthAccountRepository oauthAccountRepository;
    private final AuthService authService;

    private final Map<String, PendingAuthState> pendingStates = new ConcurrentHashMap<>();
    private final Map<String, ExchangeEntry> exchangeCodes = new ConcurrentHashMap<>();
    private final Map<String, PendingSocialEntry> pendingSignups = new ConcurrentHashMap<>();

    @Autowired
    public OAuthService(
            OAuthProperties properties,
            OAuthHttpGateway httpGateway,
            UserRepository userRepository,
            OAuthAccountRepository oauthAccountRepository,
            AuthService authService) {
        this.properties = properties;
        this.httpGateway = httpGateway;
        this.userRepository = userRepository;
        this.oauthAccountRepository = oauthAccountRepository;
        this.authService = authService;
    }

    public ProvidersResponse getProvidersResponse() {
        Map<String, ProviderStatus> statuses = new LinkedHashMap<>();
        for (OAuthProvider provider : OAuthProvider.values()) {
            statuses.put(provider.getId(), new ProviderStatus(
                    provider.getId(),
                    provider.getDisplayName(),
                    properties.credentialsFor(provider).isConfigured(),
                    buildCallbackUrl(provider),
                    provider.getRequiredEnvKeys()
            ));
        }
        return new ProvidersResponse(statuses);
    }

    public Map<String, Boolean> getProviderConfigurationFlags() {
        Map<String, Boolean> flags = new LinkedHashMap<>();
        for (OAuthProvider provider : OAuthProvider.values()) {
            flags.put(provider.getId(), properties.credentialsFor(provider).isConfigured());
        }
        return flags;
    }

    public AuthorizeResponse createAuthorizationUrl(OAuthProvider provider) {
        OAuthProperties.ProviderCredentials credentials = properties.credentialsFor(provider);
        if (!credentials.isConfigured()) {
            throw new ProviderNotConfiguredException(provider, buildCallbackUrl(provider));
        }

        sweepExpired();

        String state = generateRandomUrlToken(32);
        String codeVerifier = provider.isPkceEnabled() ? generateRandomUrlToken(48) : null;
        String redirectUri = buildCallbackUrl(provider);

        pendingStates.put(state, new PendingAuthState(
                provider,
                codeVerifier,
                redirectUri,
                Instant.now().plus(STATE_TTL_MINUTES, ChronoUnit.MINUTES)));

        UriComponentsBuilder builder = UriComponentsBuilder.fromHttpUrl(provider.getAuthorizeUrl())
                .queryParam("response_type", "code")
                .queryParam("client_id", credentials.getClientId().trim())
                .queryParam("redirect_uri", redirectUri)
                .queryParam("scope", provider.getScopes())
                .queryParam("state", state);

        if (provider == OAuthProvider.GOOGLE) {
            builder.queryParam("access_type", "offline");
            builder.queryParam("prompt", "select_account");
        } else if (provider == OAuthProvider.MICROSOFT) {
            builder.queryParam("response_mode", "query");
            builder.queryParam("prompt", "select_account");
        }

        if (provider.isPkceEnabled() && codeVerifier != null) {
            builder.queryParam("code_challenge", sha256Base64Url(codeVerifier));
            builder.queryParam("code_challenge_method", "S256");
        }

        String authorizationUrl = builder.encode(StandardCharsets.UTF_8).toUriString();
        return new AuthorizeResponse(provider.getId(), provider.getDisplayName(), authorizationUrl);
    }

    @Transactional
    public String handleProviderCallback(
            OAuthProvider provider,
            String code,
            String state,
            String error,
            String errorDescription) {

        String frontendCallbackBase = normalizeBaseUrl(properties.getFrontendUrl(), "http://localhost:3000")
                + "/oauth/callback";

        PendingAuthState expectedState = state != null ? pendingStates.remove(state) : null;
        if (expectedState == null || expectedState.expiresAt().isBefore(Instant.now()) || expectedState.provider() != provider) {
            return buildErrorRedirect(frontendCallbackBase, provider, "OAuth session expired or invalid. Please try again.");
        }

        if (error != null && !error.isBlank()) {
            String message = (errorDescription != null && !errorDescription.isBlank())
                    ? errorDescription
                    : provider.getDisplayName() + " sign-in was canceled (" + error + ")";
            return buildErrorRedirect(frontendCallbackBase, provider, message);
        }

        if (code == null || code.isBlank()) {
            return buildErrorRedirect(frontendCallbackBase, provider, "Authorization code missing from " + provider.getDisplayName());
        }

        OAuthProperties.ProviderCredentials credentials = properties.credentialsFor(provider);
        if (!credentials.isConfigured()) {
            return buildErrorRedirect(frontendCallbackBase, provider, provider.getDisplayName() + " OAuth is not configured on the server.");
        }

        try {
            String accessToken = httpGateway.exchangeAuthorizationCode(
                    provider,
                    credentials.getClientId().trim(),
                    credentials.getClientSecret().trim(),
                    code.trim(),
                    expectedState.redirectUri(),
                    expectedState.codeVerifier());

            OAuthUserProfile profile = httpGateway.fetchUserProfile(provider, accessToken);
            Optional<User> resolvedUser = resolveOrProvisionUser(provider, profile);

            if (resolvedUser.isEmpty()) {
                String pendingToken = generateRandomUrlToken(32);
                pendingSignups.put(pendingToken, new PendingSocialEntry(
                        provider,
                        profile.providerUserId(),
                        profile.name(),
                        profile.avatarUrl(),
                        Instant.now().plus(STATE_TTL_MINUTES, ChronoUnit.MINUTES)));

                return UriComponentsBuilder.fromHttpUrl(frontendCallbackBase)
                        .queryParam("pendingToken", pendingToken)
                        .queryParam("provider", provider.getId())
                        .queryParam("name", profile.name() != null ? profile.name() : "")
                        .encode(StandardCharsets.UTF_8)
                        .toUriString();
            }

            AuthResponse authResponse = authService.issueTokensForOAuthUser(resolvedUser.get());
            String exchangeCode = generateRandomUrlToken(32);
            exchangeCodes.put(exchangeCode, new ExchangeEntry(
                    authResponse,
                    provider.getDisplayName(),
                    Instant.now().plusSeconds(EXCHANGE_TTL_SECONDS)));

            return UriComponentsBuilder.fromHttpUrl(frontendCallbackBase)
                    .queryParam("code", exchangeCode)
                    .queryParam("provider", provider.getId())
                    .encode(StandardCharsets.UTF_8)
                    .toUriString();
        } catch (ResponseStatusException ex) {
            return buildErrorRedirect(frontendCallbackBase, provider, ex.getReason() != null ? ex.getReason() : "Social authentication failed");
        } catch (Exception ex) {
            log.error("Unexpected OAuth callback error for {}: {}", provider.getId(), ex.getMessage());
            return buildErrorRedirect(frontendCallbackBase, provider, "Unable to complete " + provider.getDisplayName() + " sign-in.");
        }
    }

    public AuthResponse exchangeCode(String rawCode) {
        if (rawCode == null || rawCode.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "OAuth exchange code is required");
        }
        ExchangeEntry entry = exchangeCodes.remove(rawCode.trim());
        if (entry == null || entry.expiresAt().isBefore(Instant.now())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "OAuth login code expired or already used");
        }
        return entry.authResponse();
    }

    @Transactional
    public AuthResponse completePendingSignup(CompleteSocialSignupRequest request) {
        PendingSocialEntry pending = pendingSignups.remove(request.pendingToken().trim());
        if (pending == null || pending.expiresAt().isBefore(Instant.now())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Social sign-up session expired. Please try again.");
        }

        String normalizedEmail = request.email().trim().toLowerCase(Locale.ROOT);
        if (userRepository.existsByEmail(normalizedEmail)) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "An account with this email already exists. Sign in with your existing method first.");
        }

        Optional<OAuthAccount> existingLink = oauthAccountRepository.findByProviderAndProviderUserId(
                pending.provider().name(), pending.providerUserId());
        if (existingLink.isPresent()) {
            return authService.issueTokensForOAuthUser(existingLink.get().getUser());
        }

        User newUser = User.builder()
                .name(truncateName(request.name()))
                .email(normalizedEmail)
                .passwordHash(null)
                .authProvider(pending.provider().name())
                .avatarUrl(pending.avatarUrl())
                .emailVerified(false)
                .build();
        User savedUser = userRepository.save(newUser);

        oauthAccountRepository.save(OAuthAccount.builder()
                .user(savedUser)
                .provider(pending.provider().name())
                .providerUserId(pending.providerUserId())
                .providerEmail(normalizedEmail)
                .build());

        return authService.issueTokensForOAuthUser(savedUser);
    }

    public String buildCallbackUrl(OAuthProvider provider) {
        return normalizeBaseUrl(properties.getRedirectBaseUrl(), "http://localhost:8080")
                + "/api/auth/oauth/callback/"
                + provider.getId();
    }

    public String buildFrontendCallbackRedirectError(OAuthProvider provider, String message) {
        String frontendCallbackBase = normalizeBaseUrl(properties.getFrontendUrl(), "http://localhost:3000")
                + "/oauth/callback";
        return buildErrorRedirect(frontendCallbackBase, provider, message);
    }

    private Optional<User> resolveOrProvisionUser(OAuthProvider provider, OAuthUserProfile profile) {
        Optional<OAuthAccount> existingAccount = oauthAccountRepository.findByProviderAndProviderUserId(
                provider.name(), profile.providerUserId());
        if (existingAccount.isPresent()) {
            User linkedUser = existingAccount.get().getUser();
            if (linkedUser.isBanned()) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Your account has been banned");
            }
            boolean changed = false;
            if ((linkedUser.getAvatarUrl() == null || linkedUser.getAvatarUrl().isBlank())
                    && profile.avatarUrl() != null) {
                linkedUser.setAvatarUrl(profile.avatarUrl());
                changed = true;
            }
            if (profile.emailVerified() && !linkedUser.isEmailVerified()) {
                linkedUser.setEmailVerified(true);
                changed = true;
            }
            if (changed) {
                linkedUser = userRepository.save(linkedUser);
            }
            return Optional.of(linkedUser);
        }

        String normalizedEmail = profile.email();
        if (normalizedEmail == null || normalizedEmail.isBlank()) {
            return Optional.empty();
        }

        Optional<User> existingByEmail = userRepository.findByEmail(normalizedEmail);
        if (existingByEmail.isPresent()) {
            if (!profile.emailVerified()) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "Please sign in using your verified email credentials first.");
            }
            User user = existingByEmail.get();
            if (user.isBanned()) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Your account has been banned");
            }
            if (!user.isEmailVerified()) {
                user.setEmailVerified(true);
            }
            if ((user.getAvatarUrl() == null || user.getAvatarUrl().isBlank()) && profile.avatarUrl() != null) {
                user.setAvatarUrl(profile.avatarUrl());
            }
            user = userRepository.save(user);

            oauthAccountRepository.save(OAuthAccount.builder()
                    .user(user)
                    .provider(provider.name())
                    .providerUserId(profile.providerUserId())
                    .providerEmail(normalizedEmail)
                    .build());

            return Optional.of(user);
        }

        User createdUser = User.builder()
                .name(truncateName(profile.name()))
                .email(normalizedEmail)
                .passwordHash(null)
                .authProvider(provider.name())
                .avatarUrl(profile.avatarUrl())
                .emailVerified(profile.emailVerified())
                .build();
        User savedUser = userRepository.save(createdUser);

        oauthAccountRepository.save(OAuthAccount.builder()
                .user(savedUser)
                .provider(provider.name())
                .providerUserId(profile.providerUserId())
                .providerEmail(normalizedEmail)
                .build());

        return Optional.of(savedUser);
    }

    private void sweepExpired() {
        Instant now = Instant.now();
        if (pendingStates.size() > MAX_PENDING_ENTRIES) {
            pendingStates.entrySet().removeIf(e -> e.getValue().expiresAt().isBefore(now));
        }
        if (exchangeCodes.size() > MAX_PENDING_ENTRIES) {
            exchangeCodes.entrySet().removeIf(e -> e.getValue().expiresAt().isBefore(now));
        }
        if (pendingSignups.size() > MAX_PENDING_ENTRIES) {
            pendingSignups.entrySet().removeIf(e -> e.getValue().expiresAt().isBefore(now));
        }
    }

    private static String buildErrorRedirect(String base, OAuthProvider provider, String message) {
        return UriComponentsBuilder.fromHttpUrl(base)
                .queryParam("provider", provider.getId())
                .queryParam("error", message)
                .encode(StandardCharsets.UTF_8)
                .toUriString();
    }

    private static String normalizeBaseUrl(String raw, String fallback) {
        String candidate = (raw == null || raw.isBlank()) ? fallback : raw.trim();
        if (candidate.contains(",")) {
            candidate = candidate.split(",")[0].trim();
        }
        return candidate.endsWith("/") ? candidate.substring(0, candidate.length() - 1) : candidate;
    }

    private static String truncateName(String raw) {
        if (raw == null || raw.isBlank()) {
            return "Sabha User";
        }
        String trimmed = raw.trim();
        return trimmed.length() > 100 ? trimmed.substring(0, 100) : trimmed;
    }

    private static String generateRandomUrlToken(int byteLength) {
        byte[] bytes = new byte[byteLength];
        SECURE_RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String sha256Base64Url(String verifier) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(verifier.getBytes(StandardCharsets.US_ASCII));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    private record PendingAuthState(OAuthProvider provider, String codeVerifier, String redirectUri, Instant expiresAt) {
    }

    private record ExchangeEntry(AuthResponse authResponse, String providerName, Instant expiresAt) {
    }

    private record PendingSocialEntry(
            OAuthProvider provider,
            String providerUserId,
            String name,
            String avatarUrl,
            Instant expiresAt) {
    }

    @Getter
    public static class ProviderNotConfiguredException extends RuntimeException {
        private final OAuthProvider provider;
        private final String callbackUrl;

        public ProviderNotConfiguredException(OAuthProvider provider, String callbackUrl) {
            super(provider.getDisplayName() + " OAuth credentials (" + String.join(", ", provider.getRequiredEnvKeys())
                    + ") are not configured in .env yet.");
            this.provider = provider;
            this.callbackUrl = callbackUrl;
        }

        public List<String> getRequiredEnvKeys() {
            return provider.getRequiredEnvKeys();
        }
    }
}
