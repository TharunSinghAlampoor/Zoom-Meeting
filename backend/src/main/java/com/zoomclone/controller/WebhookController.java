package com.zoomclone.controller;

import com.zoomclone.service.RecordingService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * Receives signed webhooks from LiveKit server (verified via LIVEKIT_WEBHOOK_SECRET).
 */
@RestController
@RequestMapping("/api/webhooks")
@RequiredArgsConstructor
public class WebhookController {

    private final RecordingService recordingService;

    @PostMapping("/livekit")
    public ResponseEntity<Map<String, String>> handleLiveKitWebhook(
            @RequestBody String rawBody,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorizationHeader) {
        recordingService.handleLiveKitWebhook(rawBody, authorizationHeader);
        return ResponseEntity.ok(Map.of("received", "true"));
    }
}
