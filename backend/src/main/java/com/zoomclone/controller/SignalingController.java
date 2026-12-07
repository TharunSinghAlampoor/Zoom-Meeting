package com.zoomclone.controller;

import com.zoomclone.dto.ChatMessageRequest;
import com.zoomclone.dto.HostActionRequest;
import com.zoomclone.dto.MediaStateRequest;
import com.zoomclone.dto.RaiseHandRequest;
import com.zoomclone.dto.ReactionRequest;
import com.zoomclone.dto.SignalMessage;
import com.zoomclone.security.StompPrincipal;
import com.zoomclone.service.SignalingService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.Header;
import org.springframework.messaging.handler.annotation.MessageExceptionHandler;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.messaging.simp.annotation.SendToUser;
import org.springframework.stereotype.Controller;

import java.security.Principal;
import java.time.Instant;
import java.util.Map;

@Controller
@RequiredArgsConstructor
public class SignalingController {

    private final SignalingService signalingService;

    @MessageMapping("/room/{code}/join")
    public void join(
            @DestinationVariable String code,
            Principal principal,
            @Header("simpSessionId") String sessionId) {
        signalingService.joinRoom(code, asStompPrincipal(principal), sessionId);
    }

    @MessageMapping("/room/{code}/leave")
    public void leave(
            @DestinationVariable String code,
            Principal principal,
            @Header("simpSessionId") String sessionId) {
        signalingService.leaveRoom(code, asStompPrincipal(principal), sessionId);
    }

    @MessageMapping("/room/{code}/signal")
    public void signal(
            @DestinationVariable String code,
            Principal principal,
            @Valid @Payload SignalMessage message) {
        signalingService.relaySignal(code, asStompPrincipal(principal), message);
    }

    @MessageMapping("/room/{code}/chat")
    public void chat(
            @DestinationVariable String code,
            Principal principal,
            @Valid @Payload ChatMessageRequest request) {
        signalingService.sendChat(code, asStompPrincipal(principal), request);
    }

    @MessageMapping("/room/{code}/reaction")
    public void reaction(
            @DestinationVariable String code,
            Principal principal,
            @Valid @Payload ReactionRequest request) {
        signalingService.sendReaction(code, asStompPrincipal(principal), request);
    }

    @MessageMapping("/room/{code}/raise-hand")
    public void raiseHand(
            @DestinationVariable String code,
            Principal principal,
            @Payload RaiseHandRequest request) {
        signalingService.raiseHand(code, asStompPrincipal(principal), request);
    }

    @MessageMapping("/room/{code}/media-state")
    public void mediaState(
            @DestinationVariable String code,
            Principal principal,
            @Payload MediaStateRequest request) {
        signalingService.updateMediaState(code, asStompPrincipal(principal), request);
    }

    @MessageMapping("/room/{code}/host-action")
    public void hostAction(
            @DestinationVariable String code,
            Principal principal,
            @Valid @Payload HostActionRequest request) {
        signalingService.handleHostAction(code, asStompPrincipal(principal), request);
    }

    @MessageExceptionHandler
    @SendToUser("/queue/errors")
    public Map<String, Object> handleSignalingException(Exception ex) {
        return Map.of(
                "error", ex.getClass().getSimpleName(),
                "message", ex.getMessage() != null ? ex.getMessage() : "Signaling error",
                "timestamp", Instant.now().toString());
    }

    private StompPrincipal asStompPrincipal(Principal principal) {
        if (principal instanceof StompPrincipal stompPrincipal) {
            return stompPrincipal;
        }
        throw new IllegalStateException("Unexpected WebSocket principal");
    }
}
