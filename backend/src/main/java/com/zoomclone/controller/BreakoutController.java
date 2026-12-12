package com.zoomclone.controller;

import com.zoomclone.dto.BreakoutDtos;
import com.zoomclone.security.MeetingAccessHelper;
import com.zoomclone.service.BreakoutService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/meetings/{code}/breakout-rooms")
@RequiredArgsConstructor
public class BreakoutController {

    private final BreakoutService breakoutService;
    private final MeetingAccessHelper meetingAccessHelper;

    @GetMapping
    public ResponseEntity<BreakoutDtos.StateResponse> getBreakoutRooms(
            @PathVariable String code,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader) {
        MeetingAccessHelper.CallerContext caller = meetingAccessHelper.requireAdmittedCaller(code, authentication, authHeader);
        return ResponseEntity.ok(breakoutService.getState(caller.meeting(), caller.participant()));
    }

    @PostMapping
    public ResponseEntity<BreakoutDtos.StateResponse> createBreakoutRooms(
            @PathVariable String code,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader,
            @Valid @RequestBody BreakoutDtos.CreateRequest request) {
        MeetingAccessHelper.CallerContext host = meetingAccessHelper.requireHostCaller(code, authentication, authHeader);
        return ResponseEntity.ok(breakoutService.createRooms(host, request));
    }

    @PostMapping("/assign")
    public ResponseEntity<BreakoutDtos.StateResponse> assignParticipantsPost(
            @PathVariable String code,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader,
            @Valid @RequestBody BreakoutDtos.AssignRequest request) {
        MeetingAccessHelper.CallerContext host = meetingAccessHelper.requireHostCaller(code, authentication, authHeader);
        return ResponseEntity.ok(breakoutService.assignParticipants(host, request));
    }

    @PatchMapping("/assign")
    public ResponseEntity<BreakoutDtos.StateResponse> assignParticipantPatch(
            @PathVariable String code,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader,
            @Valid @RequestBody BreakoutDtos.AssignRequest request) {
        MeetingAccessHelper.CallerContext host = meetingAccessHelper.requireHostCaller(code, authentication, authHeader);
        return ResponseEntity.ok(breakoutService.assignParticipants(host, request));
    }

    @PostMapping("/open")
    public ResponseEntity<BreakoutDtos.StateResponse> openBreakoutRooms(
            @PathVariable String code,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader) {
        MeetingAccessHelper.CallerContext host = meetingAccessHelper.requireHostCaller(code, authentication, authHeader);
        return ResponseEntity.ok(breakoutService.openRooms(host));
    }

    @PostMapping("/close")
    public ResponseEntity<BreakoutDtos.StateResponse> closeBreakoutRooms(
            @PathVariable String code,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader) {
        MeetingAccessHelper.CallerContext host = meetingAccessHelper.requireHostCaller(code, authentication, authHeader);
        return ResponseEntity.ok(breakoutService.closeRooms(host));
    }

    @PostMapping("/broadcast")
    public ResponseEntity<Void> broadcastMessage(
            @PathVariable String code,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader,
            @Valid @RequestBody BreakoutDtos.BroadcastRequest request) {
        MeetingAccessHelper.CallerContext host = meetingAccessHelper.requireHostCaller(code, authentication, authHeader);
        breakoutService.broadcastMessage(host, request.getMessage());
        return ResponseEntity.ok().build();
    }

    @PostMapping("/{roomId}/join")
    public ResponseEntity<BreakoutDtos.StateResponse> joinRoomAsHost(
            @PathVariable String code,
            @PathVariable Long roomId,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader) {
        MeetingAccessHelper.CallerContext host = meetingAccessHelper.requireHostCaller(code, authentication, authHeader);
        return ResponseEntity.ok(breakoutService.joinRoomAsHost(host, roomId));
    }
}
