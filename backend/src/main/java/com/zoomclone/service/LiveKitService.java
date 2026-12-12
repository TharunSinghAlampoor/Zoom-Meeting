package com.zoomclone.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zoomclone.entity.MeetingParticipant;
import io.livekit.server.AccessToken;
import io.livekit.server.CanPublish;
import io.livekit.server.CanPublishData;
import io.livekit.server.CanSubscribe;
import io.livekit.server.RoomJoin;
import io.livekit.server.RoomName;
import io.livekit.server.RoomServiceClient;
import livekit.LivekitModels;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import retrofit2.Response;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Integrates with LiveKit Server SDK to manage SFU rooms and issue participant access tokens.
 */
@Service
@Slf4j
public class LiveKitService {

    private static final long TOKEN_TTL_MS = 2L * 60L * 60L * 1000L;

    private final ObjectMapper objectMapper;
    private final String livekitUrl;
    private final String apiKey;
    private final String apiSecret;
    private final RoomServiceClient roomServiceClient;

    @Autowired
    public LiveKitService(
            ObjectMapper objectMapper,
            ObjectProvider<RoomServiceClient> customClientProvider,
            @Value("${app.livekit.url:}") String livekitUrl,
            @Value("${app.livekit.api-key:}") String apiKey,
            @Value("${app.livekit.api-secret:}") String apiSecret) {
        this(
                objectMapper,
                livekitUrl,
                apiKey,
                apiSecret,
                resolveRoomServiceClient(customClientProvider, livekitUrl, apiKey, apiSecret));
    }

    private static RoomServiceClient resolveRoomServiceClient(
            ObjectProvider<RoomServiceClient> customClientProvider,
            String livekitUrl,
            String apiKey,
            String apiSecret) {
        RoomServiceClient provided = customClientProvider != null ? customClientProvider.getIfAvailable() : null;
        if (provided != null) {
            return provided;
        }
        if (isNonBlank(livekitUrl) && isNonBlank(apiKey) && isNonBlank(apiSecret)) {
            return RoomServiceClient.createClient(toHttpHost(livekitUrl), apiKey.trim(), apiSecret.trim());
        }
        return null;
    }

    LiveKitService(
            ObjectMapper objectMapper,
            String livekitUrl,
            String apiKey,
            String apiSecret,
            RoomServiceClient roomServiceClient) {
        this.objectMapper = objectMapper;
        this.livekitUrl = livekitUrl != null ? livekitUrl.trim() : "";
        this.apiKey = apiKey != null ? apiKey.trim() : "";
        this.apiSecret = apiSecret != null ? apiSecret.trim() : "";
        this.roomServiceClient = roomServiceClient;
    }

    public boolean isConfigured() {
        return isNonBlank(livekitUrl) && isNonBlank(apiKey) && isNonBlank(apiSecret);
    }

    public boolean canIssueTokens() {
        return isNonBlank(apiKey) && isNonBlank(apiSecret);
    }

    public String getClientWebSocketUrl() {
        if (!isNonBlank(livekitUrl)) {
            return null;
        }
        return toWebSocketUrl(livekitUrl);
    }

    /**
     * Creates a LiveKit room named after the meeting code when the meeting becomes ACTIVE.
     */
    public LivekitModels.Room createRoom(String meetingCode) {
        RoomServiceClient client = requireClient();
        try {
            Response<LivekitModels.Room> response = client.createRoom(meetingCode).execute();
            if (!response.isSuccessful() || response.body() == null) {
                throw new IllegalStateException("LiveKit createRoom failed with HTTP " + response.code());
            }
            return response.body();
        } catch (IOException ex) {
            throw new IllegalStateException("Failed to create LiveKit room " + meetingCode, ex);
        }
    }

    /**
     * Ensures a LiveKit room exists when configured, logging connectivity issues without blocking join token issuance.
     */
    public void ensureRoomCreatedSafely(String meetingCode) {
        if (!isConfigured() || roomServiceClient == null) {
            return;
        }
        try {
            createRoom(meetingCode);
        } catch (RuntimeException ex) {
            log.warn("Unable to pre-create LiveKit room {} (client join will auto-create if reachable): {}",
                    meetingCode, ex.getMessage());
        }
    }

    public String generateToken(
            String meetingCode,
            Long participantId,
            String displayName,
            String role) {
        MeetingParticipant.Role resolvedRole = MeetingParticipant.Role.PARTICIPANT;
        if (isNonBlank(role)) {
            try {
                resolvedRole = MeetingParticipant.Role.valueOf(role.trim().toUpperCase());
            } catch (IllegalArgumentException ignored) {
                resolvedRole = MeetingParticipant.Role.PARTICIPANT;
            }
        }
        return generateParticipantToken(participantId, displayName, resolvedRole, meetingCode);
    }

