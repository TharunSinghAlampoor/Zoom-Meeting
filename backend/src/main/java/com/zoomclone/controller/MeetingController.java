package com.zoomclone.controller;

import com.zoomclone.dto.ChatMessageResponse;
import com.zoomclone.dto.CreateMeetingRequest;
import com.zoomclone.dto.InviteMeetingRequest;
import com.zoomclone.dto.InviteResponse;
import com.zoomclone.dto.JoinMeetingRequest;
import com.zoomclone.dto.JoinMeetingResponse;
import com.zoomclone.dto.LiveKitTokenResponse;
import com.zoomclone.dto.MeetingPublicResponse;
import com.zoomclone.dto.MeetingResponse;
import com.zoomclone.dto.PagedResponse;
import com.zoomclone.dto.UpdateMeetingRequest;
import com.zoomclone.dto.WaitingParticipantDto;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.repository.ChatMessageRepository;
import com.zoomclone.security.MeetingAccessHelper;
import com.zoomclone.security.SecurityUtils;
import com.zoomclone.service.MeetingService;
import com.zoomclone.service.SignalingService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.List;

@RestController
@RequestMapping("/api/meetings")
@RequiredArgsConstructor
public class MeetingController {

    private final MeetingService meetingService;
    private final SignalingService signalingService;
    private final ChatMessageRepository chatMessageRepository;
    private final MeetingAccessHelper meetingAccessHelper;

    @PostMapping
    public ResponseEntity<MeetingResponse> createMeeting(
            Authentication authentication,
            @Valid @RequestBody CreateMeetingRequest request) {
        Long userId = SecurityUtils.extractUserId(authentication);
        MeetingResponse response = meetingService.createMeeting(userId, request);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @GetMapping("/mine")
    public ResponseEntity<PagedResponse<MeetingResponse>> getMyMeetings(
            Authentication authentication,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "10") int size) {
        Long userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(meetingService.getMyMeetings(userId, page, size));
    }

    @GetMapping("/{code}")
    public ResponseEntity<MeetingPublicResponse> getMeetingByCode(@PathVariable String code) {
        return ResponseEntity.ok(meetingService.getMeetingByCode(code));
    }

    @PostMapping("/{code}/join")
    public ResponseEntity<JoinMeetingResponse> joinMeeting(
            @PathVariable String code,
            Authentication authentication,
            @Valid @RequestBody(required = false) JoinMeetingRequest request) {
        Long userId = SecurityUtils.extractOptionalUserId(authentication);
        JoinMeetingResponse response = meetingService.joinMeeting(code, userId, request);
        if (response.getStatus() == MeetingParticipant.Status.WAITING) {
            signalingService.notifyWaitingParticipant(
                    response.getMeetingCode(),
                    response.getParticipantId(),
                    response.getDisplayName());
        } else if ("sfu".equals(response.getMediaMode())
                && "mesh".equalsIgnoreCase(meetingService.getConfiguredMediaMode())) {
            signalingService.notifyMediaModeSwitch(response.getMeetingCode(), "sfu");
        }
        return ResponseEntity.ok(response);
    }

    @PostMapping("/{code}/livekit-token")
    public ResponseEntity<LiveKitTokenResponse> getLiveKitToken(
            @PathVariable String code,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader) {
        MeetingAccessHelper.CallerContext caller = meetingAccessHelper.requireAdmittedCaller(code, authentication, authHeader);
        return ResponseEntity.ok(meetingService.issueLiveKitToken(code, caller.participantId(), caller.userId()));
    }

    @GetMapping("/{code}/chat")
    public ResponseEntity<List<ChatMessageResponse>> getChatHistory(
            @PathVariable String code,
            @RequestParam(required = false) String since,
            @RequestParam(required = false, defaultValue = "50") Integer limit,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader) {
        MeetingAccessHelper.CallerContext caller = meetingAccessHelper.requireAdmittedCaller(code, authentication, authHeader);
        Instant sinceInstant = null;
        if (since != null && !since.isBlank()) {
            try {
                sinceInstant = Instant.parse(since.trim());
            } catch (DateTimeParseException ex) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid ISO-8601 since timestamp");
            }
        }
        int safeLimit = limit != null ? Math.min(Math.max(1, limit), 200) : 50;
        Long participantId = caller.participantId() != null ? caller.participantId() : -1L;
        List<ChatMessageResponse> messages = chatMessageRepository
                .findVisibleHistory(caller.meeting().getId(), participantId, sinceInstant)
                .stream()
                .map(msg -> ChatMessageResponse.builder()
                        .id(msg.getId())
                        .meetingCode(code)
                        .senderParticipantId(msg.getSenderParticipantId())
                        .senderName(msg.getSenderName())
                        .recipientId(msg.getRecipientParticipantId())
                        .content(msg.getContent())
                        .sentAt(msg.getSentAt())
                        .build())
                .toList();
        if (messages.size() > safeLimit) {
            messages = messages.subList(messages.size() - safeLimit, messages.size());
        }
        return ResponseEntity.ok(messages);
    }

    @GetMapping("/{code}/waiting")
    public ResponseEntity<List<WaitingParticipantDto>> getWaitingParticipants(
            @PathVariable String code,
            Authentication authentication) {
        Long userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(meetingService.getWaitingParticipants(code, userId));
    }

    @PatchMapping("/{code}")
    public ResponseEntity<MeetingResponse> updateMeeting(
            @PathVariable String code,
            Authentication authentication,
            @Valid @RequestBody UpdateMeetingRequest request) {
        Long userId = SecurityUtils.extractUserId(authentication);
        MeetingResponse response = meetingService.updateMeeting(code, userId, request);
        signalingService.notifyMeetingSettingsUpdated(
                code,
                response.isLocked(),
                response.isWaitingRoomEnabled(),
                response.isPasscodeRequired());
        return ResponseEntity.ok(response);
    }

    @PostMapping("/{code}/invite")
    public ResponseEntity<InviteResponse> inviteToMeeting(
            @PathVariable String code,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader,
            @Valid @RequestBody InviteMeetingRequest request) {
        meetingAccessHelper.requireHostCaller(code, authentication, authHeader);
        return ResponseEntity.ok(meetingService.inviteToMeeting(code, request.getEmails()));
    }

    @PostMapping("/{code}/end")
    public ResponseEntity<MeetingResponse> endMeeting(
            @PathVariable String code,
            Authentication authentication) {
        Long userId = SecurityUtils.extractUserId(authentication);
        MeetingResponse response = meetingService.endMeeting(code, userId);
        signalingService.notifyMeetingEnded(code);
        return ResponseEntity.ok(response);
    }

    @PostMapping("/{code}/cancel")
    public ResponseEntity<Void> cancelMeeting(
            @PathVariable String code,
            Authentication authentication) {
        Long userId = SecurityUtils.extractUserId(authentication);
        meetingService.cancelMeetingByCode(code, userId);
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteMeeting(
            @PathVariable Long id,
            Authentication authentication) {
        Long userId = SecurityUtils.extractUserId(authentication);
        meetingService.deleteMeeting(id, userId);
        return ResponseEntity.noContent().build();
    }
}
