package com.zoomclone.service;

import com.zoomclone.dto.CalendarDtos;
import com.zoomclone.dto.CreateMeetingRequest;
import com.zoomclone.dto.MeetingResponse;
import com.zoomclone.entity.CalendarEvent;
import com.zoomclone.entity.User;
import com.zoomclone.repository.CalendarEventRepository;
import com.zoomclone.repository.MeetingRepository;
import com.zoomclone.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class CalendarServiceTest {

    @Mock
    private CalendarEventRepository calendarEventRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private MeetingRepository meetingRepository;

    @Mock
    private MeetingService meetingService;

    @InjectMocks
    private CalendarService calendarService;

    @Test
    void createEvent_autoGeneratesMeetingCodeWhenRequested() {
        User owner = User.builder().id(10L).name("Alice").email("alice@example.com").build();
        Instant start = Instant.now().plus(2, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MINUTES);
        Instant end = start.plus(45, ChronoUnit.MINUTES);

        CalendarDtos.CreateCalendarEventRequest request = CalendarDtos.CreateCalendarEventRequest.builder()
                .title("Roadmap Review")
                .description("Q1 alignment")
                .startTime(start)
                .endTime(end)
                .generateMeetingCode(true)
                .build();

        when(userRepository.findById(10L)).thenReturn(Optional.of(owner));
        when(meetingService.createMeeting(eq(10L), any(CreateMeetingRequest.class)))
                .thenReturn(MeetingResponse.builder().meetingCode("123-456-7890").build());
        when(calendarEventRepository.save(any(CalendarEvent.class))).thenAnswer(inv -> {
            CalendarEvent ev = inv.getArgument(0);
            ev.setId(55L);
            ev.setCreatedAt(Instant.now());
            return ev;
        });

        CalendarDtos.CalendarEventDto result = calendarService.createEvent(10L, request);

        assertEquals(55L, result.getId());
        assertEquals(10L, result.getUserId());
        assertEquals("123-456-7890", result.getMeetingCode());

        ArgumentCaptor<CreateMeetingRequest> meetingCaptor = ArgumentCaptor.forClass(CreateMeetingRequest.class);
        verify(meetingService).createMeeting(eq(10L), meetingCaptor.capture());
        assertEquals(45, meetingCaptor.getValue().getDurationMinutes());
    }

    @Test
    void createEvent_leavesMeetingCodeNullWhenFlagFalse() {
        User owner = User.builder().id(10L).name("Alice").email("alice@example.com").build();
        Instant start = Instant.now().plus(3, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MINUTES);
        Instant end = start.plus(60, ChronoUnit.MINUTES);

        CalendarDtos.CreateCalendarEventRequest request = CalendarDtos.CreateCalendarEventRequest.builder()
                .title("Focus Block")
                .startTime(start)
                .endTime(end)
                .generateMeetingCode(false)
                .build();

        when(userRepository.findById(10L)).thenReturn(Optional.of(owner));
        when(calendarEventRepository.save(any(CalendarEvent.class))).thenAnswer(inv -> {
            CalendarEvent ev = inv.getArgument(0);
            ev.setId(56L);
            return ev;
        });

        CalendarDtos.CalendarEventDto result = calendarService.createEvent(10L, request);

        assertNull(result.getMeetingCode());
        verify(meetingService, never()).createMeeting(any(), any());
    }

    @Test
    void listEvents_validatesRangeAndMapsResults() {
        User owner = User.builder().id(10L).name("Alice").email("alice@example.com").build();
        Instant start = Instant.parse("2026-12-15T00:00:00Z");
        Instant end = Instant.parse("2026-12-16T00:00:00Z");

        when(calendarEventRepository.findForUserInRange(10L, start, end)).thenReturn(List.of(
                CalendarEvent.builder()
                        .id(1L)
                        .user(owner)
                        .title("Standup")
                        .startTime(Instant.parse("2026-12-15T09:00:00Z"))
                        .endTime(Instant.parse("2026-12-15T09:30:00Z"))
                        .build()
        ));

        List<CalendarDtos.CalendarEventDto> events = calendarService.listEvents(10L, start, end);
        assertEquals(1, events.size());
        assertEquals("Standup", events.get(0).getTitle());

        ResponseStatusException badRange = assertThrows(
                ResponseStatusException.class,
                () -> calendarService.listEvents(10L, end, start));
        assertEquals(HttpStatus.BAD_REQUEST, badRange.getStatusCode());
    }

    @Test
    void deleteEvent_enforcesOwnership() {
        User owner = User.builder().id(10L).name("Alice").email("alice@example.com").build();
        CalendarEvent event = CalendarEvent.builder().id(77L).user(owner).build();
        when(calendarEventRepository.findById(77L)).thenReturn(Optional.of(event));

        ResponseStatusException forbidden = assertThrows(
                ResponseStatusException.class,
                () -> calendarService.deleteEvent(99L, 77L));
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatusCode());
        verify(calendarEventRepository, never()).delete(any());

        calendarService.deleteEvent(10L, 77L);
        verify(calendarEventRepository).delete(event);
    }

    @Test
    void createEvent_pastStartTime_throwsBadRequest() {
        Instant start = Instant.now().minus(2, ChronoUnit.HOURS);
        Instant end = start.plus(60, ChronoUnit.MINUTES);

        CalendarDtos.CreateCalendarEventRequest request = CalendarDtos.CreateCalendarEventRequest.builder()
                .title("Past Morning Meeting")
                .startTime(start)
                .endTime(end)
                .generateMeetingCode(true)
                .build();

        ResponseStatusException err = assertThrows(
                ResponseStatusException.class,
                () -> calendarService.createEvent(10L, request));
        assertEquals(HttpStatus.BAD_REQUEST, err.getStatusCode());
        verify(meetingService, never()).createMeeting(any(), any());
        verify(calendarEventRepository, never()).save(any());
    }
}
