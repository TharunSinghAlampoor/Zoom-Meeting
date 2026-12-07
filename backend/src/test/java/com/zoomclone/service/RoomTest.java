package com.zoomclone.service;

import com.zoomclone.dto.RoomParticipantDto;
import com.zoomclone.entity.MeetingParticipant;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class RoomTest {

    @Test
    void joinAndRemove_tracksExistingPeersAndEmptyState() {
        Room room = new Room("123-456-7890");

        RoomParticipantDto host = RoomParticipantDto.builder()
                .id(1L)
                .displayName("Alice")
                .role(MeetingParticipant.Role.HOST)
                .micEnabled(true)
                .cameraEnabled(true)
                .handRaised(false)
                .build();
        RoomParticipantDto guest = RoomParticipantDto.builder()
                .id(2L)
                .displayName("Bob")
                .role(MeetingParticipant.Role.PARTICIPANT)
                .micEnabled(true)
                .cameraEnabled(false)
                .handRaised(false)
                .build();

        Room.JoinResult firstJoin = room.join(host);
        assertThat(firstJoin.existingPeers()).isEmpty();
        assertThat(firstJoin.allParticipants()).hasSize(1);
        assertThat(room.isEmpty()).isFalse();

        Room.JoinResult secondJoin = room.join(guest);
        assertThat(secondJoin.existingPeers()).extracting(RoomParticipantDto::getId).containsExactly(1L);
        assertThat(secondJoin.allParticipants()).extracting(RoomParticipantDto::getId).containsExactly(1L, 2L);

        room.removeParticipant(1L);
        assertThat(room.isEmpty()).isFalse();
        assertThat(room.getParticipants()).extracting(RoomParticipantDto::getId).containsExactly(2L);

        room.removeParticipant(2L);
        assertThat(room.isEmpty()).isTrue();
    }

    @Test
    void mediaState_handRaised_muteAll_andPromote_updateRoomState() {
        Room room = new Room("123-456-7890");
        room.join(RoomParticipantDto.builder()
                .id(1L)
                .displayName("Host")
                .role(MeetingParticipant.Role.HOST)
                .micEnabled(true)
                .cameraEnabled(true)
                .handRaised(false)
                .build());
        room.join(RoomParticipantDto.builder()
                .id(2L)
                .displayName("Guest")
                .role(MeetingParticipant.Role.PARTICIPANT)
                .micEnabled(true)
                .cameraEnabled(true)
                .handRaised(false)
                .build());

        RoomParticipantDto updatedMedia = room.updateMediaState(2L, null, false);
        assertThat(updatedMedia.isMicEnabled()).isTrue();
        assertThat(updatedMedia.isCameraEnabled()).isFalse();

        RoomParticipantDto raised = room.setHandRaised(2L, true);
        assertThat(raised.isHandRaised()).isTrue();

        List<RoomParticipantDto> afterMuteAll = room.muteAllExcept(1L);
        assertThat(afterMuteAll).anySatisfy(p -> {
            assertThat(p.getId()).isEqualTo(1L);
            assertThat(p.isMicEnabled()).isTrue();
        });
        assertThat(afterMuteAll).anySatisfy(p -> {
            assertThat(p.getId()).isEqualTo(2L);
            assertThat(p.isMicEnabled()).isFalse();
        });

        RoomParticipantDto promoted = room.updateRole(2L, MeetingParticipant.Role.CO_HOST);
        assertThat(promoted.getRole()).isEqualTo(MeetingParticipant.Role.CO_HOST);
    }
}
