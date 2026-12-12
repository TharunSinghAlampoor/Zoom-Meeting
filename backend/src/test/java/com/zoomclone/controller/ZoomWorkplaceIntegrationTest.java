package com.zoomclone.controller;

import com.zoomclone.dto.AuthResponse;
import com.zoomclone.dto.CalendarDtos;
import com.zoomclone.dto.ChatChannelDtos;
import com.zoomclone.dto.HubDtos;
import com.zoomclone.dto.LoginRequest;
import com.zoomclone.dto.RegisterRequest;
import com.zoomclone.dto.SchedulerDtos;
import com.zoomclone.dto.SearchDtos;
import com.zoomclone.dto.UserResponse;
import com.zoomclone.entity.ChatChannel;
import com.zoomclone.entity.HubAsset;
import com.zoomclone.entity.SchedulerBooking;
import com.zoomclone.security.RateLimitFilter;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("dev")
class ZoomWorkplaceIntegrationTest {

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private RateLimitFilter rateLimitFilter;

    private final List<Long> createdUserIds = new ArrayList<>();
    private final List<String> createdMeetingCodes = new ArrayList<>();
    private final List<Long> createdChannelIds = new ArrayList<>();

    @BeforeEach
    void resetRateLimits() {
        rateLimitFilter.clearBuckets();
    }

    @AfterEach
    void cleanup() {
        rateLimitFilter.clearBuckets();
        for (Long channelId : createdChannelIds) {
            jdbcTemplate.update("DELETE FROM chat_channel_messages WHERE channel_id = ?", channelId);
            jdbcTemplate.update("DELETE FROM chat_channel_members WHERE channel_id = ?", channelId);
            jdbcTemplate.update("DELETE FROM chat_channels WHERE id = ?", channelId);
        }
        createdChannelIds.clear();

        for (String code : createdMeetingCodes) {
            List<Long> ids = jdbcTemplate.queryForList("SELECT id FROM meetings WHERE meeting_code = ?", Long.class, code);
            for (Long id : ids) {
                jdbcTemplate.update("DELETE FROM meeting_participants WHERE meeting_id = ?", id);
                jdbcTemplate.update("DELETE FROM meetings WHERE id = ?", id);
            }
        }
        createdMeetingCodes.clear();

        for (Long userId : createdUserIds) {
            jdbcTemplate.update(
                    "DELETE FROM scheduler_bookings WHERE booking_page_id IN (SELECT id FROM scheduler_booking_pages WHERE user_id = ?)",
                    userId);
            jdbcTemplate.update("DELETE FROM scheduler_booking_pages WHERE user_id = ?", userId);
            jdbcTemplate.update("DELETE FROM hub_assets WHERE user_id = ?", userId);
            jdbcTemplate.update("DELETE FROM calendar_events WHERE user_id = ?", userId);
            jdbcTemplate.update("DELETE FROM refresh_tokens WHERE user_id = ?", userId);
            jdbcTemplate.update("DELETE FROM users WHERE id = ?", userId);
        }
        createdUserIds.clear();
    }

