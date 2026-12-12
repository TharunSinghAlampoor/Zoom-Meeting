package com.zoomclone.controller;

import com.zoomclone.security.RateLimitFilter;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("dev")
@Transactional
class OAuthControllerIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired(required = false)
    private RateLimitFilter rateLimitFilter;

    @BeforeEach
    void resetRateLimits() {
        if (rateLimitFilter != null) {
            rateLimitFilter.clearBuckets();
        }
    }

    @Test
    void oauthProviders_andUnconfiguredAuthorize_workWithoutSecrets() throws Exception {
        mockMvc.perform(get("/api/auth/oauth/providers"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.providers.google.configured").value(false))
                .andExpect(jsonPath("$.providers.facebook.configured").value(false))
                .andExpect(jsonPath("$.providers.x.configured").value(false))
                .andExpect(jsonPath("$.providers.microsoft.configured").value(false))
                .andExpect(jsonPath("$.providers.google.callbackUrl", containsString("/api/auth/oauth/callback/google")));

        mockMvc.perform(get("/api/auth/oauth/authorize/google")
                        .param("format", "json"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.provider").value("google"))
                .andExpect(jsonPath("$.requiredEnvKeys[0]").value("GOOGLE_CLIENT_ID"))
                .andExpect(jsonPath("$.callbackUrl", containsString("/api/auth/oauth/callback/google")));

        mockMvc.perform(get("/api/auth/oauth/authorize/unknown")
                        .param("format", "json"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(get("/api/auth/oauth/callback/google")
                        .param("code", "fake-code")
                        .param("state", "tampered-state"))
                .andExpect(status().isFound())
                .andExpect(header().string("Location", containsString("/oauth/callback")))
                .andExpect(header().string("Location", containsString("error=")));
    }
}
