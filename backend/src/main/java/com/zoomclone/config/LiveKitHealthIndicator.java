package com.zoomclone.config;

import com.zoomclone.service.LiveKitService;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.HealthIndicator;
import org.springframework.stereotype.Component;

/**
 * Actuator health indicator verifying LiveKit server connectivity when SFU credentials are configured.
 */
@Component("livekit")
@RequiredArgsConstructor
public class LiveKitHealthIndicator implements HealthIndicator {

    private final LiveKitService liveKitService;

    @Value("${app.media.mode:mesh}")
    private String mediaMode;

    @Override
    public Health health() {
        if (!liveKitService.isConfigured()) {
            return Health.up()
                    .withDetail("mode", mediaMode)
                    .withDetail("livekit", "not-configured")
                    .build();
        }

        boolean reachable = liveKitService.checkConnectivity();
        Health.Builder builder = reachable ? Health.up() : Health.down();
        return builder
                .withDetail("mode", mediaMode)
                .withDetail("url", liveKitService.getClientWebSocketUrl())
                .build();
    }
}