    @Test
    void workplaceApis_enforceAuthValidationAndFullPersistenceFlows() {
        // 1. All authenticated workplace endpoints reject anonymous requests, while POST /api/scheduler/bookings is public
        assertEquals(HttpStatus.UNAUTHORIZED, restTemplate.getForEntity("/api/calendar/events", String.class).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, restTemplate.getForEntity("/api/hub/assets", String.class).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, restTemplate.getForEntity("/api/scheduler/pages", String.class).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, restTemplate.getForEntity("/api/scheduler/bookings", String.class).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, restTemplate.getForEntity("/api/chat/channels", String.class).getStatusCode());

        AuthResponse alice = registerUser("Alice Workplace");
        AuthResponse bob = registerUser("Bob Workplace");
        AuthResponse outsider = registerUser("Charlie Outsider");

        HttpHeaders aliceHeaders = bearerHeaders(alice.getAccessToken());
        HttpHeaders bobHeaders = bearerHeaders(bob.getAccessToken());
        HttpHeaders outsiderHeaders = bearerHeaders(outsider.getAccessToken());

        // 2. Calendar flow: create event with generated meeting code -> query range -> delete
        Instant start = Instant.now().plus(2, ChronoUnit.DAYS).truncatedTo(ChronoUnit.SECONDS);
        Instant end = start.plus(45, ChronoUnit.MINUTES);
        ResponseEntity<CalendarDtos.CalendarEventDto> calResp = restTemplate.exchange(
                "/api/calendar/events",
                HttpMethod.POST,
                new HttpEntity<>(CalendarDtos.CreateCalendarEventRequest.builder()
                        .title("Design Sync")
                        .description("Sprint planning")
                        .startTime(start)
                        .endTime(end)
                        .generateMeetingCode(true)
                        .build(), aliceHeaders),
                CalendarDtos.CalendarEventDto.class);
        assertEquals(HttpStatus.CREATED, calResp.getStatusCode());
        CalendarDtos.CalendarEventDto calEvent = calResp.getBody();
        assertNotNull(calEvent);
        assertNotNull(calEvent.getMeetingCode());
        createdMeetingCodes.add(calEvent.getMeetingCode());

        ResponseEntity<List<CalendarDtos.CalendarEventDto>> listCal = restTemplate.exchange(
                "/api/calendar/events?start={start}&end={end}",
                HttpMethod.GET,
                new HttpEntity<>(aliceHeaders),
                new ParameterizedTypeReference<>() {},
                start.minus(1, ChronoUnit.HOURS).toString(),
                end.plus(1, ChronoUnit.HOURS).toString());
        assertEquals(HttpStatus.OK, listCal.getStatusCode());
        assertNotNull(listCal.getBody());
        assertEquals(1, listCal.getBody().size());
        assertEquals(calEvent.getMeetingCode(), listCal.getBody().get(0).getMeetingCode());

        // 3. Hub flow: create note -> filter by type -> get -> update -> delete
        ResponseEntity<HubDtos.HubAssetDto> hubCreate = restTemplate.exchange(
                "/api/hub/assets",
                HttpMethod.POST,
                new HttpEntity<>(HubDtos.CreateHubAssetRequest.builder()
                        .title("Project Spec")
                        .type(HubAsset.AssetType.DOCUMENT)
                        .contentJson("{\"blocks\":[\"intro\"]}")
                        .build(), aliceHeaders),
                HubDtos.HubAssetDto.class);
        assertEquals(HttpStatus.CREATED, hubCreate.getStatusCode());
        Long assetId = hubCreate.getBody().getId();

        ResponseEntity<HubDtos.HubAssetDto> hubGet = restTemplate.exchange(
                "/api/hub/assets/" + assetId,
                HttpMethod.GET,
                new HttpEntity<>(aliceHeaders),
                HubDtos.HubAssetDto.class);
        assertEquals(HttpStatus.OK, hubGet.getStatusCode());
        assertEquals("Project Spec", hubGet.getBody().getTitle());

        ResponseEntity<List<HubDtos.HubAssetDto>> hubList = restTemplate.exchange(
                "/api/hub/assets?type=DOCUMENT",
                HttpMethod.GET,
                new HttpEntity<>(aliceHeaders),
                new ParameterizedTypeReference<>() {});
        assertEquals(HttpStatus.OK, hubList.getStatusCode());
        assertEquals(1, hubList.getBody().size());

        ResponseEntity<HubDtos.HubAssetDto> hubUpdate = restTemplate.exchange(
                "/api/hub/assets/" + assetId,
                HttpMethod.PUT,
                new HttpEntity<>(HubDtos.UpdateHubAssetRequest.builder()
                        .title("Project Spec Final")
                        .contentJson("{\"blocks\":[\"updated\"]}")
                        .build(), aliceHeaders),
                HubDtos.HubAssetDto.class);
        assertEquals(HttpStatus.OK, hubUpdate.getStatusCode());
        assertEquals("Project Spec Final", hubUpdate.getBody().getTitle());

        // 4. Scheduler flow: host creates booking page -> anonymous client books -> conflict on same slot -> host lists
        String uniqueSlug = "intro-" + UUID.randomUUID().toString().substring(0, 8);
        ResponseEntity<SchedulerDtos.BookingPageDto> pageResp = restTemplate.exchange(
                "/api/scheduler/pages",
                HttpMethod.POST,
                new HttpEntity<>(SchedulerDtos.CreateBookingPageRequest.builder()
                        .title("1-on-1 Intro")
                        .slug(uniqueSlug)
                        .durationMinutes(30)
                        .build(), aliceHeaders),
                SchedulerDtos.BookingPageDto.class);
        assertEquals(HttpStatus.CREATED, pageResp.getStatusCode());

        ResponseEntity<List<SchedulerDtos.BookingPageDto>> listPages = restTemplate.exchange(
                "/api/scheduler/pages",
                HttpMethod.GET,
                new HttpEntity<>(aliceHeaders),
                new ParameterizedTypeReference<>() {});
        assertEquals(HttpStatus.OK, listPages.getStatusCode());
        assertEquals(1, listPages.getBody().size());
        assertEquals(uniqueSlug, listPages.getBody().get(0).getSlug());

        Instant bookingSlot = Instant.now().plus(3, ChronoUnit.DAYS).truncatedTo(ChronoUnit.SECONDS);
        SchedulerDtos.CreateBookingRequest publicBookingReq = SchedulerDtos.CreateBookingRequest.builder()
                .slug(uniqueSlug)
                .clientName("External Prospect")
                .clientEmail("prospect@example.com")
                .startTime(bookingSlot)
                .build();
        ResponseEntity<SchedulerDtos.BookingDto> publicBookingResp =
                restTemplate.postForEntity("/api/scheduler/bookings", publicBookingReq, SchedulerDtos.BookingDto.class);
        assertEquals(HttpStatus.CREATED, publicBookingResp.getStatusCode());
        assertEquals(SchedulerBooking.Status.CONFIRMED, publicBookingResp.getBody().getStatus());

        ResponseEntity<String> duplicateSlotResp =
                restTemplate.postForEntity("/api/scheduler/bookings", publicBookingReq, String.class);
        assertEquals(HttpStatus.CONFLICT, duplicateSlotResp.getStatusCode());

        ResponseEntity<List<SchedulerDtos.BookingDto>> ownerBookings = restTemplate.exchange(
                "/api/scheduler/bookings",
                HttpMethod.GET,
                new HttpEntity<>(aliceHeaders),
                new ParameterizedTypeReference<>() {});
        assertEquals(HttpStatus.OK, ownerBookings.getStatusCode());
        assertEquals(1, ownerBookings.getBody().size());

        // 5. Team Chat Channel flow: Alice creates channel inviting Bob -> both read/write -> Outsider forbidden
        ResponseEntity<ChatChannelDtos.ChatChannelDto> chanResp = restTemplate.exchange(
                "/api/chat/channels",
                HttpMethod.POST,
                new HttpEntity<>(ChatChannelDtos.CreateChatChannelRequest.builder()
                        .name("Launch War Room")
                        .type(ChatChannel.ChannelType.SPACE)
                        .memberIds(List.of(bob.getUser().getId()))
                        .build(), aliceHeaders),
                ChatChannelDtos.ChatChannelDto.class);
        assertEquals(HttpStatus.CREATED, chanResp.getStatusCode());
        Long channelId = chanResp.getBody().getId();
        createdChannelIds.add(channelId);
        assertEquals(2L, chanResp.getBody().getMemberCount());

        ResponseEntity<List<ChatChannelDtos.ChatChannelDto>> bobChannels = restTemplate.exchange(
                "/api/chat/channels",
                HttpMethod.GET,
                new HttpEntity<>(bobHeaders),
                new ParameterizedTypeReference<>() {});
        assertEquals(HttpStatus.OK, bobChannels.getStatusCode());
        assertTrue(bobChannels.getBody().stream().anyMatch(c -> c.getId().equals(channelId)));

        ResponseEntity<ChatChannelDtos.ChannelMessageDto> msgResp = restTemplate.exchange(
                "/api/chat/channels/" + channelId + "/messages",
                HttpMethod.POST,
                new HttpEntity<>(ChatChannelDtos.SendChannelMessageRequest.builder()
                        .content("Ready for launch!")
                        .build(), bobHeaders),
                ChatChannelDtos.ChannelMessageDto.class);
        assertEquals(HttpStatus.CREATED, msgResp.getStatusCode());

        ResponseEntity<List<ChatChannelDtos.ChannelMessageDto>> historyResp = restTemplate.exchange(
                "/api/chat/channels/" + channelId + "/messages",
                HttpMethod.GET,
                new HttpEntity<>(aliceHeaders),
                new ParameterizedTypeReference<>() {});
        assertEquals(HttpStatus.OK, historyResp.getStatusCode());
        assertEquals(1, historyResp.getBody().size());
        assertEquals("Ready for launch!", historyResp.getBody().get(0).getContent());

        ResponseEntity<String> outsiderRead = restTemplate.exchange(
                "/api/chat/channels/" + channelId + "/messages",
                HttpMethod.GET,
                new HttpEntity<>(outsiderHeaders),
                String.class);
        assertEquals(HttpStatus.FORBIDDEN, outsiderRead.getStatusCode());

        // 6. Validation errors return 400 Bad Request
        ResponseEntity<String> invalidBooking = restTemplate.postForEntity(
                "/api/scheduler/bookings",
                SchedulerDtos.CreateBookingRequest.builder()
                        .slug(uniqueSlug)
                        .clientName("")
                        .clientEmail("not-an-email")
                        .startTime(bookingSlot)
                        .build(),
                String.class);
        assertEquals(HttpStatus.BAD_REQUEST, invalidBooking.getStatusCode());

        // Verify delete event + delete asset work cleanly
        // 6. Global search endpoint + Google Calendar .ics export/import + public scheduler lookup + security headers
        ResponseEntity<SearchDtos.GlobalSearchResponse> searchResp = restTemplate.exchange(
                "/api/search?q=Design",
                HttpMethod.GET,
                new HttpEntity<>(aliceHeaders),
                SearchDtos.GlobalSearchResponse.class);
        assertEquals(HttpStatus.OK, searchResp.getStatusCode());
        assertNotNull(searchResp.getBody());
        assertTrue(!searchResp.getBody().getMeetings().isEmpty());
        assertTrue(!searchResp.getBody().getEvents().isEmpty());
        assertEquals("nosniff", searchResp.getHeaders().getFirst("X-Content-Type-Options"));
        assertNotNull(searchResp.getHeaders().getFirst("Referrer-Policy"));

        ResponseEntity<SchedulerDtos.BookingPageDto> publicPageResp = restTemplate.getForEntity(
                "/api/scheduler/public/" + uniqueSlug,
                SchedulerDtos.BookingPageDto.class);
        assertEquals(HttpStatus.OK, publicPageResp.getStatusCode());
        assertNotNull(publicPageResp.getBody());
        assertEquals("Alice Workplace", publicPageResp.getBody().getHostName());

        ResponseEntity<String> eventIcsResp = restTemplate.exchange(
                "/api/calendar/events/" + calEvent.getId() + "/ics",
                HttpMethod.GET,
                new HttpEntity<>(aliceHeaders),
                String.class);
        assertEquals(HttpStatus.OK, eventIcsResp.getStatusCode());
        assertNotNull(eventIcsResp.getBody());
        assertTrue(eventIcsResp.getBody().contains("BEGIN:VCALENDAR"));
        assertTrue(eventIcsResp.getBody().contains("SUMMARY:Design Sync"));

        String sampleIcs = """
                BEGIN:VCALENDAR
                VERSION:2.0
                BEGIN:VEVENT
                SUMMARY:Google Sync Future Review
                DESCRIPTION:Imported from Google Calendar
                DTSTART:20280115T100000Z
                DTEND:20280115T110000Z
                END:VEVENT
                BEGIN:VEVENT
                SUMMARY:Old Past Event Should Skip
                DTSTART:20200101T100000Z
                DTEND:20200101T110000Z
                END:VEVENT
                END:VCALENDAR
                """;
        ResponseEntity<CalendarDtos.ImportIcsResponse> importResp = restTemplate.exchange(
                "/api/calendar/import-ics",
                HttpMethod.POST,
                new HttpEntity<>(CalendarDtos.ImportIcsRequest.builder().icsContent(sampleIcs).build(), aliceHeaders),
                CalendarDtos.ImportIcsResponse.class);
        assertEquals(HttpStatus.OK, importResp.getStatusCode());
        assertNotNull(importResp.getBody());
        assertEquals(1, importResp.getBody().getImportedCount());
        assertEquals(1, importResp.getBody().getSkippedPastCount());

        ResponseEntity<Void> delCal = restTemplate.exchange(
                "/api/calendar/events/" + calEvent.getId(),
                HttpMethod.DELETE,
                new HttpEntity<>(aliceHeaders),
                Void.class);
        assertEquals(HttpStatus.NO_CONTENT, delCal.getStatusCode());

        ResponseEntity<Void> delHub = restTemplate.exchange(
                "/api/hub/assets/" + assetId,
                HttpMethod.DELETE,
                new HttpEntity<>(aliceHeaders),
                Void.class);
        assertEquals(HttpStatus.NO_CONTENT, delHub.getStatusCode());
        assertTrue(true);
    }

