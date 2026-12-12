package com.zoomclone.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zoomclone.dto.CreateMeetingRequest;
import com.zoomclone.dto.JoinMeetingRequest;
import com.zoomclone.dto.LoginRequest;
import com.zoomclone.dto.RegisterRequest;
import com.zoomclone.dto.UpdateMeetingRequest;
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

import static org.hamcrest.Matchers.hasKey;
import static org.hamcrest.Matchers.matchesPattern;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("dev")
@Transactional
class MeetingControllerIT {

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

    private String registerAndGetToken(String name) throws Exception {
        String email = "user-" + UUID.randomUUID() + "@example.com";
        RegisterRequest registerRequest = new RegisterRequest(name, email, "password123");
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(registerRequest)))
                .andExpect(status().isCreated());

        LoginRequest loginRequest = new LoginRequest(email, "password123");
        MvcResult result = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(loginRequest)))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(result.getResponse().getContentAsString());
        return json.get("accessToken").asText();
    }

    @Test
    void create_getByCode_guestJoin_and_endMeeting_flow() throws Exception {
        String hostToken = registerAndGetToken("Alice Host");

        CreateMeetingRequest createRequest = new CreateMeetingRequest(
                "Architecture Review",
                "pass1234",
                false,
                null,
                30);

        MvcResult createResult = mockMvc.perform(post("/api/meetings")
                        .header("Authorization", "Bearer " + hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(createRequest)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.meetingCode", matchesPattern("\\d{3}-\\d{3}-\\d{4}")))
                .andExpect(jsonPath("$.title").value("Architecture Review"))
                .andExpect(jsonPath("$.hostName").value("Alice Host"))
                .andExpect(jsonPath("$.status").value("SCHEDULED"))
                .andExpect(jsonPath("$.passcodeRequired").value(true))
                .andExpect(jsonPath("$.waitingRoomEnabled").value(false))
                .andExpect(jsonPath("$.locked").value(false))
                .andExpect(jsonPath("$.durationMinutes").value(30))
                .andExpect(jsonPath("$", not(hasKey("passcode"))))
                .andReturn();

        JsonNode createdJson = objectMapper.readTree(createResult.getResponse().getContentAsString());
        long meetingId = createdJson.get("id").asLong();
        String meetingCode = createdJson.get("meetingCode").asText();

        // Public lookup by code
        mockMvc.perform(get("/api/meetings/" + meetingCode))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.meetingCode").value(meetingCode))
                .andExpect(jsonPath("$.title").value("Architecture Review"))
                .andExpect(jsonPath("$.hostName").value("Alice Host"))
                .andExpect(jsonPath("$.status").value("SCHEDULED"))
                .andExpect(jsonPath("$.passcodeRequired").value(true))
                .andExpect(jsonPath("$", not(hasKey("passcode"))));

        // Authenticated listing of host's meetings
        mockMvc.perform(get("/api/meetings/mine?page=0&size=10")
                        .header("Authorization", "Bearer " + hostToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].meetingCode").value(meetingCode))
                .andExpect(jsonPath("$.totalElements").value(1));

        // Unauthenticated /mine must be rejected
        mockMvc.perform(get("/api/meetings/mine"))
                .andExpect(status().isUnauthorized());

        // Guest join sets meeting ACTIVE and returns join token
        JoinMeetingRequest joinRequest = new JoinMeetingRequest("Guest Bob", "pass1234");
        MvcResult joinResult = mockMvc.perform(post("/api/meetings/" + meetingCode + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(joinRequest)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.joinToken").isNotEmpty())
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.expiresIn").value(7200))
                .andExpect(jsonPath("$.meetingCode").value(meetingCode))
                .andExpect(jsonPath("$.displayName").value("Guest Bob"))
                .andExpect(jsonPath("$.role").value("PARTICIPANT"))
                .andExpect(jsonPath("$.status").value("ADMITTED"))
                .andExpect(jsonPath("$.meetingStatus").value("ACTIVE"))
                .andReturn();

        String joinToken = objectMapper.readTree(joinResult.getResponse().getContentAsString())
                .get("joinToken").asText();

        // Join token must NOT authenticate regular API endpoints
        mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + joinToken))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/meetings/mine")
                        .header("Authorization", "Bearer " + joinToken))
                .andExpect(status().isUnauthorized());

        // Cannot delete ACTIVE meeting (409)
        mockMvc.perform(delete("/api/meetings/" + meetingId)
                        .header("Authorization", "Bearer " + hostToken))
                .andExpect(status().isConflict());

        // End meeting by host
        mockMvc.perform(post("/api/meetings/" + meetingCode + "/end")
                        .header("Authorization", "Bearer " + hostToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ENDED"))
                .andExpect(jsonPath("$.endedAt").isNotEmpty());

        // Joining ENDED meeting returns 410
        mockMvc.perform(post("/api/meetings/" + meetingCode + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(joinRequest)))
                .andExpect(status().isGone());
    }

    @Test
    void patch_nonHost_isRejectedWithForbidden() throws Exception {
        String hostToken = registerAndGetToken("Host User");
        String otherUserToken = registerAndGetToken("Other User");

        CreateMeetingRequest createRequest = new CreateMeetingRequest("Private Sync", null, false, null, 60);
        MvcResult createResult = mockMvc.perform(post("/api/meetings")
                        .header("Authorization", "Bearer " + hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(createRequest)))
                .andExpect(status().isCreated())
                .andReturn();

        String meetingCode = objectMapper.readTree(createResult.getResponse().getContentAsString())
                .get("meetingCode").asText();

        UpdateMeetingRequest patchRequest = new UpdateMeetingRequest();
        patchRequest.setTitle("Hijacked Title");
        patchRequest.setLocked(true);

        mockMvc.perform(patch("/api/meetings/" + meetingCode)
                        .header("Authorization", "Bearer " + otherUserToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(patchRequest)))
                .andExpect(status().isForbidden());

        // Host can update title, lock, waitingRoom, passcode
        mockMvc.perform(patch("/api/meetings/" + meetingCode)
                        .header("Authorization", "Bearer " + hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Updated Sync\",\"passcode\":\"newpass\",\"locked\":true,\"waitingRoomEnabled\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("Updated Sync"))
                .andExpect(jsonPath("$.passcodeRequired").value(true))
                .andExpect(jsonPath("$.locked").value(true))
                .andExpect(jsonPath("$.waitingRoomEnabled").value(true));

        // Host can clear passcode with null
        mockMvc.perform(patch("/api/meetings/" + meetingCode)
                        .header("Authorization", "Bearer " + hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"passcode\":null,\"locked\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.passcodeRequired").value(false))
                .andExpect(jsonPath("$.locked").value(false));
    }

    @Test
    void delete_scheduledMeeting_succeedsWithNoContent() throws Exception {
        String hostToken = registerAndGetToken("Host Deleter");

        CreateMeetingRequest createRequest = new CreateMeetingRequest("Temp Meeting", null, false, null, 30);
        MvcResult createResult = mockMvc.perform(post("/api/meetings")
                        .header("Authorization", "Bearer " + hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(createRequest)))
                .andExpect(status().isCreated())
                .andReturn();

        long meetingId = objectMapper.readTree(createResult.getResponse().getContentAsString())
                .get("id").asLong();
        String meetingCode = objectMapper.readTree(createResult.getResponse().getContentAsString())
                .get("meetingCode").asText();

        mockMvc.perform(delete("/api/meetings/" + meetingId)
                        .header("Authorization", "Bearer " + hostToken))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/meetings/" + meetingCode))
                .andExpect(status().isNotFound());
    }

    @Test
    void create_autoGeneratesPasscode_and_hostCanChangeOrRegenerate() throws Exception {
        String hostToken = registerAndGetToken("Host Passcode");

        CreateMeetingRequest createRequest = new CreateMeetingRequest();
        createRequest.setTitle("Auto Passcode Call");
        createRequest.setDurationMinutes(45);
        createRequest.setAutoGeneratePasscode(true);

        MvcResult createResult = mockMvc.perform(post("/api/meetings")
                        .header("Authorization", "Bearer " + hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(createRequest)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.passcodeRequired").value(true))
                .andExpect(jsonPath("$.hostPasscode", matchesPattern("\\d{6}")))
                .andExpect(jsonPath("$", not(hasKey("passcode"))))
                .andReturn();

        JsonNode createdJson = objectMapper.readTree(createResult.getResponse().getContentAsString());
        String meetingCode = createdJson.get("meetingCode").asText();
        String initialPasscode = createdJson.get("hostPasscode").asText();

        // Public lookup must not expose hostPasscode
        mockMvc.perform(get("/api/meetings/" + meetingCode))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.passcodeRequired").value(true))
                .andExpect(jsonPath("$", not(hasKey("hostPasscode"))));

        // Authenticated host can enter their own meeting directly and receives hostPasscode
        mockMvc.perform(post("/api/meetings/" + meetingCode + "/join")
                        .header("Authorization", "Bearer " + hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("HOST"))
                .andExpect(jsonPath("$.hostPasscode").value(initialPasscode));

        // Guest with initial passcode succeeds
        mockMvc.perform(post("/api/meetings/" + meetingCode + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new JoinMeetingRequest("Guest One", initialPasscode))))
                .andExpect(status().isOk());

        // Host changes passcode to custom value
        mockMvc.perform(patch("/api/meetings/" + meetingCode)
                        .header("Authorization", "Bearer " + hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"passcode\":\"zoom2026\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.passcodeRequired").value(true))
                .andExpect(jsonPath("$.hostPasscode").value("zoom2026"));

        // Old passcode rejected, new passcode accepted for guests
        mockMvc.perform(post("/api/meetings/" + meetingCode + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new JoinMeetingRequest("Guest Two", initialPasscode))))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/meetings/" + meetingCode + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new JoinMeetingRequest("Guest Two", "zoom2026"))))
                .andExpect(status().isOk());

        // Host can regenerate a new 6-digit passcode
        mockMvc.perform(patch("/api/meetings/" + meetingCode)
                        .header("Authorization", "Bearer " + hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"regeneratePasscode\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.passcodeRequired").value(true))
                .andExpect(jsonPath("$.hostPasscode", matchesPattern("\\d{6}")));
    }

    @Test
    void create_pastScheduledStart_isRejectedWithBadRequest() throws Exception {
        String hostToken = registerAndGetToken("Past Check Host");

        CreateMeetingRequest pastRequest = new CreateMeetingRequest(
                "Morning Recap in Past",
                null,
                false,
                java.time.Instant.now().minusSeconds(7200),
                60);

        mockMvc.perform(post("/api/meetings")
                        .header("Authorization", "Bearer " + hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(pastRequest)))
                .andExpect(status().isBadRequest());
    }
}
