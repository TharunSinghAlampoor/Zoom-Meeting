package com.zoomclone.controller;

import com.zoomclone.dto.ChatChannelDtos;
import com.zoomclone.security.SecurityUtils;
import com.zoomclone.service.ChatChannelService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;

@RestController
@RequestMapping("/api/chat/channels")
@RequiredArgsConstructor
@Tag(name = "Team Chat Channels", description = "Persistent Team Chat spaces, channels, and message history")
public class ChatChannelController {

    private final ChatChannelService chatChannelService;

    @GetMapping
    @Operation(summary = "List channels", description = "Lists persistent spaces, direct threads, and channels the user belongs to")
    public ResponseEntity<List<ChatChannelDtos.ChatChannelDto>> listChannels(Authentication authentication) {
        return ResponseEntity.ok(chatChannelService.listChannels(SecurityUtils.extractUserId(authentication)));
    }

    @PostMapping
    @Operation(summary = "Create channel", description = "Creates a new persistent shared space, direct channel, or team channel")
    public ResponseEntity<ChatChannelDtos.ChatChannelDto> createChannel(
            Authentication authentication,
            @Valid @RequestBody ChatChannelDtos.CreateChatChannelRequest request) {
        ChatChannelDtos.ChatChannelDto created =
                chatChannelService.createChannel(SecurityUtils.extractUserId(authentication), request);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @GetMapping("/{id}/messages")
    @Operation(summary = "Get channel messages", description = "Returns chronological persistent message history for a channel the caller belongs to")
    public ResponseEntity<List<ChatChannelDtos.ChannelMessageDto>> listMessages(
            Authentication authentication,
            @PathVariable Long id,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant since) {
        return ResponseEntity.ok(
                chatChannelService.listMessages(SecurityUtils.extractUserId(authentication), id, since));
    }

    @PostMapping("/{id}/messages")
    @Operation(summary = "Send channel message", description = "Persists and returns a new message in a channel the caller belongs to")
    public ResponseEntity<ChatChannelDtos.ChannelMessageDto> sendMessage(
            Authentication authentication,
            @PathVariable Long id,
            @Valid @RequestBody ChatChannelDtos.SendChannelMessageRequest request) {
        ChatChannelDtos.ChannelMessageDto created =
                chatChannelService.sendMessage(SecurityUtils.extractUserId(authentication), id, request);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }
}
