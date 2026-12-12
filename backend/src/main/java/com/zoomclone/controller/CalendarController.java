package com.zoomclone.controller;

import com.zoomclone.dto.CalendarDtos;
import com.zoomclone.security.SecurityUtils;
import com.zoomclone.service.CalendarService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;

@RestController
@RequestMapping("/api/calendar")
@RequiredArgsConstructor
@Tag(name = "Calendar", description = "Workplace calendar events with optional meeting code generation")
public class CalendarController {

    private final CalendarService calendarService;

    @Value("${app.email.frontend-base-url:http://localhost:3000}")
    private String frontendBaseUrl;

    @GetMapping("/events")
    @Operation(summary = "List calendar events", description = "Lists user calendar events optionally bounded by start and end timestamps")
    public ResponseEntity<List<CalendarDtos.CalendarEventDto>> listEvents(
            Authentication authentication,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant start,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant end) {
        return ResponseEntity.ok(calendarService.listEvents(SecurityUtils.extractUserId(authentication), start, end));
    }

    @PostMapping("/events")
    @Operation(summary = "Create calendar event", description = "Creates a calendar event and optionally generates a linked Zoom meeting")
    public ResponseEntity<CalendarDtos.CalendarEventDto> createEvent(
            Authentication authentication,
            @Valid @RequestBody CalendarDtos.CreateCalendarEventRequest request) {
        CalendarDtos.CalendarEventDto created =
                calendarService.createEvent(SecurityUtils.extractUserId(authentication), request);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @DeleteMapping("/events/{id}")
    @Operation(summary = "Delete calendar event", description = "Deletes an owned calendar event")
    public ResponseEntity<Void> deleteEvent(
            Authentication authentication,
            @PathVariable Long id) {
        calendarService.deleteEvent(SecurityUtils.extractUserId(authentication), id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/events/{id}/ics")
    @Operation(summary = "Export event ICS", description = "Downloads an .ics calendar file compatible with Google Calendar")
    public ResponseEntity<String> exportEventIcs(
            Authentication authentication,
            @PathVariable Long id) {
        String ics = calendarService.exportEventIcs(
                SecurityUtils.extractUserId(authentication), id, frontendBaseUrl);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"zoom-event-" + id + ".ics\"")
                .contentType(MediaType.parseMediaType("text/calendar; charset=utf-8"))
                .body(ics);
    }

    @GetMapping("/export.ics")
    @Operation(summary = "Export calendar ICS", description = "Downloads all upcoming events as a Google Calendar compatible .ics file")
    public ResponseEntity<String> exportAllIcs(Authentication authentication) {
        String ics = calendarService.exportAllEventsIcs(
                SecurityUtils.extractUserId(authentication), frontendBaseUrl);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"zoom-calendar.ics\"")
                .contentType(MediaType.parseMediaType("text/calendar; charset=utf-8"))
                .body(ics);
    }

    @PostMapping("/import-ics")
    @Operation(summary = "Import Google Calendar ICS", description = "Imports upcoming events from an exported Google Calendar .ics file")
    public ResponseEntity<CalendarDtos.ImportIcsResponse> importIcs(
            Authentication authentication,
            @Valid @RequestBody CalendarDtos.ImportIcsRequest request) {
        return ResponseEntity.ok(calendarService.importIcs(
                SecurityUtils.extractUserId(authentication), request.getIcsContent()));
    }
}
