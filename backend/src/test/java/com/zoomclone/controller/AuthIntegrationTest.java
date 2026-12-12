package com.zoomclone.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zoomclone.dto.LoginRequest;
import com.zoomclone.dto.RegisterRequest;
import com.zoomclone.security.RateLimitFilter;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

import static org.hamcrest.Matchers.hasKey;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("dev")
@Transactional
class AuthIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private EntityManager entityManager;

    @Autowired(required = false)
    private RateLimitFilter rateLimitFilter;

    @BeforeEach
    void resetRateLimits() {
        if (rateLimitFilter != null) {
            rateLimitFilter.clearBuckets();
        }
    }

    @Test
    void register_login_and_me_flow() throws Exception {
        String email = "user-" + UUID.randomUUID() + "@example.com";
        RegisterRequest registerRequest = new RegisterRequest("Test User", email, "password123");

        // 1. Register returns user details WITHOUT any access or refresh tokens
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(registerRequest)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").isNumber())
                .andExpect(jsonPath("$.email").value(email))
                .andExpect(jsonPath("$.name").value("Test User"))
                .andExpect(jsonPath("$.createdAt").isNotEmpty())
                .andExpect(jsonPath("$", not(hasKey("token"))))
                .andExpect(jsonPath("$", not(hasKey("accessToken"))))
                .andExpect(jsonPath("$", not(hasKey("refreshToken"))))
                .andExpect(jsonPath("$", not(hasKey("passwordHash"))));

        // 2. Login generates 24-hour (86400s) access token + refresh token
        LoginRequest loginRequest = new LoginRequest(email, "password123");
        MvcResult loginResult = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(loginRequest)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.refreshToken").isNotEmpty())
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.expiresIn").value(86400))
                .andExpect(jsonPath("$.refreshExpiresIn").value(604800))
                .andExpect(jsonPath("$.user.email").value(email))
                .andReturn();

        JsonNode loginJson = objectMapper.readTree(loginResult.getResponse().getContentAsString());
        String accessToken = loginJson.get("accessToken").asText();
        String refreshToken = loginJson.get("refreshToken").asText();

        // 3. GET /api/auth/me returns full user details with access token (and rejects refresh token)
        mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + accessToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").isNumber())
                .andExpect(jsonPath("$.email").value(email))
                .andExpect(jsonPath("$.name").value("Test User"))
                .andExpect(jsonPath("$.createdAt").isNotEmpty())
                .andExpect(jsonPath("$", not(hasKey("passwordHash"))));

        mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + refreshToken))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void me_withoutToken_returnsUnauthorized() throws Exception {
        mockMvc.perform(get("/api/auth/me"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void login_wrongPassword_returnsUnauthorized() throws Exception {
        String email = "wrongpass-" + UUID.randomUUID() + "@example.com";
        RegisterRequest registerRequest = new RegisterRequest("Test User", email, "password123");

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(registerRequest)))
                .andExpect(status().isCreated());

        LoginRequest badLogin = new LoginRequest(email, "incorrect-password");
        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(badLogin)))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status").value(401))
                .andExpect(jsonPath("$.message").value("Invalid email or password"));
    }

    @Test
    void register_invalidInput_returnsBadRequestWithFieldDetails() throws Exception {
        RegisterRequest invalidRequest = new RegisterRequest("", "not-an-email", "short");

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(invalidRequest)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.errors.name").exists())
                .andExpect(jsonPath("$.errors.email").exists())
                .andExpect(jsonPath("$.errors.password").exists());
    }

    @Test
    void updateUserProfile_photoAndPreferences_persistsAcrossMeCalls() throws Exception {
        String email = "profile-" + UUID.randomUUID() + "@example.com";
        RegisterRequest reg = new RegisterRequest("Original Name", email, "password123");
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(reg)))
                .andExpect(status().isCreated());

        MvcResult loginResult = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new LoginRequest(email, "password123"))))
                .andExpect(status().isOk())
                .andReturn();
        String token = objectMapper.readTree(loginResult.getResponse().getContentAsString())
                .get("accessToken").asText();

        String updateBody = """
                {
                  "name": "Edited Profile Name",
                  "avatarUrl": "https://example.com/avatar.png",
                  "preferences": {
                    "general": { "theme": "dark", "avatarTheme": "violet" },
                    "video": { "virtualBackground": "studio-dark", "videoFilter": "warm", "fontSize": "large" },
                    "audio": { "muteMicOnJoin": true, "inputVolume": 70 },
                    "chat": { "fontSize": "large", "chatSound": false },
                    "notifications": { "chatPublicMeetingReceived": false, "inMeetingHandRaiseLower": false }
                  }
                }
                """;

        mockMvc.perform(put("/api/users/me")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(updateBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Edited Profile Name"))
                .andExpect(jsonPath("$.avatarUrl").value("https://example.com/avatar.png"))
                .andExpect(jsonPath("$.preferences.general.theme").value("dark"))
                .andExpect(jsonPath("$.preferences.video.virtualBackground").value("studio-dark"))
                .andExpect(jsonPath("$.preferences.chat.fontSize").value("large"))
                .andExpect(jsonPath("$.preferences.notifications.chatPublicMeetingReceived").value(false));

        mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Edited Profile Name"))
                .andExpect(jsonPath("$.avatarUrl").value("https://example.com/avatar.png"))
                .andExpect(jsonPath("$.preferences.general.avatarTheme").value("violet"))
                .andExpect(jsonPath("$.preferences.audio.muteMicOnJoin").value(true));

        String partialPrefs = """
                {
                  "general": {
                    "theme": "light",
                    "showAvatars": false,
                    "confirmLeave": false
                  }
                }
                """;

        mockMvc.perform(put("/api/users/me/preferences")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(partialPrefs))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.preferences.general.theme").value("light"))
                .andExpect(jsonPath("$.preferences.general.avatarTheme").value("violet"))
                .andExpect(jsonPath("$.preferences.general.showAvatars").value(false))
                .andExpect(jsonPath("$.preferences.general.confirmLeave").value(false))
                .andExpect(jsonPath("$.preferences.video.virtualBackground").value("studio-dark"))
                .andExpect(jsonPath("$.preferences.audio.muteMicOnJoin").value(true));
    }

    @Test
    void otpVerificationAndForgotPasswordResetFlow() throws Exception {
        String email = "otp-" + UUID.randomUUID() + "@example.com";
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RegisterRequest("OTP User", email, "password123"))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.emailVerified").value(false));

        String regOtp = jdbcTemplate.queryForObject(
                "SELECT otp_code FROM users WHERE email = ?", String.class, email);
        mockMvc.perform(post("/api/auth/verify-otp")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(java.util.Map.of("email", email, "code", regOtp))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.emailVerified").value(true));

        mockMvc.perform(post("/api/auth/forgot-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(java.util.Map.of("email", "missing-" + email))))
                .andExpect(status().isNotFound());

        mockMvc.perform(post("/api/auth/forgot-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(java.util.Map.of("email", email))))
                .andExpect(status().isOk());

        entityManager.flush();
        String resetOtp = jdbcTemplate.queryForObject(
                "SELECT otp_code FROM users WHERE email = ?", String.class, email);

        mockMvc.perform(post("/api/auth/verify-reset-otp")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(java.util.Map.of("email", email, "code", "000000"))))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/api/auth/verify-reset-otp")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(java.util.Map.of("email", email, "code", resetOtp))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.verified").value(true));

        mockMvc.perform(post("/api/auth/reset-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(java.util.Map.of(
                                "email", email,
                                "code", resetOtp,
                                "newPassword", "newPassword456",
                                "confirmPassword", "mismatch789"))))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/api/auth/reset-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(java.util.Map.of(
                                "email", email,
                                "code", resetOtp,
                                "newPassword", "newPassword456",
                                "confirmPassword", "newPassword456"))))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new LoginRequest(email, "newPassword456"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty());
    }
}
