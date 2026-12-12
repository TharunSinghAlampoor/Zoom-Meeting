package com.zoomclone.service;

import com.zoomclone.dto.CalendarDtos;
import com.zoomclone.dto.CreateMeetingRequest;
import com.zoomclone.dto.MeetingResponse;
import com.zoomclone.entity.CalendarEvent;
import com.zoomclone.entity.User;
import com.zoomclone.repository.CalendarEventRepository;
import com.zoomclone.repository.MeetingRepository;
import com.zoomclone.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
@RequiredArgsConstructor
public class CalendarService {

    private final CalendarEventRepository calendarEventRepository;
    private final UserRepository userRepository;
    private final MeetingRepository meetingRepository;
    private final MeetingService meetingService;

    @Transactional(readOnly = true)
    public List<CalendarDtos.CalendarEventDto> listEvents(Long userId, Instant start, Instant end) {
        if (start != null && end != null && end.isBefore(start)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "End time cannot be before start time");
        }
        return calendarEventRepository.findForUserInRange(userId, start, end)
                .stream()
                .map(CalendarDtos.CalendarEventDto::from)
                .toList();
    }

    @Transactional
    public CalendarDtos.CalendarEventDto createEvent(
            Long userId,
            CalendarDtos.CreateCalendarEventRequest request) {
        if (!request.getEndTime().isAfter(request.getStartTime())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "End time must be after start time");
        }
        if (request.getStartTime().isBefore(Instant.now().minusSeconds(60))) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Meeting date and start time cannot be in the past");
        }

        User owner = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found"));

        String resolvedMeetingCode = resolveMeetingCode(userId, request);

        CalendarEvent event = CalendarEvent.builder()
                .user(owner)
                .title(request.getTitle().trim())
                .description(request.getDescription() != null ? request.getDescription().trim() : null)
                .startTime(request.getStartTime())
                .endTime(request.getEndTime())
                .meetingCode(resolvedMeetingCode)
                .build();

        return CalendarDtos.CalendarEventDto.from(calendarEventRepository.save(event));
    }

    @Transactional
    public void deleteEvent(Long userId, Long eventId) {
        CalendarEvent event = calendarEventRepository.findById(eventId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Calendar event not found"));
        if (!event.getUser().getId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You do not own this calendar event");
        }
        calendarEventRepository.delete(event);
    }

    private static final DateTimeFormatter ICS_UTC_FORMAT =
            DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC);
    private static final DateTimeFormatter ICS_BASIC_LOCAL =
            DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss");
    private static final DateTimeFormatter ICS_DATE_ONLY =
            DateTimeFormatter.ofPattern("yyyyMMdd");
    private static final Pattern ZOOM_CODE_IN_TEXT =
            Pattern.compile("(\\d{3}-\\d{3}-\\d{4})");

    @Transactional(readOnly = true)
    public String exportEventIcs(Long userId, Long eventId, String frontendBaseUrl) {
        CalendarEvent event = calendarEventRepository.findById(eventId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Calendar event not found"));
        if (!event.getUser().getId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You do not own this calendar event");
        }
        return buildIcsDocument(List.of(event), frontendBaseUrl);
    }

    @Transactional(readOnly = true)
    public String exportAllEventsIcs(Long userId, String frontendBaseUrl) {
        List<CalendarEvent> events = calendarEventRepository.findForUserInRange(
                userId, Instant.now().minus(Duration.ofDays(1)), null);
        return buildIcsDocument(events, frontendBaseUrl);
    }

    @Transactional
    public CalendarDtos.ImportIcsResponse importIcs(Long userId, String rawIcsContent) {
        User owner = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found"));

        String normalized = rawIcsContent
                .replace("\r\n ", "")
                .replace("\r\n\t", "")
                .replace("\n ", "")
                .replace("\n\t", "")
                .replace("\r\n", "\n");

        List<CalendarDtos.CalendarEventDto> imported = new ArrayList<>();
        int skippedPast = 0;
        Instant cutoff = Instant.now().minusSeconds(60);
        List<CalendarEvent> existing = calendarEventRepository.findForUserInRange(userId, cutoff, null);

        String[] blocks = normalized.split("BEGIN:VEVENT");
        for (int i = 1; i < blocks.length; i++) {
            String block = blocks[i];
            int endIdx = block.indexOf("END:VEVENT");
            if (endIdx >= 0) {
                block = block.substring(0, endIdx);
            }

            String summary = null;
            String description = null;
            String location = null;
            Instant startTime = null;
            Instant endTime = null;

            for (String rawLine : block.split("\n")) {
                String line = rawLine.trim();
                int colonIdx = line.indexOf(':');
                if (colonIdx <= 0) {
                    continue;
                }
                String keyPart = line.substring(0, colonIdx).toUpperCase();
                String baseKey = keyPart.contains(";") ? keyPart.substring(0, keyPart.indexOf(';')) : keyPart;
                String value = line.substring(colonIdx + 1).trim();

                switch (baseKey) {
                    case "SUMMARY" -> summary = unescapeIcsText(value);
                    case "DESCRIPTION" -> description = unescapeIcsText(value);
                    case "LOCATION" -> location = unescapeIcsText(value);
                    case "DTSTART" -> startTime = parseIcsInstant(value);
                    case "DTEND" -> endTime = parseIcsInstant(value);
                    default -> {
                    }
                }
            }

            if (summary == null || summary.isBlank() || startTime == null) {
                continue;
            }
            final Instant effectiveStart = startTime;
            if (effectiveStart.isBefore(cutoff)) {
                skippedPast++;
                continue;
            }
            final Instant effectiveEnd = (endTime == null || !endTime.isAfter(effectiveStart))
                    ? effectiveStart.plus(Duration.ofHours(1))
                    : endTime;

            final String safeTitle = summary.length() > 255 ? summary.substring(0, 255) : summary;
            boolean alreadyExists = existing.stream().anyMatch(ev ->
                    ev.getTitle().equalsIgnoreCase(safeTitle) && ev.getStartTime().equals(effectiveStart));
            if (alreadyExists) {
                continue;
            }

            String matchedCode = extractValidMeetingCode(location, description);
            CalendarEvent entity = CalendarEvent.builder()
                    .user(owner)
                    .title(safeTitle)
                    .description(description)
                    .startTime(effectiveStart)
                    .endTime(effectiveEnd)
                    .meetingCode(matchedCode)
                    .build();
            CalendarEvent saved = calendarEventRepository.save(entity);
            existing.add(saved);
            imported.add(CalendarDtos.CalendarEventDto.from(saved));
        }

        return CalendarDtos.ImportIcsResponse.builder()
                .importedCount(imported.size())
                .skippedPastCount(skippedPast)
                .events(imported)
                .build();
    }

    private String buildIcsDocument(List<CalendarEvent> events, String frontendBaseUrl) {
        String baseUrl = (frontendBaseUrl != null && !frontendBaseUrl.isBlank())
                ? frontendBaseUrl.replaceAll("/+$", "")
                : "http://localhost:3000";
        StringBuilder sb = new StringBuilder();
        sb.append("BEGIN:VCALENDAR\r\n");
        sb.append("VERSION:2.0\r\n");
        sb.append("PRODID:-//Zoom Workplace//Calendar//EN\r\n");
        sb.append("CALSCALE:GREGORIAN\r\n");
        sb.append("METHOD:PUBLISH\r\n");
        for (CalendarEvent ev : events) {
            sb.append("BEGIN:VEVENT\r\n");
            sb.append("UID:zoom-event-").append(ev.getId()).append("@zoom.local\r\n");
            sb.append("DTSTAMP:").append(ICS_UTC_FORMAT.format(Instant.now())).append("\r\n");
            sb.append("DTSTART:").append(ICS_UTC_FORMAT.format(ev.getStartTime())).append("\r\n");
            sb.append("DTEND:").append(ICS_UTC_FORMAT.format(ev.getEndTime())).append("\r\n");
            sb.append("SUMMARY:").append(escapeIcsText(ev.getTitle())).append("\r\n");
            String joinUrl = ev.getMeetingCode() != null && !ev.getMeetingCode().isBlank()
                    ? baseUrl + "/meeting/" + ev.getMeetingCode()
                    : null;
            String desc = ev.getDescription() != null ? ev.getDescription() : "";
            if (joinUrl != null) {
                desc = (desc.isBlank() ? "" : desc + "\n\n") + "Join Zoom Meeting: " + joinUrl;
                sb.append("LOCATION:").append(escapeIcsText(joinUrl)).append("\r\n");
            }
            if (!desc.isBlank()) {
                sb.append("DESCRIPTION:").append(escapeIcsText(desc)).append("\r\n");
            }
            sb.append("END:VEVENT\r\n");
        }
        sb.append("END:VCALENDAR\r\n");
        return sb.toString();
    }

    private Instant parseIcsInstant(String raw) {
        try {
            if (raw.endsWith("Z") && raw.length() >= 16) {
                return LocalDateTime.parse(raw.substring(0, 15), ICS_BASIC_LOCAL).toInstant(ZoneOffset.UTC);
            }
            if (raw.contains("T") && raw.length() >= 15) {
                return LocalDateTime.parse(raw.substring(0, 15), ICS_BASIC_LOCAL).toInstant(ZoneOffset.UTC);
            }
            if (raw.length() >= 8) {
                return LocalDate.parse(raw.substring(0, 8), ICS_DATE_ONLY).atStartOfDay(ZoneOffset.UTC).toInstant();
            }
        } catch (Exception ignored) {
            return null;
        }
        return null;
    }

    private String extractValidMeetingCode(String location, String description) {
        String combined = (location != null ? location : "") + " " + (description != null ? description : "");
        Matcher m = ZOOM_CODE_IN_TEXT.matcher(combined);
        if (m.find()) {
            String candidate = m.group(1);
            if (meetingRepository.existsByMeetingCode(candidate)) {
                return candidate;
            }
        }
        return null;
    }

    private static String escapeIcsText(String input) {
        if (input == null) {
            return "";
        }
        return input
                .replace("\\", "\\\\")
                .replace("\r\n", "\\n")
                .replace("\n", "\\n")
                .replace(",", "\\,")
                .replace(";", "\\;");
    }

    private static String unescapeIcsText(String input) {
        if (input == null) {
            return null;
        }
        return input
                .replace("\\n", "\n")
                .replace("\\N", "\n")
                .replace("\\,", ",")
                .replace("\\;", ";")
                .replace("\\\\", "\\")
                .trim();
    }

    private String resolveMeetingCode(Long userId, CalendarDtos.CreateCalendarEventRequest request) {
        if (request.getMeetingCode() != null && !request.getMeetingCode().isBlank()) {
            String trimmedCode = request.getMeetingCode().trim();
            if (!meetingRepository.existsByMeetingCode(trimmedCode)) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Referenced meeting code not found");
            }
            return trimmedCode;
        }

        if (Boolean.TRUE.equals(request.getGenerateMeetingCode())) {
            int durationMinutes = (int) Math.max(
                    1L,
                    Math.min(1440L, Duration.between(request.getStartTime(), request.getEndTime()).toMinutes()));
            CreateMeetingRequest meetingRequest = new CreateMeetingRequest();
            meetingRequest.setTitle(request.getTitle().trim());
            meetingRequest.setScheduledStart(request.getStartTime());
            meetingRequest.setDurationMinutes(durationMinutes);
            meetingRequest.setWaitingRoomEnabled(false);
            if (request.getPasscode() != null && !request.getPasscode().isBlank()) {
                meetingRequest.setPasscode(request.getPasscode().trim());
            } else {
                meetingRequest.setAutoGeneratePasscode(true);
            }
            MeetingResponse createdMeeting = meetingService.createMeeting(userId, meetingRequest);
            return createdMeeting.getMeetingCode();
        }

        return null;
    }
}
