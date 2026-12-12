package com.zoomclone.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

public final class SearchDtos {

    private SearchDtos() {
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class GlobalSearchResponse {
        private String query;
        private List<MeetingResponse> meetings;
        private List<CalendarDtos.CalendarEventDto> events;
        private List<ChatChannelDtos.ChatChannelDto> channels;
        private List<HubDtos.HubAssetDto> assets;
    }
}