    private AuthResponse registerUser(String name) {
        String email = "wp-" + UUID.randomUUID() + "@example.com";
        RegisterRequest regReq = new RegisterRequest(name, email, "Password123!");
        ResponseEntity<UserResponse> regResp = restTemplate.exchange(
                "/api/auth/register",
                HttpMethod.POST,
                new HttpEntity<>(regReq, xffHeaders()),
                UserResponse.class);
        assertEquals(HttpStatus.CREATED, regResp.getStatusCode());
        assertNotNull(regResp.getBody());
        createdUserIds.add(regResp.getBody().getId());

        ResponseEntity<AuthResponse> loginResp = restTemplate.exchange(
                "/api/auth/login",
                HttpMethod.POST,
                new HttpEntity<>(new LoginRequest(email, "Password123!"), xffHeaders()),
                AuthResponse.class);
        assertEquals(HttpStatus.OK, loginResp.getStatusCode());
        assertNotNull(loginResp.getBody());
        return loginResp.getBody();
    }

    private static HttpHeaders bearerHeaders(String token) {
        HttpHeaders headers = xffHeaders();
        headers.setBearerAuth(token);
        return headers;
    }

    private static HttpHeaders xffHeaders() {
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-Forwarded-For", "198.51.100." + (10 + Math.abs(UUID.randomUUID().hashCode() % 200)));
        return headers;
    }
}
