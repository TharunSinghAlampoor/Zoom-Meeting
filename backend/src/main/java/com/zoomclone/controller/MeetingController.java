package com.zoomclone.controller;

import com.zoomclone.dto.CreateMeetingRequest;
import com.zoomclone.dto.JoinMeetingRequest;
import com.zoomclone.dto.JoinMeetingResponse;
import com.zoomclone.dto.MeetingPublicResponse;
import com.zoomclone.dto.MeetingResponse;
import com.zoomclone.dto.PagedResponse;
import com.zoomclone.dto.UpdateMeetingRequest;
import com.zoomclone.security.SecurityUtils;
import com.zoomclone.service.MeetingService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/meetings")
@RequiredArgsConstructor
public class MeetingController {

    private final MeetingService meetingService;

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
        return ResponseEntity.ok(meetingService.joinMeeting(code, userId, request));
    }

    @PatchMapping("/{code}")
    public ResponseEntity<MeetingResponse> updateMeeting(
            @PathVariable String code,
            Authentication authentication,
            @Valid @RequestBody UpdateMeetingRequest request) {
        Long userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(meetingService.updateMeeting(code, userId, request));
    }

    @PostMapping("/{code}/end")
    public ResponseEntity<MeetingResponse> endMeeting(
            @PathVariable String code,
            Authentication authentication) {
        Long userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(meetingService.endMeeting(code, userId));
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
