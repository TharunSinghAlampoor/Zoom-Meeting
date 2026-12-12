package com.zoomclone.service;

import com.google.protobuf.util.JsonFormat;
import com.zoomclone.dto.PresignedUrlResponse;
import com.zoomclone.dto.RecordingResponse;
import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.Recording;
import com.zoomclone.entity.User;
import com.zoomclone.repository.MeetingRepository;
import com.zoomclone.repository.RecordingRepository;
import com.zoomclone.repository.UserRepository;
import com.zoomclone.security.JwtUtil;
import com.zoomclone.security.MeetingAccessHelper;
import io.livekit.server.EgressServiceClient;
import io.livekit.server.WebhookReceiver;
import livekit.LivekitEgress;
import livekit.LivekitWebhook;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import retrofit2.Response;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Coordinates meeting recordings across LiveKit Composite Egress (MP4 to Cloudflare R2),
 * LiveKit webhook lifecycle completion/failure updates, 1-hour presigned R2 URLs,
 * and local WebM upload/playback fallback when cloud egress is unconfigured.
 */
@Service
@Slf4j
public class RecordingService {

    private static final Duration PRESIGNED_URL_TTL = Duration.ofHours(1);

    private final RecordingRepository recordingRepository;
    private final RoomEventPublisher signalingService;
    private final R2StorageClient r2StorageClient;
    private final Path storageRoot;
    private final String publicBaseUrl;
    private final boolean ffmpegEnabled;
    private final String livekitWebhookSecret;
    private final EgressServiceClient egressClient;
    private final WebhookReceiver webhookReceiver;

    @Autowired(required = false)
    private EmailService emailService;

    @Autowired(required = false)
    private CloudinaryService cloudinaryService;

    @Autowired(required = false)
    private MeetingRepository meetingRepository;

    @Autowired(required = false)
    private JwtUtil jwtUtil;

    @Autowired(required = false)
    private UserRepository userRepository;

    private static final long MAX_UPLOAD_BYTES = 250L * 1024L * 1024L;
    private static final java.util.Set<String> ALLOWED_MEDIA_MIME_TYPES = java.util.Set.of(
            "video/webm",
            "video/mp4",
            "video/ogg",
            "video/x-matroska",
            "audio/webm",
            "audio/mp4",
            "audio/ogg",
            "audio/mpeg");
    private static final java.util.Set<String> ALLOWED_MEDIA_EXTENSIONS = java.util.Set.of(
            ".webm", ".mp4", ".m4a", ".ogg", ".mkv");

    @Autowired
    public RecordingService(
            RecordingRepository recordingRepository,
            RoomEventPublisher signalingService,
            R2StorageClient r2StorageClient,
            ObjectProvider<EgressServiceClient> customEgressClientProvider,
            ObjectProvider<WebhookReceiver> customWebhookReceiverProvider,
            @Value("${app.recording.storage-dir:./recordings}") String storageDir,
            @Value("${app.recording.public-base-url:}") String publicBaseUrl,
            @Value("${app.recording.ffmpeg-enabled:false}") boolean ffmpegEnabled,
            @Value("${app.livekit.url:}") String livekitUrl,
            @Value("${app.livekit.api-key:}") String livekitKey,
            @Value("${app.livekit.api-secret:}") String livekitSecret,
            @Value("${app.livekit.webhook-secret:}") String livekitWebhookSecret) {
        this(
                recordingRepository,
                signalingService,
                r2StorageClient,
                storageDir,
                publicBaseUrl,
                ffmpegEnabled,
                livekitUrl,
                livekitKey,
                livekitSecret,
                livekitWebhookSecret,
                resolveEgressClient(customEgressClientProvider, r2StorageClient, livekitUrl, livekitKey, livekitSecret),
                resolveWebhookReceiver(customWebhookReceiverProvider, livekitKey, livekitSecret, livekitWebhookSecret));
    }

    RecordingService(
            RecordingRepository recordingRepository,
            RoomEventPublisher signalingService,
            R2StorageClient r2StorageClient,
            String storageDir,
            String publicBaseUrl,
            boolean ffmpegEnabled,
            String livekitUrl,
            String livekitKey,
            String livekitSecret,
            String livekitWebhookSecret,
            EgressServiceClient egressClient,
            WebhookReceiver webhookReceiver) {
        this.recordingRepository = recordingRepository;
        this.signalingService = signalingService;
        this.r2StorageClient = r2StorageClient;
        Path resolvedStorageRoot = Paths.get(storageDir).toAbsolutePath().normalize();
        if ("./recordings".equals(trim(storageDir))
                && !Files.exists(resolvedStorageRoot)
                && Files.isDirectory(Paths.get("backend", "recordings"))) {
            resolvedStorageRoot = Paths.get("backend", "recordings").toAbsolutePath().normalize();
        }
        this.storageRoot = resolvedStorageRoot;
        this.publicBaseUrl = trim(publicBaseUrl).replaceAll("/+$", "");
        this.ffmpegEnabled = ffmpegEnabled;
        this.livekitWebhookSecret = trim(livekitWebhookSecret);
        this.egressClient = egressClient;
        this.webhookReceiver = webhookReceiver;
    }

