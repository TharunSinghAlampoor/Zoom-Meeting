package com.zoomclone.service;

import com.cloudinary.Cloudinary;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Uploads and deletes meeting recordings in Cloudinary when credentials are configured.
 */
@Service
@Slf4j
public class CloudinaryService {

    private final Cloudinary cloudinary;
    private final String cloudName;
    private final String apiKey;
    private final String apiSecret;

    @Autowired
    public CloudinaryService(
            ObjectProvider<Cloudinary> cloudinaryProvider,
            @Value("${app.cloudinary.cloud-name:}") String cloudName,
            @Value("${app.cloudinary.api-key:}") String apiKey,
            @Value("${app.cloudinary.api-secret:}") String apiSecret) {
        this(
                cloudinaryProvider != null ? cloudinaryProvider.getIfAvailable() : null,
                cloudName,
                apiKey,
                apiSecret);
    }

    public CloudinaryService(
            Cloudinary cloudinary,
            String cloudName,
            String apiKey,
            String apiSecret) {
        this.cloudinary = cloudinary;
        this.cloudName = trim(cloudName);
        this.apiKey = trim(apiKey);
        this.apiSecret = trim(apiSecret);
    }

    public boolean isConfigured() {
        return cloudinary != null
                && isNonBlank(cloudName)
                && isNonBlank(apiKey)
                && isNonBlank(apiSecret);
    }

    public UploadResult uploadRecording(MultipartFile file, String meetingCode) {
        if (!isConfigured()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Recording storage not configured");
        }
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Recording file must not be empty");
        }

        String safeMeetingCode = sanitizeFolderSegment(meetingCode);
        if (!isNonBlank(safeMeetingCode)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid meeting code for recording folder");
        }

        Map<String, Object> options = new LinkedHashMap<>();
        options.put("resource_type", "video");
        options.put("folder", "sabha-meeting/" + safeMeetingCode);

        try {
            @SuppressWarnings("unchecked")
            Map<String, Object> result = cloudinary.uploader().upload(file.getBytes(), options);
            String secureUrl = result != null && result.get("secure_url") != null
                    ? String.valueOf(result.get("secure_url"))
                    : (result != null && result.get("url") != null ? String.valueOf(result.get("url")) : "");
            String publicId = result != null && result.get("public_id") != null
                    ? String.valueOf(result.get("public_id"))
                    : "";
            if (!isNonBlank(secureUrl)) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Cloudinary did not return a secure recording URL");
            }
            log.info("Uploaded recording for meeting {} to Cloudinary (publicId={})", meetingCode, publicId);
            return new UploadResult(secureUrl, publicId, file.getSize());
        } catch (ResponseStatusException ex) {
            throw ex;
        } catch (IOException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Failed to upload recording to Cloudinary", ex);
        } catch (RuntimeException ex) {
            String msg = ex.getMessage() != null ? ex.getMessage() : "Cloudinary upload failed";
            HttpStatus status = msg.toLowerCase().contains("unsupported") || msg.toLowerCase().contains("invalid")
                    ? HttpStatus.BAD_REQUEST
                    : HttpStatus.BAD_GATEWAY;
            throw new ResponseStatusException(status, msg, ex);
        }
    }

    public void deleteRecording(String publicId) {
        if (!isConfigured() || !isNonBlank(publicId)) {
            return;
        }
        try {
            cloudinary.uploader().destroy(publicId, Map.of("resource_type", "video"));
        } catch (IOException | RuntimeException ex) {
            log.warn("Unable to delete Cloudinary recording {}: {}", publicId, ex.getMessage());
        }
    }

    private static String trim(String value) {
        return value != null ? value.trim() : "";
    }

    private static boolean isNonBlank(String value) {
        return value != null && !value.isBlank();
    }

    private static String sanitizeFolderSegment(String value) {
        return trim(value).replaceAll("[^A-Za-z0-9_-]", "");
    }

    public record UploadResult(String secureUrl, String publicId, long sizeBytes) {
    }
}
