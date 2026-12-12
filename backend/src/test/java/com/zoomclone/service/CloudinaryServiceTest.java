package com.zoomclone.service;

import com.cloudinary.Cloudinary;
import com.cloudinary.Uploader;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class CloudinaryServiceTest {

    @Mock
    private Cloudinary cloudinary;

    @Mock
    private Uploader uploader;

    @Test
    @SuppressWarnings("unchecked")
    void uploadRecording_returnsSecureUrlAndPublicIdAndDeletesCleanly() throws Exception {
        when(cloudinary.uploader()).thenReturn(uploader);
        when(uploader.upload(any(byte[].class), any(Map.class))).thenReturn(Map.of(
                "secure_url", "https://res.cloudinary.com/demo/video/upload/v1/sabha-meeting/123-456-7890/clip.webm",
                "public_id", "sabha-meeting/123-456-7890/clip"
        ));

        CloudinaryService service = new CloudinaryService(cloudinary, "demo-cloud", "api-key", "api-secret");
        assertTrue(service.isConfigured());

        byte[] payload = "webm-video-bytes".getBytes(StandardCharsets.UTF_8);
        MockMultipartFile file = new MockMultipartFile("file", "clip.webm", "video/webm", payload);

        CloudinaryService.UploadResult result = service.uploadRecording(file, "123-456-7890");

        assertEquals(
                "https://res.cloudinary.com/demo/video/upload/v1/sabha-meeting/123-456-7890/clip.webm",
                result.secureUrl());
        assertEquals("sabha-meeting/123-456-7890/clip", result.publicId());
        assertEquals(payload.length, result.sizeBytes());

        ArgumentCaptor<Map<String, Object>> optsCaptor = ArgumentCaptor.forClass(Map.class);
        verify(uploader).upload(any(byte[].class), optsCaptor.capture());
        assertEquals("video", optsCaptor.getValue().get("resource_type"));
        assertEquals("sabha-meeting/123-456-7890", optsCaptor.getValue().get("folder"));

        service.deleteRecording(result.publicId());
        verify(uploader).destroy(eq("sabha-meeting/123-456-7890/clip"), eq(Map.of("resource_type", "video")));
    }

    @Test
    void uploadRecording_throws503WhenUnconfigured() {
        CloudinaryService unconfigured = new CloudinaryService((Cloudinary) null, "", "", "");
        assertFalse(unconfigured.isConfigured());

        MockMultipartFile file = new MockMultipartFile("file", "clip.webm", "video/webm", new byte[] {1, 2, 3});
        ResponseStatusException ex = assertThrows(
                ResponseStatusException.class,
                () -> unconfigured.uploadRecording(file, "123-456-7890"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, ex.getStatusCode());
        assertEquals("Recording storage not configured", ex.getReason());
    }

    @Test
    void uploadRecording_mapsCloudinaryValidationRuntimeErrorToBadRequest() throws Exception {
        when(cloudinary.uploader()).thenReturn(uploader);
        when(uploader.upload(any(byte[].class), any(Map.class)))
                .thenThrow(new RuntimeException("Unsupported video format or file"));

        CloudinaryService service = new CloudinaryService(cloudinary, "demo-cloud", "api-key", "api-secret");
        MockMultipartFile file = new MockMultipartFile("file", "bad.mp4", "video/mp4", new byte[] {1, 2, 3});

        ResponseStatusException ex = assertThrows(
                ResponseStatusException.class,
                () -> service.uploadRecording(file, "123-456-7890"));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        assertEquals("Unsupported video format or file", ex.getReason());
    }
}
