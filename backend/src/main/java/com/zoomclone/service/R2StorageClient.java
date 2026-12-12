package com.zoomclone.service;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import software.amazon.awssdk.services.s3.presigner.model.GetObjectPresignRequest;

import java.net.URI;
import java.time.Duration;

/**
 * Cloudflare R2 (S3-compatible) client wrapper providing object URLs, 1-hour presigned GET links, and deletion.
 */
@Service
public class R2StorageClient {

    private final String endpoint;
    private final String accessKeyId;
    private final String secretAccessKey;
    private final String bucket;
    private final String region;
    private final String publicUrl;
    private final S3Client s3Client;
    private final S3Presigner s3Presigner;

    @Autowired
    public R2StorageClient(
            @Value("${app.recording.r2.endpoint:}") String endpoint,
            @Value("${app.recording.r2.access-key-id:}") String accessKeyId,
            @Value("${app.recording.r2.secret-access-key:}") String secretAccessKey,
            @Value("${app.recording.r2.bucket:}") String bucket,
            @Value("${app.recording.r2.region:auto}") String region,
            @Value("${app.recording.r2.public-url:}") String publicUrl) {
        this.endpoint = trim(endpoint);
        this.accessKeyId = trim(accessKeyId);
        this.secretAccessKey = trim(secretAccessKey);
        this.bucket = trim(bucket);
        this.region = isNonBlank(region) ? region.trim() : "auto";
        this.publicUrl = trim(publicUrl);

        if (isConfigured()) {
            StaticCredentialsProvider creds = StaticCredentialsProvider.create(
                    AwsBasicCredentials.create(this.accessKeyId, this.secretAccessKey));
            URI endpointUri = URI.create(this.endpoint);
            S3Configuration pathStyle = S3Configuration.builder()
                    .pathStyleAccessEnabled(true)
                    .build();

            this.s3Client = S3Client.builder()
                    .endpointOverride(endpointUri)
                    .region(Region.of(this.region))
                    .credentialsProvider(creds)
                    .serviceConfiguration(pathStyle)
                    .build();

            this.s3Presigner = S3Presigner.builder()
                    .endpointOverride(endpointUri)
                    .region(Region.of(this.region))
                    .credentialsProvider(creds)
                    .serviceConfiguration(pathStyle)
                    .build();
        } else {
            this.s3Client = null;
            this.s3Presigner = null;
        }
    }

    R2StorageClient(
            String endpoint,
            String accessKeyId,
            String secretAccessKey,
            String bucket,
            String region,
            String publicUrl,
            S3Client s3Client,
            S3Presigner s3Presigner) {
        this.endpoint = trim(endpoint);
        this.accessKeyId = trim(accessKeyId);
        this.secretAccessKey = trim(secretAccessKey);
        this.bucket = trim(bucket);
        this.region = isNonBlank(region) ? region.trim() : "auto";
        this.publicUrl = trim(publicUrl);
        this.s3Client = s3Client;
        this.s3Presigner = s3Presigner;
    }

    public boolean isConfigured() {
        return isNonBlank(endpoint) && isNonBlank(accessKeyId)
                && isNonBlank(secretAccessKey) && isNonBlank(bucket);
    }

    public String getEndpoint() {
        return endpoint;
    }

    public String getAccessKeyId() {
        return accessKeyId;
    }

    public String getSecretAccessKey() {
        return secretAccessKey;
    }

    public String getBucket() {
        return bucket;
    }

    public String getRegion() {
        return region;
    }

    public String getPublicUrl() {
        return publicUrl;
    }

    public String buildObjectUrl(String objectKey) {
        if (isNonBlank(publicUrl)) {
            return stripTrailingSlash(publicUrl) + "/" + objectKey;
        }
        return stripTrailingSlash(endpoint) + "/" + bucket + "/" + objectKey;
    }

    public String generatePresignedGetUrl(String objectKey, Duration ttl, boolean attachment, String filename) {
        if (s3Presigner == null) {
            throw new IllegalStateException("R2 storage presigner is not configured");
        }
        GetObjectRequest.Builder getReq = GetObjectRequest.builder()
                .bucket(bucket)
                .key(objectKey);
        if (attachment && isNonBlank(filename)) {
            String safeFilename = filename.replaceAll("[^A-Za-z0-9._-]", "_");
            getReq.responseContentDisposition("attachment; filename=\"" + safeFilename + "\"");
        }
        GetObjectPresignRequest presignRequest = GetObjectPresignRequest.builder()
                .signatureDuration(ttl)
                .getObjectRequest(getReq.build())
                .build();
        return s3Presigner.presignGetObject(presignRequest).url().toExternalForm();
    }

    public void deleteObject(String objectKey) {
        if (s3Client == null || !isNonBlank(objectKey)) {
            return;
        }
        s3Client.deleteObject(DeleteObjectRequest.builder()
                .bucket(bucket)
                .key(objectKey)
                .build());
    }

    private static String trim(String value) {
        return value != null ? value.trim() : "";
    }

    private static String stripTrailingSlash(String value) {
        return value.replaceAll("/+$", "");
    }

    private static boolean isNonBlank(String value) {
        return value != null && !value.isBlank();
    }
}