    /**
     * Generates a LiveKit JWT allowing publish, subscribe, and data messaging for the meeting room.
     */
    public String generateParticipantToken(
            Long participantId,
            String displayName,
            MeetingParticipant.Role role,
            String meetingCode) {
        if (!isNonBlank(apiKey) || !isNonBlank(apiSecret)) {
            throw new IllegalStateException("LiveKit API credentials are not configured");
        }

        Map<String, Object> metadata = new LinkedHashMap<>();
        metadata.put("participantId", participantId);
        metadata.put("displayName", displayName);
        metadata.put("role", role.name());

        String metadataJson;
        try {
            metadataJson = objectMapper.writeValueAsString(metadata);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Unable to serialize LiveKit participant metadata", ex);
        }

        AccessToken token = new AccessToken(apiKey, apiSecret);
        token.setIdentity(String.valueOf(participantId));
        token.setName(displayName);
        token.setMetadata(metadataJson);
        token.setTtl(TOKEN_TTL_MS);
        token.addGrants(
                new RoomJoin(true),
                new RoomName(meetingCode),
                new CanPublish(true),
                new CanSubscribe(true),
                new CanPublishData(true));

        return token.toJwt();
    }

    /**
     * Deletes the LiveKit SFU room when a meeting ends.
     */
    public void deleteRoom(String meetingCode) {
        RoomServiceClient client = requireClient();
        try {
            Response<Void> response = client.deleteRoom(meetingCode).execute();
            if (!response.isSuccessful()) {
                throw new IllegalStateException("LiveKit deleteRoom failed with HTTP " + response.code());
            }
        } catch (IOException ex) {
            throw new IllegalStateException("Failed to delete LiveKit room " + meetingCode, ex);
        }
    }

    public void deleteRoomSafely(String meetingCode) {
        if (!isConfigured() || roomServiceClient == null) {
            return;
        }
        try {
            deleteRoom(meetingCode);
        } catch (RuntimeException ex) {
            log.warn("Unable to delete LiveKit room {}: {}", meetingCode, ex.getMessage());
        }
    }

    /**
     * Sends a reliable LiveKit data packet (e.g. breakout room broadcast) to all peers in a room.
     */
    public void sendDataToRoom(String roomName, String jsonMessage) {
        RoomServiceClient client = requireClient();
        byte[] payload = jsonMessage.getBytes(StandardCharsets.UTF_8);
        try {
            Response<Void> response = client
                    .sendData(roomName, payload, LivekitModels.DataPacket.Kind.RELIABLE)
                    .execute();
            if (!response.isSuccessful()) {
                throw new IllegalStateException("LiveKit sendData failed with HTTP " + response.code());
            }
        } catch (IOException ex) {
            throw new IllegalStateException("Failed to send LiveKit data to room " + roomName, ex);
        }
    }

    public void sendDataToRoomSafely(String roomName, String jsonMessage) {
        if (!isConfigured() || roomServiceClient == null || !isNonBlank(roomName) || jsonMessage == null) {
            return;
        }
        try {
            sendDataToRoom(roomName, jsonMessage);
        } catch (RuntimeException ex) {
            log.warn("Unable to send LiveKit data to room {}: {}", roomName, ex.getMessage());
        }
    }

    /**
     * Probes LiveKit room service reachability for Spring Boot Actuator health checks.
     */
    public boolean checkConnectivity() {
        if (!isConfigured() || roomServiceClient == null) {
            return false;
        }
        try {
            Response<List<LivekitModels.Room>> response = roomServiceClient.listRooms().execute();
            return response.isSuccessful();
        } catch (IOException ex) {
            log.warn("LiveKit health probe failed: {}", ex.getMessage());
            return false;
        }
    }

    private RoomServiceClient requireClient() {
        if (roomServiceClient == null) {
            throw new IllegalStateException("LiveKit client is not configured");
        }
        return roomServiceClient;
    }

    public static String toHttpHost(String url) {
        String trimmed = url.trim();
        if (trimmed.startsWith("wss://")) {
            return "https://" + trimmed.substring("wss://".length());
        }
        if (trimmed.startsWith("ws://")) {
            return "http://" + trimmed.substring("ws://".length());
        }
        return trimmed;
    }

    static String toWebSocketUrl(String url) {
        String trimmed = url.trim();
        if (trimmed.startsWith("https://")) {
            return "wss://" + trimmed.substring("https://".length());
        }
        if (trimmed.startsWith("http://")) {
            return "ws://" + trimmed.substring("http://".length());
        }
        return trimmed;
    }

    private static boolean isNonBlank(String value) {
        return value != null && !value.isBlank();
    }
}
