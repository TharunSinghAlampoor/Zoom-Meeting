package com.zoomclone.security;

import lombok.Getter;

import java.security.Principal;

@Getter
public class StompPrincipal implements Principal {

    private final Long participantId;
    private final Long userId;
    private final String tokenType;
    private final String meetingCode;
    private final boolean waiting;
    private final String name;

    public StompPrincipal(Long participantId, Long userId, String tokenType, String meetingCode) {
        this(participantId, userId, tokenType, meetingCode, false);
    }

    public StompPrincipal(Long participantId, Long userId, String tokenType, String meetingCode, boolean waiting) {
        this.participantId = participantId;
        this.userId = userId;
        this.tokenType = tokenType;
        this.meetingCode = meetingCode;
        this.waiting = waiting;
        this.name = participantId != null ? String.valueOf(participantId) : String.valueOf(userId);
    }
}
