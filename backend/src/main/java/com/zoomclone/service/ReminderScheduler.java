package com.zoomclone.service;

import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.repository.MeetingParticipantRepository;
import com.zoomclone.repository.MeetingRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Periodically scans upcoming meetings starting in ~15 minutes and emails reminders
 * to the meeting host and admitted authenticated participants.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class ReminderScheduler {

    private final MeetingRepository meetingRepository;
    private final MeetingParticipantRepository participantRepository;
    private final EmailService emailService;

    @Scheduled(fixedRateString = "${app.email.reminder-rate-ms:300000}")
    @Transactional
    public int sendUpcomingMeetingReminders() {
        Instant now = Instant.now();
        Instant windowStart = now.minusSeconds(60);
        Instant windowEnd = now.plus(16, ChronoUnit.MINUTES);

        List<Meeting> upcoming = meetingRepository.findMeetingsNeedingReminder(windowStart, windowEnd);
        int notifiedMeetings = 0;

        for (Meeting meeting : upcoming) {
            Set<String> recipients = new LinkedHashSet<>();
            if (meeting.getHost() != null && EmailService.isValidEmail(meeting.getHost().getEmail())) {
                recipients.add(meeting.getHost().getEmail().trim());
            }

            List<MeetingParticipant> admitted = participantRepository.findAdmittedWithUserByMeetingId(meeting.getId());
            for (MeetingParticipant participant : admitted) {
                if (participant.getUser() != null && EmailService.isValidEmail(participant.getUser().getEmail())) {
                    recipients.add(participant.getUser().getEmail().trim());
                }
            }

            meeting.setReminderSentAt(now);
            meetingRepository.save(meeting);

            if (!recipients.isEmpty()) {
                int sentCount = emailService.sendMeetingReminder(meeting, recipients);
                log.info("[ReminderScheduler] Dispatched {} reminders for meeting {} (scheduledAt={})",
                        sentCount, meeting.getMeetingCode(), meeting.getScheduledAt());
            }
            notifiedMeetings++;
        }

        return notifiedMeetings;
    }
}
