package com.zoomclone.controller;

import com.zoomclone.dto.PresignedUrlResponse;
import com.zoomclone.dto.RecordingResponse;
import com.zoomclone.security.MeetingAccessHelper;
import com.zoomclone.security.SecurityUtils;
import com.zoomclone.service.RecordingService;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpRange;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.channels.SeekableByteChannel;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.List;

@RestController
@RequiredArgsConstructor
public class RecordingController {

    private final RecordingService recordingService;
    private final MeetingAccessHelper meetingAccessHelper;

    @Value("${app.recording.public-base-url:}")
    private String publicBaseUrl;

    @PostMapping({
            "/api/meetings/{code}/recordings/start",
            "/api/meetings/{code}/recording/start"
    })
    public ResponseEntity<RecordingResponse> startRecording(
            @PathVariable String code,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader) {
        MeetingAccessHelper.CallerContext host = meetingAccessHelper.requireHostCaller(code, authentication, authHeader);
        return ResponseEntity.ok(recordingService.startRecording(host));
    }

    @PostMapping(
            value = {
                    "/api/meetings/{code}/recordings/stop",
                    "/api/meetings/{code}/recording/stop"
            },
            consumes = { MediaType.MULTIPART_FORM_DATA_VALUE, MediaType.APPLICATION_JSON_VALUE, MediaType.ALL_VALUE }
    )
    public ResponseEntity<RecordingResponse> stopRecording(
            @PathVariable String code,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader,
            @RequestParam(value = "file", required = false) MultipartFile file,
            @RequestParam(value = "subtitleVtt", required = false) String subtitleVtt) {
        MeetingAccessHelper.CallerContext host = meetingAccessHelper.requireHostCaller(code, authentication, authHeader);
        return ResponseEntity.ok(recordingService.stopRecording(host, file, subtitleVtt));
    }

    @PostMapping(
            value = {
                    "/api/meetings/{code}/recordings/upload",
                    "/api/meetings/{code}/recording/upload"
            },
            consumes = MediaType.MULTIPART_FORM_DATA_VALUE
    )
    public ResponseEntity<RecordingResponse> uploadRecording(
            @PathVariable String code,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader,
            @RequestParam("file") MultipartFile file,
            @RequestParam(value = "subtitleVtt", required = false) String subtitleVtt) {
        MeetingAccessHelper.CallerContext host = meetingAccessHelper.requireHostCaller(code, authentication, authHeader);
        return ResponseEntity.ok(recordingService.uploadRecording(host, file, subtitleVtt));
    }

    @GetMapping("/api/meetings/{code}/recordings")
    public ResponseEntity<List<RecordingResponse>> listMeetingRecordings(
            @PathVariable String code,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader) {
        MeetingAccessHelper.CallerContext host = meetingAccessHelper.requireHostCaller(code, authentication, authHeader);
        return ResponseEntity.ok(recordingService.listMeetingRecordings(host.meeting()));
    }

