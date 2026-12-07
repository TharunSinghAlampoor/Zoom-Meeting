package com.zoomclone.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ChatMessageResponse {

    private Long id;
    private String meetingCode;
    private Long senderParticipantId;
    private String senderName;
    private Long recipientId;
    private String content;
    private Instant sentAt;
}
