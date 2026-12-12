package com.zoomclone.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@JsonIgnoreProperties(ignoreUnknown = true)
public class UserPreferencesDto {

    @Builder.Default
    private GeneralSettings general = new GeneralSettings();

    @Builder.Default
    private VideoSettings video = new VideoSettings();

    @Builder.Default
    private AudioSettings audio = new AudioSettings();

    @Builder.Default
    private ChatSettings chat = new ChatSettings();

    @Builder.Default
    private NotificationSettings notifications = new NotificationSettings();

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class GeneralSettings {
        @Builder.Default
        private String theme = "light"; // light | dark | system
        @Builder.Default
        private String avatarTheme = "blue"; // blue | teal | violet | emerald | coral
        @Builder.Default
        private boolean showAvatars = true;
        @Builder.Default
        private boolean confirmLeave = true;
        @Builder.Default
        private boolean googleCalendarConnected = false;
        private String googleCalendarEmail;
        @Builder.Default
        private boolean autoAddGoogleEvents = false;
        private String googleLastSyncedAt;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class VideoSettings {
        @Builder.Default
        private boolean mirrorVideo = true;
        @Builder.Default
        private boolean hdVideo = true;
        @Builder.Default
        private boolean originalRatio = false;
        @Builder.Default
        private String fontSize = "medium"; // small | medium | large
        @Builder.Default
        private String subtitleSize = "small"; // small | medium | large
        @Builder.Default
        private boolean liveCaptionsEnabled = true;
        @Builder.Default
        private boolean touchUpAppearance = false;
        @Builder.Default
        private int touchUpLevel = 35;
        @Builder.Default
        private boolean lowLightAdjust = false;
        @Builder.Default
        private String virtualBackground = "none";
        private String customBackgroundUrl;
        @Builder.Default
        private String virtualAvatar = "none"; // none | classic | minimal-bot | studio | focus
        @Builder.Default
        private String videoFilter = "natural"; // natural | warm | cool | vivid | noir
        @Builder.Default
        private String videoEffect = "none"; // none | studio-light | vignette | frame-glow
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class AudioSettings {
        @Builder.Default
        private boolean autoJoinAudio = true;
        @Builder.Default
        private boolean muteMicOnJoin = false;
        @Builder.Default
        private boolean noiseSuppression = true;
        @Builder.Default
        private boolean echoCancellation = true;
        @Builder.Default
        private int inputVolume = 85;
        @Builder.Default
        private int outputVolume = 85;
        @Builder.Default
        private boolean playJoinLeaveChime = false;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class ChatSettings {
        @Builder.Default
        private String fontSize = "medium"; // small | medium | large
        @Builder.Default
        private String subtitleSize = "small"; // small | medium | large
        @Builder.Default
        private boolean liveCaptionsEnabled = true;
        @Builder.Default
        private boolean chatSound = true;
        @Builder.Default
        private boolean showPreviewInAlert = true;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class NotificationSettings {
        // In meeting alerts
        @Builder.Default
        private boolean inMeetingParticipantJoinLeave = true;
        @Builder.Default
        private boolean inMeetingWaitingRoomJoinLeave = true;
        @Builder.Default
        private boolean inMeetingHandRaiseLower = true;
        @Builder.Default
        private boolean inMeetingAudioMutedByHost = true;
        @Builder.Default
        private boolean inMeetingVideoStoppedByHost = true;
        @Builder.Default
        private boolean inMeetingScreenSharing = true;
        @Builder.Default
        private boolean inMeetingFileUpload = true;
        @Builder.Default
        private boolean inMeetingClosedCaptioning = true;
        @Builder.Default
        private boolean inMeetingLivestream = true;
        @Builder.Default
        private boolean inMeetingQaQuestion = true;
        @Builder.Default
        private boolean inMeetingQaAnswer = true;

        // Chat received alerts
        @Builder.Default
        private boolean chatImReceived = true;
        @Builder.Default
        private boolean chatPublicMeetingReceived = true;
        @Builder.Default
        private boolean chatPrivateMeetingReceived = true;

        // Meeting permissions alerts (without webinar/role labels)
        @Builder.Default
        private boolean permissionRecording = true;
        @Builder.Default
        private boolean permissionMeetingSecurity = true;
        @Builder.Default
        private boolean permissionModeration = true;
        @Builder.Default
        private boolean permissionRemoteControl = true;
        @Builder.Default
        private boolean permissionClosedCaptioning = true;
    }
}
