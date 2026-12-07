package com.zoomclone.service;

import com.zoomclone.dto.AuthResponse;
import com.zoomclone.dto.LoginRequest;
import com.zoomclone.dto.RegisterRequest;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.entity.User;
import com.zoomclone.repository.UserRepository;
import com.zoomclone.security.JwtUtil;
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

    private PasswordEncoder passwordEncoder;
    private JwtUtil jwtUtil;
    private AuthService authService;

    @BeforeEach
    void setUp() {
        passwordEncoder = spy(new BCryptPasswordEncoder());
        jwtUtil = new JwtUtil(TEST_SECRET, 3600000L);
        authService = new AuthService(userRepository, passwordEncoder, jwtUtil);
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
    }

    @Test
    void register_hashesPasswordAndReturnsToken() {
        RegisterRequest request = new RegisterRequest("Alice", "Alice@Example.com", "supersecret123");
        when(userRepository.existsByEmail("alice@example.com")).thenReturn(false);
        when(userRepository.save(any(User.class))).thenAnswer(invocation -> {
            User u = invocation.getArgument(0);
            u.setId(1L);
            u.setCreatedAt(Instant.now());
            u.setUpdatedAt(Instant.now());
            return u;
        });

        AuthResponse response = authService.register(request);

        ArgumentCaptor<User> userCaptor = ArgumentCaptor.forClass(User.class);
        verify(userRepository).save(userCaptor.capture());
        User saved = userCaptor.getValue();

        verify(passwordEncoder).encode("supersecret123");
        assertThat(saved.getPasswordHash()).isNotEqualTo("supersecret123");
        assertThat(passwordEncoder.matches("supersecret123", saved.getPasswordHash())).isTrue();
        assertThat(saved.getEmail()).isEqualTo("alice@example.com");

        assertThat(response.getToken()).isNotBlank();
        assertThat(response.getType()).isEqualTo("Bearer");
        assertThat(response.getExpiresIn()).isEqualTo(3600L);
        assertThat(response.getUser().getId()).isEqualTo(1L);
        assertThat(response.getUser().getEmail()).isEqualTo("alice@example.com");
        assertThat(jwtUtil.extractUserId(response.getToken())).isEqualTo(1L);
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
    }

    @Test
    void login_correctCredentials_returnsAuthResponse() {
        String encoded = passwordEncoder.encode("correctPassword123");
        User user = User.builder()
                .id(42L)
                .name("Bob")
                .email("bob@example.com")
                .passwordHash(encoded)
                .createdAt(Instant.now())
                .build();
        when(userRepository.findByEmail("bob@example.com")).thenReturn(Optional.of(user));

        AuthResponse response = authService.login(new LoginRequest("Bob@Example.com", "correctPassword123"));

        assertThat(response.getToken()).isNotBlank();
        assertThat(response.getType()).isEqualTo("Bearer");
        assertThat(response.getUser().getId()).isEqualTo(42L);
        assertThat(response.getUser().getName()).isEqualTo("Bob");
        assertThat(jwtUtil.extractUserId(response.getToken())).isEqualTo(42L);
    }

    @Test
    void jwtUtil_rejectsShortSecret() {
        assertThatThrownBy(() -> new JwtUtil("too-short-secret", 3600000L))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("32 bytes");
    }

    @Test
    void jwtUtil_separatesAccessAndJoinTokens() {
        User user = User.builder().id(10L).name("Alice").email("alice@example.com").build();
        String accessToken = jwtUtil.generateToken(user);
        String joinToken = jwtUtil.generateJoinToken(99L, "123-456-7890", MeetingParticipant.Role.PARTICIPANT);

        assertThat(jwtUtil.parseAccessClaims(accessToken).get("typ", String.class)).isEqualTo("access");
        assertThat(jwtUtil.parseJoinClaims(joinToken).get("typ", String.class)).isEqualTo("join");
        assertThat(jwtUtil.isTokenValid(accessToken)).isTrue();
        assertThat(jwtUtil.isTokenValid(joinToken)).isFalse();

        assertThatThrownBy(() -> jwtUtil.extractUserId(joinToken))
                .isInstanceOf(JwtException.class);
        assertThatThrownBy(() -> jwtUtil.parseJoinClaims(accessToken))
                .isInstanceOf(JwtException.class);
    }
}
