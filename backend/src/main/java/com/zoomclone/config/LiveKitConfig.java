package com.zoomclone.config;

import com.zoomclone.service.LiveKitService;
import io.livekit.server.RoomServiceClient;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnExpression;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Configures LiveKit RoomServiceClient only when URL, API key, and API secret are present.
 */
@Configuration
public class LiveKitConfig {

    @Bean
    @ConditionalOnMissingBean(RoomServiceClient.class)
    @ConditionalOnExpression(
            "!'${app.livekit.url:}'.trim().isEmpty() "
                    + "&& !'${app.livekit.api-key:}'.trim().isEmpty() "
                    + "&& !'${app.livekit.api-secret:}'.trim().isEmpty()"
    )
    public RoomServiceClient liveKitRoomServiceClient(
            @Value("${app.livekit.url}") String livekitUrl,
            @Value("${app.livekit.api-key}") String apiKey,
            @Value("${app.livekit.api-secret}") String apiSecret) {
        return RoomServiceClient.createClient(
                LiveKitService.toHttpHost(livekitUrl),
                apiKey.trim(),
                apiSecret.trim());
    }
}
