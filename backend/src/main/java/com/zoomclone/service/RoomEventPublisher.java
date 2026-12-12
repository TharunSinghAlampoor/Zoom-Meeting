package com.zoomclone.service;

/**
 * Publishes real-time room lifecycle events (recording, breakouts, polls) to STOMP subscribers.
 */
public interface RoomEventPublisher {

    void broadcastRoomEvent(String code, String type, Long participantId, String displayName, Object payload);

    default void sendUserHostAction(Long participantId, String meetingCode, String type, String displayName, Object payload) {
    }

    default void broadcastPollEvent(String code, String type, Long participantId, String displayName, Object payload) {
    }

    default void setBreakoutAssignment(Long participantId, String breakoutRoomCode) {
    }

    default void clearBreakoutAssignmentsForMeeting(String meetingCode) {
    }
}
