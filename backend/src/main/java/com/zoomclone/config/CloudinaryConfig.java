package com.zoomclone.config;

import com.cloudinary.Cloudinary;
import com.cloudinary.utils.ObjectUtils;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnExpression;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Configures the Cloudinary SDK client only when cloud-name, api-key, and api-secret are present.
 */
@Configuration
public class CloudinaryConfig {

    @Bean
    @ConditionalOnExpression(
            "!'${app.cloudinary.cloud-name:}'.trim().isEmpty() "
                    + "&& !'${app.cloudinary.api-key:}'.trim().isEmpty() "
                    + "&& !'${app.cloudinary.api-secret:}'.trim().isEmpty()"
    )
    public Cloudinary cloudinary(
            @Value("${app.cloudinary.cloud-name}") String cloudName,
            @Value("${app.cloudinary.api-key}") String apiKey,
            @Value("${app.cloudinary.api-secret}") String apiSecret) {
        return new Cloudinary(ObjectUtils.asMap(
                "cloud_name", cloudName.trim(),
                "api_key", apiKey.trim(),
                "api_secret", apiSecret.trim(),
                "secure", true
        ));
    }
}
