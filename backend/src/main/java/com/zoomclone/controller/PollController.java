package com.zoomclone.controller;

import com.zoomclone.dto.PollDtos;
import com.zoomclone.security.MeetingAccessHelper;
import com.zoomclone.service.PollService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class PollController {

    private final PollService pollService;
    private final MeetingAccessHelper meetingAccessHelper;

    @GetMapping("/meetings/{code}/polls")
    public ResponseEntity<List<PollDtos.PollDto>> listPolls(
            @PathVariable String code,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader) {
        MeetingAccessHelper.CallerContext caller = meetingAccessHelper.requireAdmittedCaller(code, authentication, authHeader);
        return ResponseEntity.ok(pollService.listPolls(caller.meeting(), caller.participantId()));
    }

    @PostMapping("/meetings/{code}/polls")
    public ResponseEntity<PollDtos.PollDto> createPoll(
            @PathVariable String code,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader,
            @Valid @RequestBody PollDtos.CreateRequest request) {
        MeetingAccessHelper.CallerContext host = meetingAccessHelper.requireHostCaller(code, authentication, authHeader);
        return ResponseEntity.ok(pollService.createPoll(host, request));
    }

    @PostMapping({"/meetings/{code}/polls/{pollId}/launch", "/polls/{pollId}/launch"})
    public ResponseEntity<PollDtos.PollDto> launchPoll(
            @PathVariable(required = false) String code,
            @PathVariable Long pollId,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader) {
        return ResponseEntity.ok(pollService.launchPoll(requireHost(code, pollId, authentication, authHeader), pollId));
    }

    @PostMapping({"/meetings/{code}/polls/{pollId}/vote", "/polls/{pollId}/vote"})
    public ResponseEntity<PollDtos.PollDto> vote(
            @PathVariable(required = false) String code,
            @PathVariable Long pollId,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader,
            @Valid @RequestBody PollDtos.VoteRequest request) {
        return ResponseEntity.ok(pollService.submitVote(requireAdmitted(code, pollId, authentication, authHeader), pollId, request));
    }

    @PostMapping({"/meetings/{code}/polls/{pollId}/end", "/polls/{pollId}/end"})
    public ResponseEntity<PollDtos.PollDto> endPoll(
            @PathVariable(required = false) String code,
            @PathVariable Long pollId,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader) {
        return ResponseEntity.ok(pollService.endPoll(requireHost(code, pollId, authentication, authHeader), pollId));
    }

    @GetMapping({"/meetings/{code}/polls/{pollId}/results", "/polls/{pollId}/results"})
    public ResponseEntity<PollDtos.PollResultsDto> getResults(
            @PathVariable(required = false) String code,
            @PathVariable Long pollId,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader) {
        MeetingAccessHelper.CallerContext caller = requireAdmitted(code, pollId, authentication, authHeader);
        return ResponseEntity.ok(pollService.getResults(caller.meeting(), pollId, caller.isHost()));
    }

    @PostMapping({"/meetings/{code}/polls/{pollId}/share", "/polls/{pollId}/share"})
    public ResponseEntity<PollDtos.PollResultsDto> shareResults(
            @PathVariable(required = false) String code,
            @PathVariable Long pollId,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader) {
        return ResponseEntity.ok(pollService.shareResults(requireHost(code, pollId, authentication, authHeader), pollId));
    }

    @GetMapping({"/meetings/{code}/polls/{pollId}/export", "/polls/{pollId}/export"})
    public ResponseEntity<String> exportPoll(
            @PathVariable(required = false) String code,
            @PathVariable Long pollId,
            Authentication authentication,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader) {
        MeetingAccessHelper.CallerContext host = requireHost(code, pollId, authentication, authHeader);
        String csv = pollService.exportCsv(host.meeting(), pollId);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"poll-" + pollId + ".csv\"")
                .contentType(MediaType.parseMediaType("text/csv; charset=utf-8"))
                .body(csv);
    }

    private MeetingAccessHelper.CallerContext requireHost(
            String code,
            Long pollId,
            Authentication authentication,
            String authHeader) {
        String meetingCode = code != null ? code : pollService.getMeetingCodeForPoll(pollId);
        return meetingAccessHelper.requireHostCaller(meetingCode, authentication, authHeader);
    }

    private MeetingAccessHelper.CallerContext requireAdmitted(
            String code,
            Long pollId,
            Authentication authentication,
            String authHeader) {
        String meetingCode = code != null ? code : pollService.getMeetingCodeForPoll(pollId);
        return meetingAccessHelper.requireAdmittedCaller(meetingCode, authentication, authHeader);
    }
}
