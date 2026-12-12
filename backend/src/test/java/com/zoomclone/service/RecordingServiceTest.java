package com.zoomclone.service;

import com.zoomclone.dto.PresignedUrlResponse;
import com.zoomclone.dto.RecordingResponse;
import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.entity.Recording;
import com.zoomclone.entity.User;
import com.zoomclone.repository.RecordingRepository;
import com.zoomclone.security.JwtUtil;
import com.zoomclone.security.MeetingAccessHelper;
import io.livekit.server.EgressServiceClient;
import io.livekit.server.WebhookReceiver;
import livekit.LivekitEgress;
import livekit.LivekitWebhook;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;
import retrofit2.Call;
import retrofit2.Response;

import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class RecordingServiceTest {

    @Mock
    private RecordingRepository recordingRepository;

    @Mock
    private RoomEventPublisher signalingService;

    @Mock
    private R2StorageClient r2StorageClient;

    @Mock
    private EgressServiceClient egressClient;

    @Mock
    private WebhookReceiver webhookReceiver;

    @TempDir
    Path tempDir;

    private RecordingService recordingService;
    private User hostUser;
    private Meeting activeMeeting;
    private MeetingParticipant hostParticipant;
    private MeetingAccessHelper.CallerContext hostContext;

    @BeforeEach
    void setUp() {
        recordingService = new RecordingService(
                recordingRepository,
                signalingService,
                r2StorageClient,
                tempDir.toString(),
                "http://localhost:8080",
                false,
                "https://livekit.example.com",
                "lk_key",
                "lk_secret",
                "lk_webhook_secret",
                egressClient,
                webhookReceiver);

        hostUser = User.builder()
                .id(10L)
                .name("Host User")
                .email("host@example.com")
                .passwordHash("hash")
                .build();

        activeMeeting = Meeting.builder()
                .id(100L)
                .meetingCode("123-456-7890")
                .title("Architecture Review")
                .host(hostUser)
                .status(Meeting.Status.ACTIVE)
                .build();

        hostParticipant = MeetingParticipant.builder()
                .id(200L)
                .meeting(activeMeeting)
                .user(hostUser)
                .displayName("Host User")
                .role(MeetingParticipant.Role.HOST)
                .status(MeetingParticipant.Status.ADMITTED)
                .build();

        hostContext = new MeetingAccessHelper.CallerContext(activeMeeting, hostUser.getId(), hostParticipant);
    }

    @Test
    @SuppressWarnings("unchecked")
    void startRecording_activeMeetingAndHost_startsCompositeEgressWithR2Mp4Naming() throws Exception {
        when(recordingRepository.findFirstByMeetingIdAndStatusOrderByStartedAtDesc(100L, Recording.Status.RECORDING))
                .thenReturn(Optional.empty());
        when(r2StorageClient.isConfigured()).thenReturn(true);
        when(r2StorageClient.getEndpoint()).thenReturn("https://r2.example.cloudflarestorage.com");
        when(r2StorageClient.getBucket()).thenReturn("zoom-recordings");
        when(r2StorageClient.getRegion()).thenReturn("auto");
        when(r2StorageClient.getAccessKeyId()).thenReturn("r2-access");
        when(r2StorageClient.getSecretAccessKey()).thenReturn("r2-secret");

        Call<LivekitEgress.EgressInfo> callMock = mock(Call.class);
        LivekitEgress.EgressInfo egressInfo = LivekitEgress.EgressInfo.newBuilder()
                .setEgressId("EG_12345")
                .setStatus(LivekitEgress.EgressStatus.EGRESS_ACTIVE)
                .build();
        when(callMock.execute()).thenReturn(Response.success(egressInfo));
        when(egressClient.startRoomCompositeEgress(
                eq("123-456-7890"),
                any(LivekitEgress.EncodedFileOutput.class),
                eq("speaker-dark")))
                .thenReturn(callMock);

        when(recordingRepository.save(any(Recording.class))).thenAnswer(inv -> {
            Recording r = inv.getArgument(0);
            if (r.getId() == null) {
                r.setId(55L);
            }
            return r;
        });

        RecordingResponse resp = recordingService.startRecording(hostContext);

        assertEquals("EG_12345", resp.getEgressId());
        assertEquals(Recording.Status.RECORDING, resp.getStatus());
        assertEquals("LIVEKIT_EGRESS", resp.getMode());
        assertEquals("", resp.getFileUrl());
        assertTrue(resp.getStorageKey().matches("^123-456-7890-\\d+\\.mp4$"));

        ArgumentCaptor<LivekitEgress.EncodedFileOutput> outputCaptor =
                ArgumentCaptor.forClass(LivekitEgress.EncodedFileOutput.class);
        verify(egressClient).startRoomCompositeEgress(
                eq("123-456-7890"),
                outputCaptor.capture(),
                eq("speaker-dark"));
        assertEquals(LivekitEgress.EncodedFileType.MP4, outputCaptor.getValue().getFileType());
        assertTrue(outputCaptor.getValue().getFilepath().matches("^123-456-7890-\\d+\\.mp4$"));
        assertEquals("zoom-recordings", outputCaptor.getValue().getS3().getBucket());
        assertTrue(outputCaptor.getValue().getS3().getForcePathStyle());

        verify(signalingService).broadcastRoomEvent(
                eq("123-456-7890"), eq("RECORDING_STARTED"), eq(200L), eq("Host User"), any(RecordingResponse.class));
    }

    @Test
    void startRecording_scheduledOrEndedOrNonHost_rejects() {
        activeMeeting.setStatus(Meeting.Status.SCHEDULED);
        ResponseStatusException scheduledEx = assertThrows(
                ResponseStatusException.class,
                () -> recordingService.startRecording(hostContext));
        assertEquals(HttpStatus.CONFLICT, scheduledEx.getStatusCode());

        activeMeeting.setStatus(Meeting.Status.ENDED);
        ResponseStatusException endedEx = assertThrows(
                ResponseStatusException.class,
                () -> recordingService.startRecording(hostContext));
        assertEquals(HttpStatus.GONE, endedEx.getStatusCode());

        activeMeeting.setStatus(Meeting.Status.ACTIVE);
        User guestUser = User.builder().id(99L).name("Guest").email("g@example.com").passwordHash("x").build();
        MeetingParticipant guestParticipant = MeetingParticipant.builder()
                .id(201L)
                .meeting(activeMeeting)
                .user(guestUser)
                .displayName("Guest")
                .role(MeetingParticipant.Role.PARTICIPANT)
                .status(MeetingParticipant.Status.ADMITTED)
                .build();
        MeetingAccessHelper.CallerContext nonHost = new MeetingAccessHelper.CallerContext(activeMeeting, 99L, guestParticipant);
        ResponseStatusException forbiddenEx = assertThrows(
                ResponseStatusException.class,
                () -> recordingService.startRecording(nonHost));
        assertEquals(HttpStatus.FORBIDDEN, forbiddenEx.getStatusCode());
    }

    @Test
    @SuppressWarnings("unchecked")
    void stopRecording_stopsLiveKitEgressAndUpdatesCompletedMetadata() throws Exception {
        Instant started = Instant.now().minusSeconds(12);
        Recording active = Recording.builder()
                .id(55L)
                .meeting(activeMeeting)
                .recordedBy(hostUser)
                .title("Architecture Review Recording")
                .egressId("EG_12345")
                .storageKey("123-456-7890-1700000000000.mp4")
                .fileUrl("")
                .mimeType("video/mp4")
                .mode("LIVEKIT_EGRESS")
                .status(Recording.Status.RECORDING)
                .startedAt(started)
                .build();

        when(recordingRepository.findFirstByMeetingIdAndStatusOrderByStartedAtDesc(100L, Recording.Status.RECORDING))
                .thenReturn(Optional.of(active));
        when(r2StorageClient.isConfigured()).thenReturn(true);
        when(r2StorageClient.getPublicUrl()).thenReturn("https://cdn.zoomclone.dev");
        when(r2StorageClient.buildObjectUrl("123-456-7890-1700000000000.mp4"))
                .thenReturn("https://cdn.zoomclone.dev/123-456-7890-1700000000000.mp4");

        LivekitEgress.EgressInfo stoppedInfo = LivekitEgress.EgressInfo.newBuilder()
                .setEgressId("EG_12345")
                .setStatus(LivekitEgress.EgressStatus.EGRESS_COMPLETE)
                .addFileResults(LivekitEgress.FileInfo.newBuilder()
                        .setFilename("123-456-7890-1700000000000.mp4")
                        .setLocation("https://r2.example.cloudflarestorage.com/zoom-recordings/123-456-7890-1700000000000.mp4")
                        .setSize(4_194_304L)
                        .setDuration(12_000_000_000L)
                        .build())
                .build();

        Call<LivekitEgress.EgressInfo> callMock = mock(Call.class);
        when(callMock.execute()).thenReturn(Response.success(stoppedInfo));
        when(egressClient.stopEgress("EG_12345")).thenReturn(callMock);
        when(recordingRepository.save(any(Recording.class))).thenAnswer(inv -> inv.getArgument(0));

        RecordingResponse resp = recordingService.stopRecording(hostContext, null);

        verify(egressClient).stopEgress("EG_12345");
        assertEquals(Recording.Status.COMPLETED, resp.getStatus());
        assertEquals("https://cdn.zoomclone.dev/123-456-7890-1700000000000.mp4", resp.getFileUrl());
        assertEquals(4_194_304L, resp.getSizeBytes());
        assertEquals(12, resp.getDurationSeconds());
        assertNotNull(resp.getEndedAt());
    }

    @Test
    void generatePresignedUrl_returnsOneHourUrlForAuthorizedOwner() {
        Recording completed = Recording.builder()
                .id(77L)
                .meeting(activeMeeting)
                .recordedBy(hostUser)
                .storageKey("123-456-7890-1700000000000.mp4")
                .mimeType("video/mp4")
                .mode("LIVEKIT_EGRESS")
                .status(Recording.Status.COMPLETED)
                .build();

        when(recordingRepository.findById(77L)).thenReturn(Optional.of(completed));
        when(r2StorageClient.isConfigured()).thenReturn(true);
        when(r2StorageClient.generatePresignedGetUrl(
                eq("123-456-7890-1700000000000.mp4"),
                eq(Duration.ofHours(1)),
                eq(false),
                eq("123-456-7890-1700000000000.mp4")))
                .thenReturn("https://r2.example.com/zoom-recordings/file.mp4?X-Amz-Expires=3600&X-Amz-Signature=abc");

        PresignedUrlResponse urlResp = recordingService.generatePresignedUrl(77L, hostUser.getId(), false);

        assertEquals(77L, urlResp.getRecordingId());
        assertEquals(3600L, urlResp.getExpiresInSeconds());
        assertTrue(urlResp.getUrl().contains("X-Amz-Expires=3600"));

        ResponseStatusException forbidden = assertThrows(
                ResponseStatusException.class,
                () -> recordingService.generatePresignedUrl(77L, 999L, false));
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatusCode());
    }

    @Test
    void deleteRecording_deletesR2ObjectAndRepositoryEntity() {
        Recording completed = Recording.builder()
                .id(88L)
                .meeting(activeMeeting)
                .recordedBy(hostUser)
                .storageKey("123-456-7890-99.mp4")
                .mode("LIVEKIT_EGRESS")
                .status(Recording.Status.COMPLETED)
                .build();

        when(recordingRepository.findById(88L)).thenReturn(Optional.of(completed));
        when(r2StorageClient.isConfigured()).thenReturn(true);

        recordingService.deleteRecording(88L, hostUser.getId());

        verify(r2StorageClient).deleteObject("123-456-7890-99.mp4");
        verify(recordingRepository).delete(completed);
    }

    @Test
    void handleLiveKitWebhook_egressEndedAndEgressFailedAndInvalidSignature() {
        Recording rec = Recording.builder()
                .id(90L)
                .meeting(activeMeeting)
                .recordedBy(hostUser)
                .egressId("EG_WH_1")
                .storageKey("123-456-7890-1.mp4")
                .fileUrl("")
                .mode("LIVEKIT_EGRESS")
                .status(Recording.Status.RECORDING)
                .startedAt(Instant.now().minusSeconds(15))
                .build();

        LivekitWebhook.WebhookEvent endedEvent = LivekitWebhook.WebhookEvent.newBuilder()
                .setEvent("egress_ended")
                .setEgressInfo(LivekitEgress.EgressInfo.newBuilder()
                        .setEgressId("EG_WH_1")
                        .setStatus(LivekitEgress.EgressStatus.EGRESS_COMPLETE)
                        .addFileResults(LivekitEgress.FileInfo.newBuilder()
                                .setFilename("123-456-7890-1.mp4")
                                .setLocation("https://r2.example.com/zoom-recordings/123-456-7890-1.mp4")
                                .setSize(9_000_000L)
                                .setDuration(15_000_000_000L)
                                .build())
                        .build())
                .build();

        when(webhookReceiver.receive("body-ended", "valid-jwt")).thenReturn(endedEvent);
        when(recordingRepository.findByEgressId("EG_WH_1")).thenReturn(Optional.of(rec));
        when(recordingRepository.save(any(Recording.class))).thenAnswer(inv -> inv.getArgument(0));
        when(r2StorageClient.isConfigured()).thenReturn(true);
        when(r2StorageClient.getPublicUrl()).thenReturn("");

        recordingService.handleLiveKitWebhook("body-ended", "Bearer valid-jwt");

        assertEquals(Recording.Status.COMPLETED, rec.getStatus());
        assertEquals(9_000_000L, rec.getFileSizeBytes());
        assertEquals(15, rec.getDurationSeconds());
        assertEquals("https://r2.example.com/zoom-recordings/123-456-7890-1.mp4", rec.getFileUrl());

        LivekitWebhook.WebhookEvent failedEvent = LivekitWebhook.WebhookEvent.newBuilder()
                .setEvent("egress_failed")
                .setEgressInfo(LivekitEgress.EgressInfo.newBuilder()
                        .setEgressId("EG_WH_1")
                        .setStatus(LivekitEgress.EgressStatus.EGRESS_FAILED)
                        .setError("Room composite encoding timeout")
                        .build())
                .build();

        when(webhookReceiver.receive("body-failed", "valid-jwt-2")).thenReturn(failedEvent);
        recordingService.handleLiveKitWebhook("body-failed", "valid-jwt-2");

        assertEquals(Recording.Status.FAILED, rec.getStatus());
        assertEquals("Room composite encoding timeout", rec.getErrorMessage());

        when(webhookReceiver.receive("tampered", "bad-jwt")).thenThrow(new IllegalArgumentException("Bad signature"));
        ResponseStatusException unauth = assertThrows(
                ResponseStatusException.class,
                () -> recordingService.handleLiveKitWebhook("tampered", "bad-jwt"));
        assertEquals(HttpStatus.UNAUTHORIZED, unauth.getStatusCode());

        // Direct shared-secret header verification (Authorization: LIVEKIT_WEBHOOK_SECRET) + JSON payload
        String directWebhookJson = """
                {
                  "event": "egress_ended",
                  "egressInfo": {
                    "egressId": "EG_WH_1",
                    "status": "EGRESS_COMPLETE",
                    "fileResults": [
                      {
                        "filename": "123-456-7890-direct.mp4",
                        "location": "https://cdn.example.com/123-456-7890-direct.mp4",
                        "size": "1234567",
                        "duration": "14000000000"
                      }
                    ]
                  }
                }
                """;
        recordingService.handleLiveKitWebhook(directWebhookJson, "lk_webhook_secret");
        assertEquals(Recording.Status.COMPLETED, rec.getStatus());
        assertEquals(1234567L, rec.getFileSizeBytes());
        assertEquals("https://cdn.example.com/123-456-7890-direct.mp4", rec.getFileUrl());
    }

    @Test
    void uploadRecording_usesCloudinaryWhenConfiguredAndFallsBackLocallyWhenUnconfigured() {
        CloudinaryService mockCloudinary = mock(CloudinaryService.class);
        ReflectionTestUtils.setField(recordingService, "cloudinaryService", mockCloudinary);

        Recording active = Recording.builder()
                .id(120L)
                .meeting(activeMeeting)
                .recordedBy(hostUser)
                .startedAt(Instant.now().minusSeconds(15))
                .status(Recording.Status.RECORDING)
                .mode("CLOUDINARY")
                .fileUrl("")
                .build();
        when(recordingRepository.findFirstByMeetingIdAndStatusOrderByStartedAtDesc(100L, Recording.Status.RECORDING))
                .thenReturn(Optional.of(active));
        when(recordingRepository.save(any(Recording.class))).thenAnswer(inv -> inv.getArgument(0));

        MockMultipartFile file = new MockMultipartFile("file", "meeting.webm", "video/webm", new byte[] {1, 2, 3, 4});
        when(mockCloudinary.isConfigured()).thenReturn(true);
        when(mockCloudinary.uploadRecording(file, "123-456-7890")).thenReturn(
                new CloudinaryService.UploadResult(
                        "https://res.cloudinary.com/demo/video/upload/sabha-meeting/123-456-7890/rec.webm",
                        "sabha-meeting/123-456-7890/rec",
                        4L));

        RecordingResponse cloudResp = recordingService.uploadRecording(hostContext, file);
        assertEquals(Recording.Status.COMPLETED, cloudResp.getStatus());
        assertEquals("CLOUDINARY", cloudResp.getMode());
        assertEquals("https://res.cloudinary.com/demo/video/upload/sabha-meeting/123-456-7890/rec.webm", cloudResp.getFileUrl());
        assertEquals("sabha-meeting/123-456-7890/rec", cloudResp.getPublicId());
        assertEquals(4L, cloudResp.getSizeBytes());

        when(recordingRepository.findById(120L)).thenReturn(Optional.of(active));
        PresignedUrlResponse cloudUrl = recordingService.generatePresignedUrl(120L, hostUser.getId(), false);
        assertEquals("https://res.cloudinary.com/demo/video/upload/sabha-meeting/123-456-7890/rec.webm", cloudUrl.getUrl());
        org.mockito.Mockito.verify(mockCloudinary, org.mockito.Mockito.never()).deleteRecording(anyString());

        when(mockCloudinary.isConfigured()).thenReturn(false);
        Recording localActive = Recording.builder()
                .id(121L)
                .meeting(activeMeeting)
                .recordedBy(hostUser)
                .startedAt(Instant.now().minusSeconds(8))
                .status(Recording.Status.RECORDING)
                .mode("LOCAL")
                .fileUrl("")
                .build();
        when(recordingRepository.findFirstByMeetingIdAndStatusOrderByStartedAtDesc(100L, Recording.Status.RECORDING))
                .thenReturn(Optional.of(localActive));

        RecordingResponse localResp = recordingService.uploadRecording(hostContext, file);
        assertEquals(Recording.Status.COMPLETED, localResp.getStatus());
        assertEquals("LOCAL", localResp.getMode());
        assertEquals("/api/recordings/121/media", localResp.getFileUrl());

        Recording subtitleRec = Recording.builder()
                .id(122L)
                .meeting(activeMeeting)
                .recordedBy(hostUser)
                .startedAt(Instant.now().minusSeconds(6))
                .status(Recording.Status.RECORDING)
                .mode("LOCAL")
                .fileUrl("")
                .build();
        when(recordingRepository.findFirstByMeetingIdAndStatusOrderByStartedAtDesc(100L, Recording.Status.RECORDING))
                .thenReturn(Optional.of(subtitleRec));

        String sampleVtt = "WEBVTT\n\n1\n00:00:01.000 --> 00:00:04.000\nHost: Hello team\n";
        RecordingResponse subtitleResp = recordingService.stopRecording(hostContext, file, sampleVtt);
        assertEquals(Recording.Status.COMPLETED, subtitleResp.getStatus());
        assertEquals(sampleVtt.trim(), subtitleResp.getSubtitleVtt());
    }

    @Test
    void recordingSecurity_rejectsUnsafeUploadAndSanitizesVttAndScopesMediaTokens() {
        MockMultipartFile htmlFile = new MockMultipartFile(
                "file",
                "exploit.html",
                "text/html",
                "<script>alert(1)</script>".getBytes(java.nio.charset.StandardCharsets.UTF_8));

        ResponseStatusException unsupported = assertThrows(
                ResponseStatusException.class,
                () -> recordingService.uploadRecording(hostContext, htmlFile));
        assertEquals(HttpStatus.UNSUPPORTED_MEDIA_TYPE, unsupported.getStatusCode());

        Recording localRec = Recording.builder()
                .id(123L)
                .meeting(activeMeeting)
                .recordedBy(hostUser)
                .startedAt(Instant.now().minusSeconds(4))
                .status(Recording.Status.RECORDING)
                .mode("LOCAL")
                .fileUrl("")
                .build();
        when(recordingRepository.findFirstByMeetingIdAndStatusOrderByStartedAtDesc(100L, Recording.Status.RECORDING))
                .thenReturn(Optional.of(localRec));
        when(recordingRepository.save(any(Recording.class))).thenAnswer(inv -> inv.getArgument(0));

        MockMultipartFile safeWebm = new MockMultipartFile("file", "clip.webm", "video/webm", new byte[] {1, 2, 3, 4});
        RecordingResponse sanitizedResp = recordingService.stopRecording(
                hostContext,
                safeWebm,
                "WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\n<script>alert(1)</script>Hello\n");
        assertTrue(!sanitizedResp.getSubtitleVtt().contains("<script>"));
        assertTrue(sanitizedResp.getSubtitleVtt().contains("Hello"));

        JwtUtil realJwtUtil = new JwtUtil("01234567890123456789012345678901", 3_600_000L);
        ReflectionTestUtils.setField(recordingService, "jwtUtil", realJwtUtil);
        when(recordingRepository.findById(123L)).thenReturn(Optional.of(localRec));

        PresignedUrlResponse scoped = recordingService.generatePresignedUrl(123L, hostUser.getId(), false);
        assertTrue(scoped.getUrl().contains("/api/recordings/123/media?token="));

        String scopedToken = scoped.getUrl().substring(scoped.getUrl().indexOf("token=") + "token=".length());
        assertEquals(hostUser.getId(), realJwtUtil.extractMediaTokenUserId(scopedToken, 123L));
        assertThrows(io.jsonwebtoken.JwtException.class, () -> realJwtUtil.extractMediaTokenUserId(scopedToken, 999L));
        assertThrows(io.jsonwebtoken.JwtException.class, () -> realJwtUtil.extractUserId(scopedToken));
    }

    @Test
    void localUploadAndPlayback_infersMp4ExtensionAndRecoversOctetStreamMime() throws Exception {
        Recording activeMp4 = Recording.builder()
                .id(124L)
                .meeting(activeMeeting)
                .recordedBy(hostUser)
                .startedAt(Instant.now().minusSeconds(10))
                .status(Recording.Status.RECORDING)
                .mode("LOCAL")
                .fileUrl("")
                .build();
        when(recordingRepository.findFirstByMeetingIdAndStatusOrderByStartedAtDesc(100L, Recording.Status.RECORDING))
                .thenReturn(Optional.of(activeMp4));
        when(recordingRepository.save(any(Recording.class))).thenAnswer(inv -> inv.getArgument(0));

        byte[] mp4Header = new byte[] {
                0x00, 0x00, 0x00, 0x18, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm'
        };
        MockMultipartFile safariMp4 = new MockMultipartFile(
                "file",
                "safari-recording.mp4",
                "application/octet-stream",
                mp4Header);
        RecordingResponse mp4Resp = recordingService.uploadRecording(hostContext, safariMp4);
        assertEquals("video/mp4", mp4Resp.getMimeType());
        assertTrue(mp4Resp.getStorageKey().endsWith(".mp4"));

        // Legacy row with octet-stream stored for a WebM disk file resolves safely back to video/webm
        byte[] webmBytes = new byte[] { 0x1A, 0x45, (byte) 0xDF, (byte) 0xA3, 0x01, 0x02 };
        Path legacyFile = tempDir.resolve("legacy-recording.webm");
        java.nio.file.Files.write(legacyFile, webmBytes);
        Recording legacyRec = Recording.builder()
                .id(125L)
                .meeting(activeMeeting)
                .recordedBy(hostUser)
                .storageKey("legacy-recording.webm")
                .mimeType("application/octet-stream")
                .mode("LOCAL")
                .status(Recording.Status.COMPLETED)
                .startedAt(Instant.now().minusSeconds(30))
                .build();
        when(recordingRepository.findById(125L)).thenReturn(Optional.of(legacyRec));

        RecordingService.MediaDownload download = recordingService.loadMedia(125L, hostUser.getId());
        assertEquals("video/webm", download.mimeType());

        // Still-processing recording refuses presigned stream with 409 Conflict
        legacyRec.setStatus(Recording.Status.PROCESSING);
        ResponseStatusException processingEx = assertThrows(
                ResponseStatusException.class,
                () -> recordingService.generatePresignedUrl(125L, hostUser.getId(), false));
        assertEquals(HttpStatus.CONFLICT, processingEx.getStatusCode());
    }
}