    @GetMapping({
            "/api/meetings/{code}/recordings/active",
            "/api/meetings/{code}/recording/active"
    })
    public ResponseEntity<RecordingResponse> getActiveRecording(
            @PathVariable String code,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader) {
        MeetingAccessHelper.CallerContext caller = meetingAccessHelper.requireAdmittedCaller(code, authentication, authHeader);
        return recordingService.getActiveRecording(caller.meeting())
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    @GetMapping("/api/recordings/mine")
    public ResponseEntity<List<RecordingResponse>> listMyRecordings(Authentication authentication) {
        Long userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(recordingService.listMyRecordings(userId));
    }

    @GetMapping("/api/recordings/{id}/presigned-url")
    public ResponseEntity<PresignedUrlResponse> getPresignedUrl(
            @PathVariable Long id,
            @RequestParam(value = "download", defaultValue = "false") boolean download,
            Authentication authentication) {
        Long userId = SecurityUtils.extractUserId(authentication);
        PresignedUrlResponse response = recordingService.generatePresignedUrl(id, userId, download);
        if (response != null
                && response.getUrl() != null
                && response.getUrl().startsWith("/api/")
                && (publicBaseUrl == null || publicBaseUrl.isBlank())) {
            String baseUrl = ServletUriComponentsBuilder
                    .fromCurrentContextPath()
                    .build()
                    .toUriString();
            if (baseUrl != null && !baseUrl.isBlank()) {
                response.setUrl(baseUrl.replaceAll("/+$", "") + response.getUrl());
            }
        }
        return ResponseEntity.ok(response);
    }

    @DeleteMapping("/api/recordings/{id}")
    public ResponseEntity<Void> deleteRecording(
            @PathVariable Long id,
            Authentication authentication) {
        Long userId = SecurityUtils.extractUserId(authentication);
        recordingService.deleteRecording(id, userId);
        return ResponseEntity.noContent().build();
    }

    private static final long MAX_STREAM_CHUNK_BYTES = 1024L * 1024L;
    private static final java.util.Set<String> SAFE_MEDIA_MIME_TYPES = java.util.Set.of(
            "video/webm",
            "video/mp4",
            "video/ogg",
            "video/x-matroska",
            "audio/webm",
            "audio/mp4",
            "audio/ogg",
            "audio/mpeg");

    @GetMapping("/api/recordings/{id}/media")
    public ResponseEntity<Resource> streamRecording(
            @PathVariable Long id,
            @RequestParam(value = "download", defaultValue = "false") boolean download,
            @RequestParam(value = "token", required = false) String token,
            Authentication authentication,
            @RequestHeader HttpHeaders requestHeaders) throws IOException {
        String authHeader = requestHeaders.getFirst(HttpHeaders.AUTHORIZATION);
        Long userId = meetingAccessHelper.resolveOptionalUserIdFromHeaderOrQuery(authentication, authHeader, token, id);
        RecordingService.MediaDownload media = recordingService.loadMedia(id, userId);

        String baseMime = media.mimeType() != null ? media.mimeType().split(";")[0].trim().toLowerCase(java.util.Locale.ROOT) : "video/webm";
        boolean allowedMime = SAFE_MEDIA_MIME_TYPES.contains(baseMime);
        MediaType contentType;
        try {
            contentType = allowedMime ? MediaType.parseMediaType(baseMime) : MediaType.APPLICATION_OCTET_STREAM;
        } catch (IllegalArgumentException ex) {
            contentType = MediaType.APPLICATION_OCTET_STREAM;
            allowedMime = false;
        }

        String rawName = media.filename() != null ? media.filename() : ("sabha-meeting-" + id + ".webm");
        String safeFilename = rawName.replaceAll("[^A-Za-z0-9._-]", "_");
        boolean forceAttachment = download || !allowedMime;
        ContentDisposition disposition = forceAttachment
                ? ContentDisposition.attachment().filename(safeFilename).build()
                : ContentDisposition.inline().filename(safeFilename).build();

        long contentLength = media.resource().contentLength();
        List<HttpRange> ranges = requestHeaders.getRange();
        if (!forceAttachment && ranges != null && !ranges.isEmpty()) {
            if (contentLength <= 0) {
                return ResponseEntity.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                        .header(HttpHeaders.CONTENT_RANGE, "bytes */0")
                        .build();
            }
            HttpRange range = ranges.get(0);
            long start = range.getRangeStart(contentLength);
            long end = range.getRangeEnd(contentLength);
            if (start < 0 || start >= contentLength || end < start) {
                return ResponseEntity.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                        .header(HttpHeaders.CONTENT_RANGE, "bytes */" + contentLength)
                        .build();
            }
            int chunkLength = (int) Math.min(MAX_STREAM_CHUNK_BYTES, end - start + 1);
            byte[] slice = readSlice(media.resource(), start, chunkLength);
            if (slice.length == 0) {
                return ResponseEntity.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                        .header(HttpHeaders.CONTENT_RANGE, "bytes */" + contentLength)
                        .build();
            }
            long chunkEnd = start + slice.length - 1;
            return ResponseEntity.status(HttpStatus.PARTIAL_CONTENT)
                    .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                    .header(HttpHeaders.ACCEPT_RANGES, "bytes")
                    .header(HttpHeaders.CONTENT_RANGE, "bytes " + start + "-" + chunkEnd + "/" + contentLength)
                    .header("X-Content-Type-Options", "nosniff")
                    .header("Referrer-Policy", "no-referrer")
                    .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                    .header("Content-Security-Policy", "sandbox; default-src 'none'; media-src 'self'")
                    .contentLength(slice.length)
                    .contentType(contentType)
                    .body(new ByteArrayResource(slice));
        }

        ResponseEntity.BodyBuilder okBuilder = ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .header(HttpHeaders.ACCEPT_RANGES, "bytes")
                .header("X-Content-Type-Options", "nosniff")
                .header("Referrer-Policy", "no-referrer")
                .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                .header("Content-Security-Policy", "sandbox; default-src 'none'; media-src 'self'")
                .contentType(contentType);
        if (contentLength >= 0) {
            okBuilder.contentLength(contentLength);
        }
        return okBuilder.body(media.resource());
    }

    private static byte[] readSlice(Resource resource, long start, int chunkLength) throws IOException {
        if (resource.isFile()) {
            try (SeekableByteChannel channel = Files.newByteChannel(resource.getFile().toPath())) {
                channel.position(start);
                byte[] buffer = new byte[chunkLength];
                ByteBuffer bb = ByteBuffer.wrap(buffer);
                while (bb.hasRemaining()) {
                    if (channel.read(bb) < 0) {
                        break;
                    }
                }
                int readTotal = bb.position();
                return readTotal < chunkLength ? Arrays.copyOf(buffer, readTotal) : buffer;
            }
        }
        byte[] slice = new byte[chunkLength];
        try (InputStream in = resource.getInputStream()) {
            in.skipNBytes(start);
            int offset = 0;
            while (offset < chunkLength) {
                int read = in.read(slice, offset, chunkLength - offset);
                if (read < 0) {
                    break;
                }
                offset += read;
            }
            return offset < chunkLength ? Arrays.copyOf(slice, offset) : slice;
        }
    }
}
