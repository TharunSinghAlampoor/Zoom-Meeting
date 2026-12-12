package com.zoomclone.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.zoomclone.dto.LoginRequest;
import com.zoomclone.dto.RegisterRequest;
import com.zoomclone.security.RateLimitFilter;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("dev")
@Transactional
class IntegrationStatusControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired(required = false)
    private RateLimitFilter rateLimitFilter;

    @BeforeEach
    void resetRateLimits() {
        if (rateLimitFilter != null) {
            rateLimitFilter.clearBuckets();
        }
    }

    @Test
    void statusEndpoint_requiresAuthAndReturnsBooleansOnlyWithoutSecrets() throws Exception {
        mockMvc.perform(get("/api/integrations/status"))
                .andExpect(status().isUnauthorized());

        String email = "status-user-" + UUID.randomUUID() + "@example.com";
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RegisterRequest("Status User", email, "password123"))))
                .andExpect(status().isCreated());

        MvcResult loginResult = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new LoginRequest(email, "password123"))))
                .andExpect(status().isOk())
                .andReturn();
        String accessToken = objectMapper.readTree(loginResult.getResponse().getContentAsString())
                .get("accessToken").asText();

        mockMvc.perform(get("/api/integrations/status")
                        .header("Authorization", "Bearer " + accessToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.emailSmtpConfigured").value(false))
                .andExpect(jsonPath("$.cloudinaryConfigured").value(false))
                .andExpect(jsonPath("$.livekitConfigured").value(false))
                .andExpect(jsonPath("$.mediaMode").value("mesh"));
    }
}
