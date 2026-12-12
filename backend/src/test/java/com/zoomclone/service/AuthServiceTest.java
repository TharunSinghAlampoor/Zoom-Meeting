package com.zoomclone.service;

import com.zoomclone.dto.AuthOtpDtos;
import com.zoomclone.dto.AuthResponse;
import com.zoomclone.dto.LoginRequest;
import com.zoomclone.dto.RegisterRequest;
import com.zoomclone.dto.UpdateProfileRequest;
import com.zoomclone.dto.UserResponse;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.entity.RefreshToken;
import com.zoomclone.entity.User;
import com.zoomclone.repository.RefreshTokenRepository;
import com.zoomclone.repository.UserRepository;
import com.zoomclone.security.JwtUtil;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AuthServiceTest {

    private static final String TEST_SECRET = "test-secret-key-that-is-more-than-32-bytes-long";

    @Mock
    private UserRepository userRepository;

    @Mock
    private RefreshTokenRepository refreshTokenRepository;

    private PasswordEncoder passwordEncoder;
    private JwtUtil jwtUtil;
    private AuthService authService;

    @BeforeEach
    void setUp() {
        passwordEncoder = spy(new BCryptPasswordEncoder());
        jwtUtil = new JwtUtil(
                TEST_SECRET,
                JwtUtil.DEFAULT_ACCESS_EXPIRATION_MS,
                JwtUtil.DEFAULT_REFRESH_EXPIRATION_MS);
        authService = new AuthService(userRepository, refreshTokenRepository, passwordEncoder, jwtUtil);
    }

    @Test
    void register_duplicateEmail_throwsConflict() {
        RegisterRequest request = new RegisterRequest("Alice", "Alice@Example.com", "password123");
        when(userRepository.existsByEmail("alice@example.com")).thenReturn(true);

        assertThatThrownBy(() -> authService.register(request))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> {
                    ResponseStatusException rse = (ResponseStatusException) ex;
                    assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
                });

        verify(userRepository, never()).save(any());
        verify(refreshTokenRepository, never()).save(any());
    }

    @Test
    void register_hashesPasswordAndReturnsUserWithoutTokens() {
        RegisterRequest request = new RegisterRequest("Alice", "Alice@Example.com", "supersecret123");
        when(userRepository.existsByEmail("alice@example.com")).thenReturn(false);
        when(userRepository.save(any(User.class))).thenAnswer(invocation -> {
            User u = invocation.getArgument(0);
            u.setId(1L);
            u.setCreatedAt(Instant.now());
            u.setUpdatedAt(Instant.now());
            return u;
        });

        UserResponse response = authService.register(request);

        ArgumentCaptor<User> userCaptor = ArgumentCaptor.forClass(User.class);
        verify(userRepository).save(userCaptor.capture());
        verify(refreshTokenRepository, never()).save(any());
        User saved = userCaptor.getValue();

        verify(passwordEncoder).encode("supersecret123");
        assertThat(saved.getPasswordHash()).isNotEqualTo("supersecret123");
        assertThat(passwordEncoder.matches("supersecret123", saved.getPasswordHash())).isTrue();
        assertThat(saved.getEmail()).isEqualTo("alice@example.com");

        assertThat(response.getId()).isEqualTo(1L);
        assertThat(response.getName()).isEqualTo("Alice");
        assertThat(response.getEmail()).isEqualTo("alice@example.com");
        assertThat(response.getCreatedAt()).isNotNull();
        assertThat(response.getUpdatedAt()).isNotNull();
    }

    @Test
    void login_wrongPassword_throwsUnauthorizedWithGenericMessage() {
        String encoded = passwordEncoder.encode("correctPassword123");
        User user = User.builder()
                .id(7L)
                .name("Bob")
                .email("bob@example.com")
                .passwordHash(encoded)
                .build();
        when(userRepository.findByEmail("bob@example.com")).thenReturn(Optional.of(user));
        when(userRepository.findByEmail("unknown@example.com")).thenReturn(Optional.empty());

        ResponseStatusException wrongPassEx = org.junit.jupiter.api.Assertions.assertThrows(
                ResponseStatusException.class,
                () -> authService.login(new LoginRequest("bob@example.com", "wrongPassword"))
        );
        ResponseStatusException unknownEmailEx = org.junit.jupiter.api.Assertions.assertThrows(
                ResponseStatusException.class,
                () -> authService.login(new LoginRequest("unknown@example.com", "wrongPassword"))
        );

        assertThat(wrongPassEx.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(unknownEmailEx.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(wrongPassEx.getReason()).isEqualTo(unknownEmailEx.getReason());
        verify(refreshTokenRepository, never()).save(any());
    }

    @Test
    void login_correctCredentials_returns24HourAccessAndRefreshTokens() {
        String encoded = passwordEncoder.encode("correctPassword123");
        User user = User.builder()
                .id(42L)
                .name("Bob")
                .email("bob@example.com")
                .passwordHash(encoded)
                .createdAt(Instant.now())
                .updatedAt(Instant.now())
                .build();
        when(userRepository.findByEmail("bob@example.com")).thenReturn(Optional.of(user));
        when(refreshTokenRepository.save(any(RefreshToken.class))).thenAnswer(inv -> inv.getArgument(0));

        AuthResponse response = authService.login(new LoginRequest("Bob@Example.com", "correctPassword123"));

        assertThat(response.getAccessToken()).isNotBlank();
        assertThat(response.getRefreshToken()).isNotBlank();
        assertThat(response.getTokenType()).isEqualTo("Bearer");
        assertThat(response.getExpiresIn()).isEqualTo(86400L);
        assertThat(response.getRefreshExpiresIn()).isEqualTo(604800L);
        assertThat(response.getUser().getId()).isEqualTo(42L);
        assertThat(response.getUser().getName()).isEqualTo("Bob");
        assertThat(jwtUtil.extractUserId(response.getAccessToken())).isEqualTo(42L);
        assertThat(jwtUtil.extractRefreshUserId(response.getRefreshToken())).isEqualTo(42L);

        Claims accessClaims = jwtUtil.parseAccessClaims(response.getAccessToken());
        long accessLifetimeSeconds = (accessClaims.getExpiration().getTime() - accessClaims.getIssuedAt().getTime()) / 1000L;
        assertThat(accessLifetimeSeconds).isEqualTo(86400L);

        ArgumentCaptor<RefreshToken> tokenCaptor = ArgumentCaptor.forClass(RefreshToken.class);
        verify(refreshTokenRepository).save(tokenCaptor.capture());
        RefreshToken savedToken = tokenCaptor.getValue();
        assertThat(savedToken.getTokenHash()).hasSize(64);
        assertThat(savedToken.isRevoked()).isFalse();
        assertThat(savedToken.getUser().getId()).isEqualTo(42L);
    }

    @Test
    void jwtUtil_rejectsShortSecret() {
        assertThatThrownBy(() -> new JwtUtil("too-short-secret", 3600000L))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("32 bytes");
    }

    @Test
    void jwtUtil_separatesAccessRefreshAndJoinTokens() {
        User user = User.builder().id(10L).name("Alice").email("alice@example.com").build();
        String accessToken = jwtUtil.generateToken(user);
        String refreshToken = jwtUtil.generateRefreshToken(user);
        String joinToken = jwtUtil.generateJoinToken(99L, "123-456-7890", MeetingParticipant.Role.PARTICIPANT);

        assertThat(jwtUtil.parseAccessClaims(accessToken).get("typ", String.class)).isEqualTo("access");
        assertThat(jwtUtil.parseRefreshClaims(refreshToken).get("typ", String.class)).isEqualTo("refresh");
        assertThat(jwtUtil.parseJoinClaims(joinToken).get("typ", String.class)).isEqualTo("join");
        assertThat(jwtUtil.isTokenValid(accessToken)).isTrue();
        assertThat(jwtUtil.isTokenValid(refreshToken)).isFalse();
        assertThat(jwtUtil.isTokenValid(joinToken)).isFalse();

        assertThatThrownBy(() -> jwtUtil.extractUserId(joinToken)).isInstanceOf(JwtException.class);
        assertThatThrownBy(() -> jwtUtil.extractUserId(refreshToken)).isInstanceOf(JwtException.class);
        assertThatThrownBy(() -> jwtUtil.parseRefreshClaims(accessToken)).isInstanceOf(JwtException.class);
        assertThatThrownBy(() -> jwtUtil.parseJoinClaims(accessToken)).isInstanceOf(JwtException.class);
        assertThatThrownBy(() -> jwtUtil.parseWebSocketToken(refreshToken)).isInstanceOf(JwtException.class);
    }

    @Test
    void updateProfile_updatesNamePhotoAndDeepMergesPreferences() {
        User user = User.builder()
                .id(77L)
                .name("Old Name")
                .email("user@example.com")
                .passwordHash("hash")
                .build();
        when(userRepository.findById(77L)).thenReturn(Optional.of(user));
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        UpdateProfileRequest firstReq = UpdateProfileRequest.builder()
                .name("Updated Name")
                .avatarUrl("data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==")
                .preferences(java.util.Map.of(
                        "general", java.util.Map.of("theme", "dark", "avatarTheme", "teal"),
                        "chat", java.util.Map.of("fontSize", "large"),
                        "video", java.util.Map.of("virtualBackground", "blur", "fontSize", "large")
                ))
                .build();

        UserResponse firstRes = authService.updateProfile(77L, firstReq);
        assertThat(firstRes.getName()).isEqualTo("Updated Name");
        assertThat(firstRes.getAvatarUrl()).startsWith("data:image/png;base64,");
        assertThat(firstRes.getPreferences().getGeneral().getTheme()).isEqualTo("dark");
        assertThat(firstRes.getPreferences().getChat().getFontSize()).isEqualTo("large");
        assertThat(firstRes.getPreferences().getVideo().getVirtualBackground()).isEqualTo("blur");

        // Second partial update modifies one notification toggle without losing earlier settings
        UpdateProfileRequest partialReq = UpdateProfileRequest.builder()
                .preferences(java.util.Map.of(
                        "notifications", java.util.Map.of("inMeetingHandRaiseLower", false)
                ))
                .build();
        UserResponse secondRes = authService.updateProfile(77L, partialReq);
        assertThat(secondRes.getPreferences().getGeneral().getTheme()).isEqualTo("dark");
        assertThat(secondRes.getPreferences().getNotifications().isInMeetingHandRaiseLower()).isFalse();
        assertThat(secondRes.getPreferences().getNotifications().isChatPublicMeetingReceived()).isTrue();
    }

    @Test
    void forgotPasswordFlow_verifiesEmailOtpAndConfirmPasswordBeforeUpdating() {
        when(userRepository.findByEmail("missing@example.com")).thenReturn(Optional.empty());
        ResponseStatusException notFoundEx = org.junit.jupiter.api.Assertions.assertThrows(
                ResponseStatusException.class,
                () -> authService.forgotPassword(new AuthOtpDtos.ForgotPasswordRequest("missing@example.com"))
        );
        assertThat(notFoundEx.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);

        User user = User.builder()
                .id(88L)
                .name("Reset User")
                .email("reset@example.com")
                .passwordHash(passwordEncoder.encode("oldPassword123"))
                .build();
        when(userRepository.findByEmail("reset@example.com")).thenReturn(Optional.of(user));
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        authService.forgotPassword(new AuthOtpDtos.ForgotPasswordRequest("Reset@Example.com"));
        assertThat(user.getOtpCode()).hasSize(6);
        assertThat(user.getOtpPurpose()).isEqualTo("PASSWORD_RESET");
        String otp = user.getOtpCode();

        ResponseStatusException badOtpEx = org.junit.jupiter.api.Assertions.assertThrows(
                ResponseStatusException.class,
                () -> authService.verifyPasswordResetOtp(new AuthOtpDtos.VerifyOtpRequest("reset@example.com", "999999"))
        );
        assertThat(badOtpEx.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);

        authService.verifyPasswordResetOtp(new AuthOtpDtos.VerifyOtpRequest("reset@example.com", otp));
        assertThat(user.getOtpCode()).isEqualTo(otp);

        ResponseStatusException mismatchEx = org.junit.jupiter.api.Assertions.assertThrows(
                ResponseStatusException.class,
                () -> authService.resetPassword(new AuthOtpDtos.ResetPasswordRequest(
                        "reset@example.com", otp, "newPassword123", "differentPassword123"))
        );
        assertThat(mismatchEx.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);

        authService.resetPassword(new AuthOtpDtos.ResetPasswordRequest(
                "reset@example.com", otp, "newPassword123", "newPassword123"));
        assertThat(passwordEncoder.matches("newPassword123", user.getPasswordHash())).isTrue();
        assertThat(user.getOtpCode()).isNull();
    }
}
