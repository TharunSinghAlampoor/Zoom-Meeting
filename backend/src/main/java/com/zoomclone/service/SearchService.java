package com.zoomclone.service;

import com.zoomclone.dto.CalendarDtos;
import com.zoomclone.dto.ChatChannelDtos;
import com.zoomclone.dto.HubDtos;
import com.zoomclone.dto.MeetingResponse;
import com.zoomclone.dto.SearchDtos;
import com.zoomclone.repository.CalendarEventRepository;
import com.zoomclone.repository.HubAssetRepository;
import com.zoomclone.repository.MeetingRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Locale;

@Service
@RequiredArgsConstructor
public class SearchService {

    private static final int MAX_SECTION_RESULTS = 8;

    private final MeetingRepository meetingRepository;
    private final CalendarEventRepository calendarEventRepository;
    private final ChatChannelService chatChannelService;
    private final HubAssetRepository hubAssetRepository;

    @Transactional(readOnly = true)
    public SearchDtos.GlobalSearchResponse searchAll(Long userId, String rawQuery) {
        String trimmed = rawQuery == null ? "" : rawQuery.trim();
        if (trimmed.isEmpty()) {
            return SearchDtos.GlobalSearchResponse.builder()
                    .query("")
                    .meetings(List.of())
                    .events(List.of())
                    .channels(List.of())
                    .assets(List.of())
                    .build();
        }
        String needle = trimmed.toLowerCase(Locale.ROOT);

        List<MeetingResponse> meetings = meetingRepository
                .findAllForUser(userId, PageRequest.of(0, 50))
                .getContent()
                .stream()
                .filter(m -> containsIgnoreCase(m.getTitle(), needle)
                        || containsIgnoreCase(m.getMeetingCode(), needle))
                .limit(MAX_SECTION_RESULTS)
                .map(m -> MeetingResponse.from(m, userId))
                .toList();

        List<CalendarDtos.CalendarEventDto> events = calendarEventRepository
                .findForUserInRange(userId, null, null)
                .stream()
                .filter(e -> containsIgnoreCase(e.getTitle(), needle)
                        || containsIgnoreCase(e.getDescription(), needle)
                        || containsIgnoreCase(e.getMeetingCode(), needle))
                .limit(MAX_SECTION_RESULTS)
                .map(CalendarDtos.CalendarEventDto::from)
                .toList();

        List<ChatChannelDtos.ChatChannelDto> channels = chatChannelService
                .listChannels(userId)
                .stream()
                .filter(c -> containsIgnoreCase(c.getName(), needle))
                .limit(MAX_SECTION_RESULTS)
                .toList();

        List<HubDtos.HubAssetDto> assets = hubAssetRepository
                .findForUserByOptionalType(userId, null)
                .stream()
                .filter(h -> containsIgnoreCase(h.getTitle(), needle)
                        || (h.getType() != null && h.getType().name().toLowerCase(Locale.ROOT).contains(needle)))
                .limit(MAX_SECTION_RESULTS)
                .map(HubDtos.HubAssetDto::from)
                .toList();

        return SearchDtos.GlobalSearchResponse.builder()
                .query(trimmed)
                .meetings(meetings)
                .events(events)
                .channels(channels)
                .assets(assets)
                .build();
    }

    private static boolean containsIgnoreCase(String value, String lowerNeedle) {
        return value != null && value.toLowerCase(Locale.ROOT).contains(lowerNeedle);
    }
}
