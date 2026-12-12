package com.zoomclone.service;

import com.auth0.jwt.JWT;
import com.auth0.jwt.algorithms.Algorithm;
import com.auth0.jwt.interfaces.DecodedJWT;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zoomclone.entity.MeetingParticipant;
import io.livekit.server.RoomServiceClient;
import livekit.LivekitModels;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import retrofit2.Call;
import retrofit2.Response;

import java.io.IOException;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class LiveKitServiceTest {

    private static final String LIVEKIT_WS_URL = "wss://demo-project.livekit.cloud";
    private static final String API_KEY = "APIkeyTest123456";
    private static final String API_SECRET = "super-secret-livekit-signing-key-32chars";

    @Mock
    private RoomServiceClient roomServiceClient;

    @Mock
    private Call<LivekitModels.Room> createRoomCall;

    @Mock
    private Call<Void> deleteRoomCall;

    @Mock
    private Call<List<LivekitModels.Room>> listRoomsCall;

    private ObjectMapper objectMapper;
    private LiveKitService liveKitService;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        liveKitService = new LiveKitService(
                objectMapper,
                LIVEKIT_WS_URL,
                API_KEY,
                API_SECRET,
                roomServiceClient
        );
    }

    @Test
    void createRoom_invokesRoomServiceClientWithMeetingCode() throws IOException {
        LivekitModels.Room expectedRoom = LivekitModels.Room.newBuilder()
                .setName("abc-def-ghi")
                .build();
        when(roomServiceClient.createRoom("abc-def-ghi")).thenReturn(createRoomCall);
        when(createRoomCall.execute()).thenReturn(Response.success(expectedRoom));

        LivekitModels.Room created = liveKitService.createRoom("abc-def-ghi");

        assertEquals("abc-def-ghi", created.getName());
        verify(roomServiceClient).createRoom("abc-def-ghi");
    }

    @Test
    void deleteRoom_invokesRoomServiceClientDelete() throws IOException {
        when(roomServiceClient.deleteRoom("abc-def-ghi")).thenReturn(deleteRoomCall);
        when(deleteRoomCall.execute()).thenReturn(Response.success(null));

        liveKitService.deleteRoom("abc-def-ghi");

        verify(roomServiceClient).deleteRoom("abc-def-ghi");
    }

    @Test
    void generateParticipantToken_embedsVideoGrantsAndMetadataClaims() throws Exception {
        String jwt = liveKitService.generateParticipantToken(
                42L,
                "Alice Host",
                MeetingParticipant.Role.HOST,
                "abc-def-ghi"
        );

        DecodedJWT decoded = JWT.require(Algorithm.HMAC256(API_SECRET))
                .build()
                .verify(jwt);

        assertEquals(API_KEY, decoded.getIssuer());
        assertEquals("42", decoded.getSubject());
        assertEquals("Alice Host", decoded.getClaim("name").asString());

        String rawMetadata = decoded.getClaim("metadata").asString();
        Map<String, Object> metadata = objectMapper.readValue(rawMetadata, new TypeReference<>() {});
        assertEquals(42, ((Number) metadata.get("participantId")).intValue());
        assertEquals("Alice Host", metadata.get("displayName"));
        assertEquals("HOST", metadata.get("role"));

        Map<String, Object> videoGrants = decoded.getClaim("video").asMap();
        assertEquals(Boolean.TRUE, videoGrants.get("roomJoin"));
        assertEquals("abc-def-ghi", videoGrants.get("room"));
        assertEquals(Boolean.TRUE, videoGrants.get("canPublish"));
        assertEquals(Boolean.TRUE, videoGrants.get("canSubscribe"));
        assertEquals(Boolean.TRUE, videoGrants.get("canPublishData"));
    }

    @Test
    void generateParticipantToken_throwsWhenCredentialsMissing() {
        LiveKitService unconfigured = new LiveKitService(objectMapper, "", "", "", null);

        assertFalse(unconfigured.isConfigured());
        assertThrows(
                IllegalStateException.class,
                () -> unconfigured.generateParticipantToken(1L, "Guest", MeetingParticipant.Role.PARTICIPANT, "abc-def-ghi")
        );
    }

    @Test
    void checkConnectivity_returnsTrueOnSuccessAndFalseOnFailure() throws IOException {
        when(roomServiceClient.listRooms()).thenReturn(listRoomsCall);
        when(listRoomsCall.execute()).thenReturn(Response.success(List.of()));

        assertTrue(liveKitService.checkConnectivity());

        when(listRoomsCall.execute()).thenThrow(new IOException("Connection refused"));
        assertFalse(liveKitService.checkConnectivity());
    }

    @Test
    void urlNormalization_handlesWsAndHttpSchemes() {
        assertEquals("https://demo.livekit.cloud", LiveKitService.toHttpHost("wss://demo.livekit.cloud"));
        assertEquals("http://localhost:7880", LiveKitService.toHttpHost("ws://localhost:7880"));

        LiveKitService httpConfigured = new LiveKitService(
                objectMapper,
                "https://demo.livekit.cloud",
                API_KEY,
                API_SECRET,
                roomServiceClient
        );
        assertEquals("wss://demo.livekit.cloud", httpConfigured.getClientWebSocketUrl());
    }

    @Test
    void generateToken_supportsRoleStringAndTwoHourTtl() {
        String jwt = liveKitService.generateToken("room-999", 77L, "Bob Guest", "CO_HOST");
        DecodedJWT decoded = JWT.require(Algorithm.HMAC256(API_SECRET)).build().verify(jwt);

        assertEquals("77", decoded.getSubject());
        assertEquals("room-999", decoded.getClaim("video").asMap().get("room"));
        long remainingMs = decoded.getExpiresAt().getTime() - System.currentTimeMillis();
        assertTrue(remainingMs >= 7_140_000L && remainingMs <= 7_210_000L);
    }
}