    private static EgressServiceClient resolveEgressClient(
            ObjectProvider<EgressServiceClient> customProvider,
            R2StorageClient r2,
            String livekitUrl,
            String livekitKey,
            String livekitSecret) {
        EgressServiceClient custom = customProvider != null ? customProvider.getIfAvailable() : null;
        if (custom != null) {
            return custom;
        }
        if (isNonBlank(livekitUrl) && isNonBlank(livekitKey) && isNonBlank(livekitSecret)
                && r2 != null && r2.isConfigured()) {
            return EgressServiceClient.createClient(
                    LiveKitService.toHttpHost(livekitUrl.trim()),
                    livekitKey.trim(),
                    livekitSecret.trim());
        }
        return null;
    }

    private static WebhookReceiver resolveWebhookReceiver(
            ObjectProvider<WebhookReceiver> customProvider,
            String livekitKey,
            String livekitSecret,
            String webhookSecret) {
        WebhookReceiver custom = customProvider != null ? customProvider.getIfAvailable() : null;
        if (custom != null) {
            return custom;
        }
        String effectiveSecret = isNonBlank(webhookSecret) ? webhookSecret.trim() : trim(livekitSecret);
        if (isNonBlank(livekitKey) && isNonBlank(effectiveSecret)) {
            return new WebhookReceiver(livekitKey.trim(), effectiveSecret);
        }
        return null;
    }

    @Transactional
    public RecordingResponse startRecording(MeetingAccessHelper.CallerContext host) {
        if (!host.isHost()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the meeting host can start recording");
        }
        Meeting meeting = host.meeting();
        if (meeting.getStatus() == Meeting.Status.ENDED) {
            throw new ResponseStatusException(HttpStatus.GONE, "Cannot record an ended meeting");
        }
        if (meeting.getStatus() != Meeting.Status.ACTIVE) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Meeting must be ACTIVE before recording starts");
        }

        Optional<Recording> existing = recordingRepository.findFirstByMeetingIdAndStatusOrderByStartedAtDesc(
                meeting.getId(), Recording.Status.RECORDING);
        if (existing.isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Recording is already active for this meeting");
        }

        User owner = host.participant() != null && host.participant().getUser() != null
                ? host.participant().getUser()
                : meeting.getHost();

        Instant startedAt = Instant.now();
        Recording recording = Recording.builder()
                .meeting(meeting)
                .recordedBy(owner)
                .title(meeting.getTitle() + " Recording")
                .fileUrl("")
                .startedAt(startedAt)
                .status(Recording.Status.RECORDING)
                .build();

        if (isCloudEgressReady()) {
            startLiveKitCloudEgress(meeting.getMeetingCode(), startedAt, recording);
        } else if (cloudinaryService != null && cloudinaryService.isConfigured()) {
            recording.setStorageKey(meeting.getMeetingCode() + "-" + UUID.randomUUID() + ".webm");
            recording.setMimeType("video/webm");
            recording.setMode("CLOUDINARY");
            recording.setFileUrl("");
        } else {
            recording.setStorageKey(meeting.getMeetingCode() + "-" + UUID.randomUUID() + ".webm");
            recording.setMimeType("video/webm");
            recording.setMode(ffmpegEnabled ? "FFMPEG" : "LOCAL");
        }

        Recording saved = recordingRepository.save(recording);
        if (!"LIVEKIT_EGRESS".equals(saved.getMode())
                && !"CLOUDINARY".equals(saved.getMode())
                && (saved.getFileUrl() == null || saved.getFileUrl().isBlank())) {
            saved.setFileUrl("/api/recordings/" + saved.getId() + "/media");
            saved = recordingRepository.save(saved);
        }

