package com.zoomclone.config;

import com.zoomclone.service.OAuthProvider;
import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Component
@ConfigurationProperties(prefix = "app.oauth")
@Data
public class OAuthProperties {

    private String redirectBaseUrl = "http://localhost:8080";
    private String frontendUrl = "http://localhost:3000";

    private ProviderCredentials google = new ProviderCredentials();
    private ProviderCredentials facebook = new ProviderCredentials();
    private ProviderCredentials x = new ProviderCredentials();
    private ProviderCredentials microsoft = new ProviderCredentials();

    public ProviderCredentials credentialsFor(OAuthProvider provider) {
        return switch (provider) {
            case GOOGLE -> google;
            case FACEBOOK -> facebook;
            case X -> x;
            case MICROSOFT -> microsoft;
        };
    }

    @Data
    public static class ProviderCredentials {
        private String clientId = "";
        private String clientSecret = "";

        public boolean isConfigured() {
            return clientId != null && !clientId.isBlank()
                    && clientSecret != null && !clientSecret.isBlank();
        }
    }
}
