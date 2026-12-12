package com.zoomclone.service;

import com.zoomclone.dto.RoomParticipantDto;
import com.zoomclone.entity.MeetingParticipant;

import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

public class Room {

    public record JoinResult(
            List<RoomParticipantDto> existingPeers,
            List<RoomParticipantDto> allParticipants) {
    }

    private final String meetingCode;
    private final ConcurrentHashMap<Long, RoomParticipantState> participants = new ConcurrentHashMap<>();

    public Room(String meetingCode) {
        this.meetingCode = meetingCode;
    }

    public String getMeetingCode() {
        return meetingCode;
    }

    public synchronized JoinResult join(RoomParticipantDto incoming) {
        List<RoomParticipantDto> existingPeers = participants.values().stream()
                .filter(p -> !p.id.equals(incoming.getId()))
                .sorted(Comparator.comparing(p -> p.id))
                .map(RoomParticipantState::toDto)
                .toList();

        participants.put(incoming.getId(), RoomParticipantState.from(incoming));

        List<RoomParticipantDto> allParticipants = getParticipants();
        return new JoinResult(existingPeers, allParticipants);
    }

    public synchronized Optional<RoomParticipantDto> removeParticipant(Long participantId) {
        RoomParticipantState removed = participants.remove(participantId);
        return Optional.ofNullable(removed).map(RoomParticipantState::toDto);
    }

    public synchronized boolean isEmpty() {
        return participants.isEmpty();
    }

    public boolean containsParticipant(Long participantId) {
        return participantId != null && participants.containsKey(participantId);
    }

    public synchronized Optional<RoomParticipantDto> getParticipant(Long participantId) {
        return Optional.ofNullable(participants.get(participantId)).map(RoomParticipantState::toDto);
    }

    public synchronized List<RoomParticipantDto> getParticipants() {
        return participants.values().stream()
                .sorted(Comparator.comparing(p -> p.id))
                .map(RoomParticipantState::toDto)
                .toList();
    }

    public synchronized RoomParticipantDto updateMediaState(
            Long participantId,
            Boolean micEnabled,
            Boolean cameraEnabled) {
        return updateMediaState(participantId, micEnabled, cameraEnabled, null);
    }

    public synchronized RoomParticipantDto updateMediaState(
            Long participantId,
            Boolean micEnabled,
            Boolean cameraEnabled,
            Boolean screenSharing) {
        RoomParticipantState state = requireParticipant(participantId);
        if (Boolean.TRUE.equals(micEnabled) && state.mutedByHost) {
            throw new IllegalStateException("Microphone is locked muted by host");
        }
        if (micEnabled != null) {
            state.micEnabled = micEnabled;
        }
        if (cameraEnabled != null) {
            state.cameraEnabled = cameraEnabled;
        }
        if (screenSharing != null) {
            state.screenSharing = screenSharing;
        }
        return state.toDto();
    }

    public synchronized RoomParticipantDto setHandRaised(Long participantId, boolean raised) {
        RoomParticipantState state = requireParticipant(participantId);
        state.handRaised = raised;
        return state.toDto();
    }

    public synchronized RoomParticipantDto mute(Long participantId) {
        RoomParticipantState state = requireParticipant(participantId);
        state.micEnabled = false;
        state.mutedByHost = true;
        return state.toDto();
    }

    public synchronized RoomParticipantDto unmute(Long participantId) {
        RoomParticipantState state = requireParticipant(participantId);
        state.mutedByHost = false;
        state.micEnabled = true;
        return state.toDto();
    }

    public synchronized List<RoomParticipantDto> muteAllExcept(Long actorParticipantId) {
        for (RoomParticipantState state : participants.values()) {
            if (!state.id.equals(actorParticipantId)) {
                state.micEnabled = false;
                state.mutedByHost = true;
            }
        }
        return getParticipants();
    }

    public synchronized List<RoomParticipantDto> lowerAllHands() {
        for (RoomParticipantState state : participants.values()) {
            state.handRaised = false;
        }
        return getParticipants();
    }

    public synchronized RoomParticipantDto updateRole(Long participantId, MeetingParticipant.Role role) {
        RoomParticipantState state = requireParticipant(participantId);
        state.role = role;
        return state.toDto();
    }

    private RoomParticipantState requireParticipant(Long participantId) {
        RoomParticipantState state = participants.get(participantId);
        if (state == null) {
            throw new IllegalStateException("Participant is not in the room: " + participantId);
        }
        return state;
    }

    private static final class RoomParticipantState {
        private final Long id;
        private final String displayName;
        private MeetingParticipant.Role role;
        private boolean micEnabled;
        private boolean cameraEnabled;
        private boolean handRaised;
        private boolean mutedByHost;
        private boolean screenSharing;

        private RoomParticipantState(
                Long id,
                String displayName,
                MeetingParticipant.Role role,
                boolean micEnabled,
                boolean cameraEnabled,
                boolean handRaised,
                boolean mutedByHost,
                boolean screenSharing) {
            this.id = id;
            this.displayName = displayName;
            this.role = role;
            this.micEnabled = micEnabled;
            this.cameraEnabled = cameraEnabled;
            this.handRaised = handRaised;
            this.mutedByHost = mutedByHost;
            this.screenSharing = screenSharing;
        }

        private static RoomParticipantState from(RoomParticipantDto dto) {
            return new RoomParticipantState(
                    dto.getId(),
                    dto.getDisplayName(),
                    dto.getRole(),
                    dto.isMicEnabled(),
                    dto.isCameraEnabled(),
                    dto.isHandRaised(),
                    dto.isMutedByHost(),
                    dto.isScreenSharing());
        }

        private RoomParticipantDto toDto() {
            return RoomParticipantDto.builder()
                    .id(id)
                    .displayName(displayName)
                    .role(role)
                    .micEnabled(micEnabled)
                    .cameraEnabled(cameraEnabled)
                    .handRaised(handRaised)
                    .mutedByHost(mutedByHost)
                    .screenSharing(screenSharing)
                    .build();
        }
    }
}