        RecordingResponse response = RecordingResponse.from(saved);
        signalingService.broadcastRoomEvent(
                meeting.getMeetingCode(),
                "RECORDING_STARTED",
                host.participantId(),
                host.participant() != null ? host.participant().getDisplayName() : "Host",
                response);
        return response;
    }

    @Transactional
    public RecordingResponse stopRecording(
            MeetingAccessHelper.CallerContext host,
            MultipartFile mediaFile) {
        return stopRecording(host, mediaFile, null);
    }

    @Transactional
    public RecordingResponse stopRecording(
            MeetingAccessHelper.CallerContext host,
            MultipartFile mediaFile,
            String subtitleVtt) {
        if (!host.isHost()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the meeting host can stop recording");
        }
        Meeting meeting = host.meeting();
        Recording recording = recordingRepository.findFirstByMeetingIdAndStatusOrderByStartedAtDesc(
                        meeting.getId(), Recording.Status.RECORDING)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "No active recording found"));

        Instant now = Instant.now();
        recording.setEndedAt(now);
        recording.setDurationSeconds((int) Math.max(1, Duration.between(recording.getStartedAt(), now).getSeconds()));

        boolean awaitingAsyncWebhook = false;
        if (egressClient != null && isNonBlank(recording.getEgressId())) {
            try {
                Response<LivekitEgress.EgressInfo> resp = egressClient.stopEgress(recording.getEgressId()).execute();
                if (!resp.isSuccessful()) {
                    log.warn("LiveKit stopEgress returned HTTP {}", resp.code());
                } else if (resp.body() != null) {
                    applyEgressInfoMetadata(recording, resp.body(), now);
                    if (resp.body().getStatus() == LivekitEgress.EgressStatus.EGRESS_ENDING) {
                        awaitingAsyncWebhook = true;
                    }
                }
            } catch (IOException ex) {
                log.warn("Unable to stop LiveKit Egress {}: {}", recording.getEgressId(), ex.getMessage());
            }

            if (!isNonBlank(recording.getFileUrl()) && r2StorageClient != null && r2StorageClient.isConfigured()
                    && isNonBlank(recording.getStorageKey())) {
                recording.setFileUrl(r2StorageClient.buildObjectUrl(recording.getStorageKey()));
            }
        }

        if (mediaFile != null && !mediaFile.isEmpty()) {
            validateUploadedMedia(mediaFile);
            if (cloudinaryService != null && cloudinaryService.isConfigured()) {
                storeCloudinaryMedia(recording, meeting.getMeetingCode(), mediaFile);
            } else {
                storeUploadedMedia(recording, mediaFile);
            }
            awaitingAsyncWebhook = false;
        }

        if (isNonBlank(subtitleVtt)) {
            recording.setSubtitleVtt(sanitizeSubtitleVtt(subtitleVtt));
        }

        recording.setStatus(awaitingAsyncWebhook ? Recording.Status.PROCESSING : Recording.Status.COMPLETED);
        recording.setErrorMessage(null);
        if (!isNonBlank(recording.getFileUrl())
                && !"LIVEKIT_EGRESS".equals(recording.getMode())
                && !"CLOUDINARY".equals(recording.getMode())) {
            recording.setFileUrl("/api/recordings/" + recording.getId() + "/media");
        }
        Recording saved = recordingRepository.save(recording);
        RecordingResponse response = RecordingResponse.from(saved);

        if (!awaitingAsyncWebhook) {
            signalingService.broadcastRoomEvent(
                    meeting.getMeetingCode(),
                    "RECORDING_STOPPED",
                    host.participantId(),
                    host.participant() != null ? host.participant().getDisplayName() : "Host",
                    response);
        } else {
            log.info("LiveKit egress {} is finalizing async upload; awaiting webhook egress_ended",
                    recording.getEgressId());
        }
        return response;
    }

    @Transactional
    public RecordingResponse uploadRecording(
            MeetingAccessHelper.CallerContext host,
            MultipartFile mediaFile) {
        return uploadRecording(host, mediaFile, null);
    }

    @Transactional
    public RecordingResponse uploadRecording(
            MeetingAccessHelper.CallerContext host,
            MultipartFile mediaFile,
            String subtitleVtt) {
        if (!host.isHost()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the meeting host can upload recording");
        }
        if (mediaFile == null || mediaFile.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Recording file is required");
        }
        validateUploadedMedia(mediaFile);
        Meeting meeting = host.meeting();
        Recording recording = recordingRepository.findFirstByMeetingIdAndStatusOrderByStartedAtDesc(
                        meeting.getId(), Recording.Status.RECORDING)
                .orElseGet(() -> {
                    User owner = host.participant() != null && host.participant().getUser() != null
                            ? host.participant().getUser()
                            : meeting.getHost();
                    return recordingRepository.save(Recording.builder()
                            .meeting(meeting)
                            .recordedBy(owner)
                            .title(meeting.getTitle() + " Recording")
                            .fileUrl("")
                            .startedAt(Instant.now())
                            .status(Recording.Status.RECORDING)
                            .mode("LOCAL")
                            .build());
                });

        Instant now = Instant.now();
        recording.setEndedAt(now);
        recording.setDurationSeconds((int) Math.max(1, Duration.between(recording.getStartedAt(), now).getSeconds()));

        if (cloudinaryService != null && cloudinaryService.isConfigured()) {
            storeCloudinaryMedia(recording, meeting.getMeetingCode(), mediaFile);
        } else {
            storeUploadedMedia(recording, mediaFile);
            recording.setMode("LOCAL");
            recording.setFileUrl("/api/recordings/" + recording.getId() + "/media");
        }
        if (isNonBlank(subtitleVtt)) {
            recording.setSubtitleVtt(sanitizeSubtitleVtt(subtitleVtt));
        }
        recording.setStatus(Recording.Status.COMPLETED);
        recording.setErrorMessage(null);

        Recording saved = recordingRepository.save(recording);
        RecordingResponse response = RecordingResponse.from(saved);
        signalingService.broadcastRoomEvent(
                meeting.getMeetingCode(),
                "RECORDING_STOPPED",
                host.participantId(),
                host.participant() != null ? host.participant().getDisplayName() : "Host",
                response);
        return response;
    }

    @Transactional(readOnly = true)
    public List<RecordingResponse> listMyRecordings(Long userId) {
        return recordingRepository.findAllForUser(userId).stream()
                .map(RecordingResponse::from)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<RecordingResponse> listMeetingRecordings(Meeting meeting) {
        return recordingRepository.findByMeetingIdOrderByStartedAtDescIdDesc(meeting.getId()).stream()
                .map(RecordingResponse::from)
                .toList();
    }

    @Transactional(readOnly = true)
    public Optional<RecordingResponse> getActiveRecording(Meeting meeting) {
        return recordingRepository.findFirstByMeetingIdAndStatusOrderByStartedAtDesc(
                        meeting.getId(), Recording.Status.RECORDING)
                .map(RecordingResponse::from);
    }

    @Transactional(readOnly = true)
    public PresignedUrlResponse generatePresignedUrl(Long recordingId, Long requesterUserId, boolean download) {
        Recording recording = requireOwnedRecording(recordingId, requesterUserId);

        if (recording.getStatus() == Recording.Status.RECORDING
                || recording.getStatus() == Recording.Status.PROCESSING) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Recording is still being finalized");
        }
        if (recording.getStatus() == Recording.Status.FAILED) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Recording failed and has no playable media");
        }

        if ("LIVEKIT_EGRESS".equals(recording.getMode())
                && r2StorageClient != null
                && r2StorageClient.isConfigured()
                && isNonBlank(recording.getStorageKey())) {
            String presigned = r2StorageClient.generatePresignedGetUrl(
                    recording.getStorageKey(),
                    PRESIGNED_URL_TTL,
                    download,
                    recording.getStorageKey());
            return PresignedUrlResponse.builder()
                    .recordingId(recording.getId())
                    .url(presigned)
                    .expiresInSeconds(PRESIGNED_URL_TTL.toSeconds())
                    .mimeType(isNonBlank(recording.getMimeType()) ? recording.getMimeType() : "video/mp4")
                    .storageKey(recording.getStorageKey())
                    .build();
        }

        if (isNonBlank(recording.getFileUrl())
                && (recording.getFileUrl().startsWith("https://") || recording.getFileUrl().startsWith("http://"))) {
            String cloudMime = inferSafeMimeType(recording.getMimeType(), recording.getFileUrl(), null, "video/webm");
            return PresignedUrlResponse.builder()
                    .recordingId(recording.getId())
                    .url(recording.getFileUrl())
                    .expiresInSeconds(PRESIGNED_URL_TTL.toSeconds())
                    .mimeType(cloudMime)
                    .storageKey(isNonBlank(recording.getPublicId()) ? recording.getPublicId() : recording.getStorageKey())
                    .build();
        }

        Path localFile = resolveExistingLocalRecordingPath(recording);
        String resolvedLocalMime = inferSafeMimeType(
                recording.getMimeType(),
                localFile.getFileName().toString(),
                localFile,
                "video/webm");

        String mediaPath = "/api/recordings/" + recording.getId() + "/media";
        StringBuilder query = new StringBuilder();
        if (download) {
            query.append("download=true");
        }
        if (jwtUtil != null) {
            String mediaToken = jwtUtil.generateMediaToken(requesterUserId, recording.getId(), PRESIGNED_URL_TTL);
            if (!query.isEmpty()) {
                query.append('&');
            }
            query.append("token=").append(mediaToken);
        }
        String fullPath = query.isEmpty() ? mediaPath : mediaPath + "?" + query;
        String url = isNonBlank(publicBaseUrl) ? publicBaseUrl + fullPath : fullPath;
        return PresignedUrlResponse.builder()
                .recordingId(recording.getId())
                .url(url)
                .expiresInSeconds(PRESIGNED_URL_TTL.toSeconds())
                .mimeType(resolvedLocalMime)
                .storageKey(recording.getStorageKey())
                .build();
    }

    @Transactional
    public void deleteRecording(Long recordingId, Long requesterUserId) {
        Recording recording = requireOwnedRecording(recordingId, requesterUserId);

        if ("CLOUDINARY".equals(recording.getMode())
                && cloudinaryService != null
                && cloudinaryService.isConfigured()
                && isNonBlank(recording.getPublicId())) {
            cloudinaryService.deleteRecording(recording.getPublicId());
        } else if ("LIVEKIT_EGRESS".equals(recording.getMode())
                && r2StorageClient != null
                && r2StorageClient.isConfigured()
                && isNonBlank(recording.getStorageKey())) {
            try {
                r2StorageClient.deleteObject(recording.getStorageKey());
            } catch (RuntimeException ex) {
                log.warn("Unable to delete R2 object {}: {}", recording.getStorageKey(), ex.getMessage());
            }
        } else if (isNonBlank(recording.getStorageKey())) {
            try {
                Path target = storageRoot.resolve(recording.getStorageKey()).normalize();
                if (target.startsWith(storageRoot)) {
                    Files.deleteIfExists(target);
                }
            } catch (IOException ex) {
                log.warn("Unable to delete local recording file {}: {}", recording.getStorageKey(), ex.getMessage());
            }
        }

        recordingRepository.delete(recording);
    }

    @Transactional
    public void handleLiveKitWebhook(String rawBody, String authorizationHeader) {
        if (webhookReceiver == null && !isNonBlank(livekitWebhookSecret)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "LiveKit webhook secret is not configured");
        }
        if (!isNonBlank(authorizationHeader)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Missing LiveKit webhook signature header");
        }

        String webhookToken = authorizationHeader.trim();
        if (webhookToken.regionMatches(true, 0, "Bearer ", 0, 7)) {
            webhookToken = webhookToken.substring(7).trim();
        }

        LivekitWebhook.WebhookEvent event = verifyAndParseWebhook(rawBody, webhookToken);
        if (event == null || !event.hasEgressInfo()) {
            return;
        }

        LivekitEgress.EgressInfo info = event.getEgressInfo();
        String egressId = info.getEgressId();
        if (!isNonBlank(egressId)) {
            return;
        }

        String eventName = event.getEvent() != null ? event.getEvent().trim().toLowerCase() : "";
        log.info("LiveKit webhook verified: event={} egressId={} status={}",
                eventName, egressId, info.getStatus());

        Optional<Recording> maybeRecording = recordingRepository.findByEgressId(egressId);
        if (maybeRecording.isEmpty()) {
            log.debug("Ignoring LiveKit egress webhook for untracked egressId {}", egressId);
            return;
        }

        Recording recording = maybeRecording.get();
        boolean failed = "egress_failed".equals(eventName)
                || info.getStatus() == LivekitEgress.EgressStatus.EGRESS_FAILED
                || info.getStatus() == LivekitEgress.EgressStatus.EGRESS_ABORTED;

        Instant now = Instant.now();
        if (failed) {
            recording.setStatus(Recording.Status.FAILED);
            recording.setEndedAt(now);
            recording.setErrorMessage(isNonBlank(info.getError()) ? info.getError() : "LiveKit egress failed");
            Recording saved = recordingRepository.save(recording);
            log.warn("Recording {} (egressId={}) marked FAILED via webhook: {}",
                    saved.getId(), egressId, saved.getErrorMessage());

            signalingService.broadcastRoomEvent(
                    recording.getMeeting().getMeetingCode(),
                    "RECORDING_FAILED",
                    null,
                    "System",
                    RecordingResponse.from(saved));
            return;
        }

        if ("egress_ended".equals(eventName)) {
            applyEgressInfoMetadata(recording, info, now);
            recording.setStatus(Recording.Status.COMPLETED);
            recording.setErrorMessage(null);
            if (recording.getEndedAt() == null) {
                recording.setEndedAt(now);
            }
            if (recording.getDurationSeconds() == null && recording.getStartedAt() != null) {
                recording.setDurationSeconds((int) Math.max(1, Duration.between(recording.getStartedAt(), recording.getEndedAt()).getSeconds()));
            }
            Recording saved = recordingRepository.save(recording);
            log.info("Recording {} (egressId={}) COMPLETED via webhook: fileUrl={} sizeBytes={}",
                    saved.getId(), egressId, saved.getFileUrl(), saved.getFileSizeBytes());
            Meeting endedMeeting = saved.getMeeting();
            if (endedMeeting != null
                    && endedMeeting.getStatus() == Meeting.Status.ENDED
                    && endedMeeting.getRecordingReadySentAt() == null
                    && emailService != null) {
                try {
                    if (emailService.sendRecordingReady(endedMeeting, saved)) {
                        endedMeeting.setRecordingReadySentAt(Instant.now());
                        if (meetingRepository != null) {
                            meetingRepository.save(endedMeeting);
                        }
                    }
                } catch (Exception ex) {
                    log.warn("Failed to send async webhook recording-ready email for {}: {}",
                            endedMeeting.getMeetingCode(), ex.getMessage());
                }
            }
            signalingService.broadcastRoomEvent(
                    recording.getMeeting().getMeetingCode(),
                    "RECORDING_STOPPED",
                    null,
                    "System",
                    RecordingResponse.from(saved));
        }
    }

    private LivekitWebhook.WebhookEvent verifyAndParseWebhook(String rawBody, String webhookToken) {
        if (isNonBlank(livekitWebhookSecret)
                && MessageDigest.isEqual(
                        webhookToken.getBytes(StandardCharsets.UTF_8),
                        livekitWebhookSecret.getBytes(StandardCharsets.UTF_8))) {
            try {
                LivekitWebhook.WebhookEvent.Builder builder = LivekitWebhook.WebhookEvent.newBuilder();
                JsonFormat.parser().ignoringUnknownFields().merge(rawBody != null ? rawBody : "", builder);
                return builder.build();
            } catch (Exception ex) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Malformed LiveKit webhook payload", ex);
            }
        }
        if (webhookReceiver == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid LiveKit webhook authorization");
        }
        try {
            return webhookReceiver.receive(rawBody, webhookToken);
        } catch (Exception ex) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid LiveKit webhook signature", ex);
        }
    }

    @Transactional(readOnly = true)
    public MediaDownload loadMedia(Long recordingId, Long requesterUserId) {
        Recording recording = requireOwnedRecording(recordingId, requesterUserId);

        if (recording.getStatus() == Recording.Status.RECORDING
                || recording.getStatus() == Recording.Status.PROCESSING) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Recording is still being finalized");
        }
        if (recording.getStatus() == Recording.Status.FAILED) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Recording failed and has no playable media");
        }

        Path target = resolveExistingLocalRecordingPath(recording);
        String mime = inferSafeMimeType(
                recording.getMimeType(),
                target.getFileName().toString(),
                target,
                "video/webm");
        return new MediaDownload(new FileSystemResource(target), target.getFileName().toString(), mime);
    }

    private Path resolveExistingLocalRecordingPath(Recording recording) {
        if (!isNonBlank(recording.getStorageKey())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Recording file is unavailable locally");
        }

        Path target = storageRoot.resolve(recording.getStorageKey()).normalize();
        if (!target.startsWith(storageRoot) || !Files.isRegularFile(target) || !Files.isReadable(target)) {
            if ("CLOUDINARY".equals(recording.getMode()) || "LIVEKIT_EGRESS".equals(recording.getMode())) {
                throw new ResponseStatusException(
                        HttpStatus.NOT_FOUND,
                        "Recording is stored in cloud storage; request a presigned playback URL");
            }
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Recording file not found on disk");
        }
        try {
            Path realRoot = storageRoot.toRealPath();
            Path realTarget = target.toRealPath();
            if (!realTarget.startsWith(realRoot)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Invalid recording storage path");
            }
        } catch (IOException ex) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Recording file is unreadable", ex);
        }
        return target;
    }

    private Recording requireOwnedRecording(Long recordingId, Long requesterUserId) {
        if (requesterUserId == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required to access recordings");
        }
        if (userRepository != null) {
            User requester = userRepository.findById(requesterUserId).orElse(null);
            if (requester == null || requester.isBanned()) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Account is not allowed to access recordings");
            }
        }
        Recording recording = recordingRepository.findById(recordingId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Recording not found"));

        boolean isHost = recording.getMeeting().getHost().getId().equals(requesterUserId);
        boolean isRecorder = recording.getRecordedBy() != null
                && recording.getRecordedBy().getId().equals(requesterUserId);
        if (!isHost && !isRecorder) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Not allowed to access this recording");
        }
        return recording;
    }

    private void startLiveKitCloudEgress(String meetingCode, Instant startedAt, Recording recording) {
        String objectKey = meetingCode + "-" + startedAt.toEpochMilli() + ".mp4";
        LivekitEgress.S3Upload s3 = LivekitEgress.S3Upload.newBuilder()
                .setEndpoint(r2StorageClient.getEndpoint())
                .setBucket(r2StorageClient.getBucket())
                .setRegion(r2StorageClient.getRegion())
                .setAccessKey(r2StorageClient.getAccessKeyId())
                .setSecret(r2StorageClient.getSecretAccessKey())
                .setForcePathStyle(true)
                .build();
        LivekitEgress.EncodedFileOutput output = LivekitEgress.EncodedFileOutput.newBuilder()
                .setFileType(LivekitEgress.EncodedFileType.MP4)
                .setFilepath(objectKey)
                .setS3(s3)
                .build();

        try {
            Response<LivekitEgress.EgressInfo> resp =
                    egressClient.startRoomCompositeEgress(meetingCode, output, "speaker-dark").execute();
            if (!resp.isSuccessful() || resp.body() == null) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_GATEWAY,
                        "LiveKit Egress start failed with HTTP " + resp.code());
            }
            recording.setEgressId(resp.body().getEgressId());
            recording.setStorageKey(objectKey);
            recording.setMimeType("video/mp4");
            recording.setMode("LIVEKIT_EGRESS");
            recording.setFileUrl("");
            log.info("Started LiveKit RoomCompositeEgress {} for meeting {} (layout=speaker-dark, key={})",
                    resp.body().getEgressId(), meetingCode, objectKey);
        } catch (IOException ex) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "Unable to start LiveKit Egress: " + ex.getMessage(),
                    ex);
        }
    }

    @SuppressWarnings("deprecation")
    private void applyEgressInfoMetadata(Recording recording, LivekitEgress.EgressInfo info, Instant now) {
        LivekitEgress.FileInfo fileInfo = null;
        if (info.getFileResultsCount() > 0) {
            fileInfo = info.getFileResults(0);
        } else if (info.hasFile()) {
            fileInfo = info.getFile();
        }

        if (fileInfo != null) {
            if (isNonBlank(fileInfo.getFilename())) {
                recording.setStorageKey(fileInfo.getFilename());
            }
            if (isNonBlank(fileInfo.getLocation())) {
                if (r2StorageClient != null && r2StorageClient.isConfigured() && isNonBlank(r2StorageClient.getPublicUrl())
                        && isNonBlank(recording.getStorageKey())) {
                    recording.setFileUrl(r2StorageClient.buildObjectUrl(recording.getStorageKey()));
                } else {
                    recording.setFileUrl(fileInfo.getLocation());
                }
            }
            if (fileInfo.getSize() > 0) {
                recording.setFileSizeBytes(fileInfo.getSize());
            }
            if (fileInfo.getDuration() > 0) {
                // LiveKit Egress protobuf encodes file duration in nanoseconds.
                long secs = fileInfo.getDuration() > 1_000_000L
                        ? fileInfo.getDuration() / 1_000_000_000L
                        : fileInfo.getDuration();
                recording.setDurationSeconds((int) Math.max(1L, secs));
            }
        }

        if (!isNonBlank(recording.getFileUrl())
                && r2StorageClient != null
                && r2StorageClient.isConfigured()
                && isNonBlank(recording.getStorageKey())) {
            recording.setFileUrl(r2StorageClient.buildObjectUrl(recording.getStorageKey()));
        }
        if (recording.getEndedAt() == null) {
            recording.setEndedAt(now);
        }
    }

    private void storeCloudinaryMedia(Recording recording, String meetingCode, MultipartFile mediaFile) {
        CloudinaryService.UploadResult uploaded = cloudinaryService.uploadRecording(mediaFile, meetingCode);
        recording.setMode("CLOUDINARY");
        recording.setFileUrl(uploaded.secureUrl());
        recording.setPublicId(uploaded.publicId());
        recording.setStorageKey(uploaded.publicId());
        recording.setFileSizeBytes(uploaded.sizeBytes());
        recording.setMimeType(inferSafeMimeType(
                mediaFile.getContentType(),
                mediaFile.getOriginalFilename(),
                null,
                "video/webm"));
    }

    private void storeUploadedMedia(Recording recording, MultipartFile mediaFile) {
        try {
            Files.createDirectories(storageRoot);
            String resolvedMime = inferSafeMimeType(
                    mediaFile.getContentType(),
                    mediaFile.getOriginalFilename(),
                    null,
                    "video/webm");
            String ext = extensionForMimeType(resolvedMime);
            String filename = "sabha-meeting-" + recording.getId() + "-" + UUID.randomUUID() + ext;
            Path target = storageRoot.resolve(filename).normalize();
            if (!target.startsWith(storageRoot)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid storage path");
            }
            mediaFile.transferTo(target);
            String verifiedMime = inferSafeMimeType(resolvedMime, filename, target, resolvedMime);
            recording.setStorageKey(filename);
            recording.setFileSizeBytes(Files.size(target));
            recording.setMimeType(verifiedMime);
        } catch (IOException ex) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to save recording media", ex);
        }
    }

    private boolean isCloudEgressReady() {
        return egressClient != null && r2StorageClient != null && r2StorageClient.isConfigured();
    }

    private static String trim(String value) {
        return value != null ? value.trim() : "";
    }

    private static boolean isNonBlank(String value) {
        return value != null && !value.isBlank();
    }

    private static String sanitizeSubtitleVtt(String rawVtt) {
        if (rawVtt == null) {
            return null;
        }
        String sanitized = rawVtt
                .replaceAll("[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]", "")
                .replaceAll("(?is)<\\s*/?\\s*(script|style|iframe|object|embed|svg)[^>]*>", "")
                .replaceAll("(?i)javascript\\s*:", "")
                .replaceAll("(?i)\\bon[a-z]+\\s*=", "")
                .trim();
        if (sanitized.isEmpty()) {
            return null;
        }
        return sanitized.length() > 500_000 ? sanitized.substring(0, 500_000) : sanitized;
    }

    private static void validateUploadedMedia(MultipartFile mediaFile) {
        if (mediaFile.getSize() <= 0 || mediaFile.getSize() > MAX_UPLOAD_BYTES) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Recording file size is invalid");
        }
        String baseMime = sanitizeBaseMimeType(mediaFile.getContentType(), "").toLowerCase(java.util.Locale.ROOT);
        if (ALLOWED_MEDIA_MIME_TYPES.contains(baseMime)) {
            return;
        }
        String originalName = mediaFile.getOriginalFilename() != null
                ? mediaFile.getOriginalFilename().trim().toLowerCase(java.util.Locale.ROOT)
                : "";
        boolean hasSafeExtension = ALLOWED_MEDIA_EXTENSIONS.stream().anyMatch(originalName::endsWith);
        if ((baseMime.isEmpty() || "application/octet-stream".equals(baseMime)) && hasSafeExtension) {
            return;
        }
        throw new ResponseStatusException(
                HttpStatus.UNSUPPORTED_MEDIA_TYPE,
                "Unsupported recording media format");
    }

    private static String sanitizeBaseMimeType(String raw, String fallback) {
        if (!isNonBlank(raw)) {
            return fallback;
        }
        int semicolon = raw.indexOf(';');
        String base = (semicolon >= 0 ? raw.substring(0, semicolon) : raw).trim().toLowerCase(java.util.Locale.ROOT);
        return base.isEmpty() ? fallback : base;
    }

    private static String inferSafeMimeType(String rawMime, String filenameOrUrl, Path fileOnDisk, String fallback) {
        String base = sanitizeBaseMimeType(rawMime, "");
        if (ALLOWED_MEDIA_MIME_TYPES.contains(base)) {
            return base;
        }
        if (fileOnDisk != null) {
            String magicMime = sniffContainerMimeType(fileOnDisk);
            if (magicMime != null) {
                return magicMime;
            }
        }
        String hint = filenameOrUrl != null ? filenameOrUrl.toLowerCase(java.util.Locale.ROOT) : "";
        int queryIdx = hint.indexOf('?');
        if (queryIdx >= 0) {
            hint = hint.substring(0, queryIdx);
        }
        if (hint.endsWith(".mp4")) return "video/mp4";
        if (hint.endsWith(".m4a")) return "audio/mp4";
        if (hint.endsWith(".ogg")) return "video/ogg";
        if (hint.endsWith(".mkv")) return "video/x-matroska";
        if (hint.endsWith(".mp3")) return "audio/mpeg";
        if (hint.endsWith(".webm")) return "video/webm";
        return fallback;
    }

    private static String extensionForMimeType(String mime) {
        if ("video/mp4".equals(mime)) return ".mp4";
        if ("audio/mp4".equals(mime)) return ".m4a";
        if ("video/ogg".equals(mime) || "audio/ogg".equals(mime)) return ".ogg";
        if ("video/x-matroska".equals(mime)) return ".mkv";
        if ("audio/mpeg".equals(mime)) return ".mp3";
        return ".webm";
    }

    private static String sniffContainerMimeType(Path file) {
        try {
            byte[] header = new byte[12];
            int read;
            try (var in = Files.newInputStream(file)) {
                read = in.read(header);
            }
            if (read >= 4 && header[0] == 0x1A && header[1] == 0x45 && header[2] == (byte) 0xDF && header[3] == (byte) 0xA3) {
                return "video/webm";
            }
            if (read >= 8 && header[4] == 'f' && header[5] == 't' && header[6] == 'y' && header[7] == 'p') {
                return "video/mp4";
            }
            if (read >= 4 && header[0] == 'O' && header[1] == 'g' && header[2] == 'g' && header[3] == 'S') {
                return "video/ogg";
            }
        } catch (IOException ignored) {
            // Fall back to filename/extension inference.
        }
        return null;
    }

    public record MediaDownload(Resource resource, String filename, String mimeType) {
    }
}
