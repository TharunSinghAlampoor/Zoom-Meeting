package com.zoomclone.service;

import com.zoomclone.config.OAuthProperties;
import com.zoomclone.dto.AuthResponse;
import com.zoomclone.dto.OAuthDtos.AuthorizeResponse;
import com.zoomclone.dto.OAuthDtos.CompleteSocialSignupRequest;
import com.zoomclone.dto.OAuthDtos.OAuthUserProfile;
import com.zoomclone.entity.OAuthAccount;
import com.zoomclone.entity.RefreshToken;
import com.zoomclone.entity.User;
import com.zoomclone.repository.OAuthAccountRepository;
import com.zoomclone.repository.RefreshTokenRepository;
import com.zoomclone.repository.UserRepository;
import com.zoomclone.security.JwtUtil;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.URI;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class OAuthServiceTest {

    @Mock
    private OAuthHttpGateway httpGateway;

    @Mock
    private UserRepository userRepository;

    @Mock
    private OAuthAccountRepository oauthAccountRepository;

    @Mock
    private RefreshTokenRepository refreshTokenRepository;

    private OAuthProperties properties;
    private OAuthService oAuthService;

    @BeforeEach
    void setUp() {
        properties = new OAuthProperties();
        properties.setRedirectBaseUrl("http://localhost:8080");
        properties.setFrontendUrl("http://localhost:3000");

        JwtUtil jwtUtil = new JwtUtil(
                "test-secret-key-that-is-more-than-32-bytes-long",
                JwtUtil.DEFAULT_ACCESS_EXPIRATION_MS,
                JwtUtil.DEFAULT_REFRESH_EXPIRATION_MS);
        AuthService authService = new AuthService(
                userRepository,
                refreshTokenRepository,
                new BCryptPasswordEncoder(),
                jwtUtil);

        oAuthService = new OAuthService(
                properties,
                httpGateway,
                userRepository,
                oauthAccountRepository,
                authService);
    }

    @Test
    void unconfiguredProvider_throwsClearConfigurationGuidance() {
        assertThatThrownBy(() -> oAuthService.createAuthorizationUrl(OAuthProvider.GOOGLE))
                .isInstanceOf(OAuthService.ProviderNotConfiguredException.class)
                .hasMessageContaining("GOOGLE_CLIENT_ID")
                .satisfies(ex -> {
                    OAuthService.ProviderNotConfiguredException pex = (OAuthService.ProviderNotConfiguredException) ex;
                    assertThat(pex.getCallbackUrl()).isEqualTo("http://localhost:8080/api/auth/oauth/callback/google");
                });
    }

    @Test
    void googlePkceCallback_createsNewUserIssuesSingleUseExchangeCodeAndRejectsReplay() {
        properties.getGoogle().setClientId("google-client-id");
        properties.getGoogle().setClientSecret("google-client-secret");
        AtomicLong ids = new AtomicLong(100);
        when(userRepository.save(any(User.class))).thenAnswer(inv -> {
            User u = inv.getArgument(0);
            if (u.getId() == null) u.setId(ids.incrementAndGet());
            if (u.getCreatedAt() == null) u.setCreatedAt(Instant.now());
            if (u.getUpdatedAt() == null) u.setUpdatedAt(Instant.now());
            return u;
        });
        when(oauthAccountRepository.findByProviderAndProviderUserId("GOOGLE", "google-sub-123"))
                .thenReturn(Optional.empty());
        when(userRepository.findByEmail("ada@example.com")).thenReturn(Optional.empty());
        when(oauthAccountRepository.save(any(OAuthAccount.class))).thenAnswer(inv -> inv.getArgument(0));
        when(refreshTokenRepository.save(any(RefreshToken.class))).thenAnswer(inv -> inv.getArgument(0));

        AuthorizeResponse auth = oAuthService.createAuthorizationUrl(OAuthProvider.GOOGLE);
        Map<String, String> query = UriComponentsBuilder.fromUriString(auth.authorizationUrl()).build().getQueryParams().toSingleValueMap();
        assertThat(query.get("client_id")).isEqualTo("google-client-id");
        assertThat(query.get("code_challenge_method")).isEqualTo("S256");
        assertThat(query.get("code_challenge")).isNotBlank();
        String state = query.get("state");

        when(httpGateway.exchangeAuthorizationCode(
                eq(OAuthProvider.GOOGLE),
                eq("google-client-id"),
                eq("google-client-secret"),
                eq("auth-code-1"),
                eq("http://localhost:8080/api/auth/oauth/callback/google"),
                any()))
                .thenReturn("google-access-token");
        when(httpGateway.fetchUserProfile(OAuthProvider.GOOGLE, "google-access-token"))
                .thenReturn(new OAuthUserProfile("google", "google-sub-123", "Ada Lovelace", "ada@example.com", true, "https://lh3.googleusercontent.com/ada"));

        String redirectUrl = oAuthService.handleProviderCallback(OAuthProvider.GOOGLE, "auth-code-1", state, null, null);
        Map<String, String> cbParams = UriComponentsBuilder.fromUriString(redirectUrl).build().getQueryParams().toSingleValueMap();
        assertThat(URI.create(redirectUrl).getPath()).isEqualTo("/oauth/callback");
        String exchangeCode = cbParams.get("code");
        assertThat(exchangeCode).isNotBlank();

        AuthResponse session = oAuthService.exchangeCode(exchangeCode);
        assertThat(session.getAccessToken()).isNotBlank();
        assertThat(session.getRefreshToken()).isNotBlank();
        assertThat(session.getUser().getEmail()).isEqualTo("ada@example.com");
        assertThat(session.getUser().getAuthProvider()).isEqualTo("GOOGLE");
        assertThat(session.getUser().isEmailVerified()).isTrue();

        assertThatThrownBy(() -> oAuthService.exchangeCode(exchangeCode))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
    }

    @Test
    void xWithoutConfirmedEmail_promptsEmailCompletionThenProvisionsUser() {
        properties.getX().setClientId("x-client-id");
        properties.getX().setClientSecret("x-client-secret");
        when(oauthAccountRepository.findByProviderAndProviderUserId("X", "x-999")).thenReturn(Optional.empty());

        AuthorizeResponse auth = oAuthService.createAuthorizationUrl(OAuthProvider.X);
        String state = UriComponentsBuilder.fromUriString(auth.authorizationUrl()).build().getQueryParams().getFirst("state");

        when(httpGateway.exchangeAuthorizationCode(
                eq(OAuthProvider.X),
                eq("x-client-id"),
                eq("x-client-secret"),
                eq("x-code"),
                eq("http://localhost:8080/api/auth/oauth/callback/x"),
                any()))
                .thenReturn("x-token");
        when(httpGateway.fetchUserProfile(OAuthProvider.X, "x-token"))
                .thenReturn(new OAuthUserProfile("x", "x-999", "Tharun Singh", null, false, "https://pbs.twimg.com/avatar.jpg"));

        String redirectUrl = oAuthService.handleProviderCallback(OAuthProvider.X, "x-code", state, null, null);
        String pendingToken = UriComponentsBuilder.fromUriString(redirectUrl).build().getQueryParams().getFirst("pendingToken");
        assertThat(pendingToken).isNotBlank();

        when(userRepository.existsByEmail("tharun@example.com")).thenReturn(false);
        when(userRepository.save(any(User.class))).thenAnswer(inv -> {
            User u = inv.getArgument(0);
            u.setId(55L);
            u.setCreatedAt(Instant.now());
            u.setUpdatedAt(Instant.now());
            return u;
        });
        when(oauthAccountRepository.save(any(OAuthAccount.class))).thenAnswer(inv -> inv.getArgument(0));
        when(refreshTokenRepository.save(any(RefreshToken.class))).thenAnswer(inv -> inv.getArgument(0));

        AuthResponse session = oAuthService.completePendingSignup(
                new CompleteSocialSignupRequest(pendingToken, "Tharun Singh", "Tharun@Example.com"));
        assertThat(session.getAccessToken()).isNotBlank();
        assertThat(session.getUser().getEmail()).isEqualTo("tharun@example.com");
        assertThat(session.getUser().getAuthProvider()).isEqualTo("X");
    }

    @Test
    void facebookAndMicrosoft_providersBuildCorrectUrlsAndStatuses() {
        properties.getFacebook().setClientId("fb-id");
        properties.getFacebook().setClientSecret("fb-secret");
        properties.getMicrosoft().setClientId("ms-id");
        properties.getMicrosoft().setClientSecret("ms-secret");

        AuthorizeResponse fbAuth = oAuthService.createAuthorizationUrl(OAuthProvider.FACEBOOK);
        assertThat(fbAuth.authorizationUrl()).contains("facebook.com/v20.0/dialog/oauth");
        assertThat(fbAuth.authorizationUrl()).doesNotContain("code_challenge");

        AuthorizeResponse msAuth = oAuthService.createAuthorizationUrl(OAuthProvider.MICROSOFT);
        assertThat(msAuth.authorizationUrl()).contains("login.microsoftonline.com/common/oauth2/v2.0/authorize");
        assertThat(msAuth.authorizationUrl()).contains("code_challenge_method=S256");

        Map<String, Boolean> flags = oAuthService.getProviderConfigurationFlags();
        assertThat(flags).containsEntry("facebook", true);
        assertThat(flags).containsEntry("microsoft", true);
        assertThat(flags).containsEntry("google", false);
        assertThat(flags).containsEntry("x", false);
    }
}
