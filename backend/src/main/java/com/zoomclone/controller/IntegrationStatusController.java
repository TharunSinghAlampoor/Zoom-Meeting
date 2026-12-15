package com.zoomclone.controller;

import com.zoomclone.service.CloudinaryService;
import com.zoomclone.service.EmailService;
import com.zoomclone.service.LiveKitService;
import com.zoomclone.service.OAuthService;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Exposes non-sensitive boolean integration readiness flags for authenticated users and deployment diagnostics.
 */
@RestController
@RequestMapping("/api/integrations")
@RequiredArgsConstructor
public class IntegrationStatusController {

    private final EmailService emailService;
    private final CloudinaryService cloudinaryService;
    private final LiveKitService liveKitService;
    private final OAuthService oAuthService;

    @Value("${app.livekit.media-mode:${app.media.mode:auto}}")
    private String configuredMediaMode;

    @GetMapping("/status")
    public ResponseEntity<Map<String, Object>> getIntegrationStatus() {
        boolean emailSmtpConfigured = emailService != null && emailService.isSmtpConfigured();
        boolean emailConfigured = emailService != null && emailService.isLiveDeliveryEnabled();
        boolean cloudinaryConfigured = cloudinaryService != null && cloudinaryService.isConfigured();
        boolean livekitConfigured = liveKitService != null && liveKitService.isConfigured();
        String effectiveMediaMode = resolveEffectiveMediaMode(livekitConfigured);

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("emailSmtpConfigured", emailSmtpConfigured);
        body.put("emailConfigured", emailConfigured);
        body.put("cloudinaryConfigured", cloudinaryConfigured);
        body.put("livekitConfigured", livekitConfigured);
        body.put("mediaMode", effectiveMediaMode);
        body.put("oauthProviders", oAuthService != null ? oAuthService.getProviderConfigurationFlags() : Map.of());
        return ResponseEntity.ok(body);
    }

    private String resolveEffectiveMediaMode(boolean livekitConfigured) {
        if ("sfu".equalsIgnoreCase(configuredMediaMode)) {
            return "sfu";
        }
        if ("auto".equalsIgnoreCase(configuredMediaMode) && livekitConfigured) {
            return "sfu";
        }
        return "mesh";
    }
}
