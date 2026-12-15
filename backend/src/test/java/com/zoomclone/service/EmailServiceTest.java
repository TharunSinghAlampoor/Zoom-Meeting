package com.zoomclone.service;

import com.zoomclone.dto.InviteResponse;
import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingInvite;
import com.zoomclone.entity.MeetingParticipant;
import com.zoomclone.entity.Recording;
import com.zoomclone.entity.User;
import com.zoomclone.repository.MeetingInviteRepository;
import com.zoomclone.repository.MeetingParticipantRepository;
import com.zoomclone.repository.MeetingRepository;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mail.javamail.JavaMailSender;
import sendinblue.ApiException;
import sibApi.TransactionalEmailsApi;
import sibModel.CreateSmtpEmail;
import sibModel.SendSmtpEmail;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Properties;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class EmailServiceTest {

    @Mock
    private TransactionalEmailsApi transactionalEmailsApi;

    @Mock
    private MeetingInviteRepository meetingInviteRepository;

    @Mock
    private MeetingRepository meetingRepository;

    @Mock
    private MeetingParticipantRepository participantRepository;

    @Mock
    private JavaMailSender javaMailSender;

    private EmailService liveEmailService;
    private EmailService dryRunEmailService;
    private Meeting sampleMeeting;

    @BeforeEach
    void setUp() {
        liveEmailService = new EmailService(
                transactionalEmailsApi,
                meetingInviteRepository,
                "brevo",
                "xkeysib-unit-test",
                "invites@zoomclone.dev",
                "Zoom Clone",
                "http://localhost:3000"
        );
        dryRunEmailService = new EmailService(
                null,
                meetingInviteRepository,
                "brevo",
                "",
                "invites@zoomclone.dev",
                "Zoom Clone",
                "http://localhost:3000"
        );

        User host = User.builder()
                .id(1L)
                .name("Alice Host")
                .email("host@example.com")
                .build();
        sampleMeeting = Meeting.builder()
                .id(42L)
                .meetingCode("123-456-7890")
                .title("Design Sync")
                .host(host)
                .hostPasscode("849201")
                .status(Meeting.Status.SCHEDULED)
                .scheduledAt(Instant.now().plus(15, ChronoUnit.MINUTES))
                .durationMinutes(45)
                .build();
    }

    @Test
    void sendInvites_dispatchesBrevoEmailsWithMethodRequestIcsAndHandlesPartialFailures() throws Exception {
        CreateSmtpEmail okResp = new CreateSmtpEmail().messageId("<msg-1@brevo>");
        when(transactionalEmailsApi.sendTransacEmail(any(SendSmtpEmail.class)))
                .thenReturn(okResp)
                .thenThrow(new ApiException(400, "Bad recipient", null, "{\"message\":\"Blocked\"}"));
        when(meetingInviteRepository.save(any(MeetingInvite.class))).thenAnswer(inv -> inv.getArgument(0));

        InviteResponse response = liveEmailService.sendInvites(
                sampleMeeting,
                List.of("valid@example.com", "invalid-email", "blocked@example.com"));

        assertFalse(response.isTestMode());
        assertEquals(3, response.getTotalRequested());
        assertEquals(1, response.getSentCount());
        assertEquals(2, response.getFailedCount());
        assertEquals(List.of("valid@example.com"), response.getSent());
        assertEquals(List.of("invalid-email", "blocked@example.com"), response.getFailed());

        ArgumentCaptor<SendSmtpEmail> emailCaptor = ArgumentCaptor.forClass(SendSmtpEmail.class);
        verify(transactionalEmailsApi, times(2)).sendTransacEmail(emailCaptor.capture());

        SendSmtpEmail firstEmail = emailCaptor.getAllValues().get(0);
        assertEquals("invites@zoomclone.dev", firstEmail.getSender().getEmail());
        assertTrue(firstEmail.getSubject().contains("Design Sync"));
        assertTrue(firstEmail.getHtmlContent().contains("Alice Host"));
        assertTrue(firstEmail.getHtmlContent().contains("Design Sync"));
        assertTrue(firstEmail.getHtmlContent().contains("849201"));
        assertTrue(firstEmail.getHtmlContent().contains("cid:sabha-logo"));
        assertTrue(firstEmail.getHtmlContent().contains("https://calendar.google.com/calendar/render?action=TEMPLATE"));
        assertTrue(firstEmail.getHtmlContent().contains("http://localhost:3000/join?code=123-456-7890"));
        assertNotNull(firstEmail.getAttachment());
        assertEquals(1, firstEmail.getAttachment().size());
        assertEquals("invite-123-456-7890.ics", firstEmail.getAttachment().get(0).getName());

        String ics = new String(firstEmail.getAttachment().get(0).getContent(), StandardCharsets.UTF_8);
        assertTrue(ics.contains("METHOD:REQUEST"));
        assertTrue(ics.contains("SUMMARY:Design Sync"));
        assertTrue(ics.contains("Password: 849201"));
        assertTrue(ics.contains("URL:http://localhost:3000/join?code=123-456-7890"));
    }

    @Test
    void sendInvites_dryRunModeWhenApiKeyUnsetMarksValidSentAndRejectsMalformed() {
        when(meetingInviteRepository.save(any(MeetingInvite.class))).thenAnswer(inv -> inv.getArgument(0));

        InviteResponse response = dryRunEmailService.sendInvites(
                sampleMeeting,
                List.of("guest1@example.com", "bad_addr"));

        assertTrue(response.isTestMode());
        assertEquals(1, response.getSentCount());
        assertEquals(1, response.getFailedCount());
        assertEquals("SENT", response.getResults().get(0).getStatus());
        assertEquals("FAILED", response.getResults().get(1).getStatus());
    }

    @Test
    void reminderCancelledAndRecordingReadyTemplatesIncludeExpectedDetails() throws Exception {
        when(transactionalEmailsApi.sendTransacEmail(any(SendSmtpEmail.class)))
                .thenReturn(new CreateSmtpEmail().messageId("<tpl@brevo>"));

        int reminderCount = liveEmailService.sendMeetingReminder(sampleMeeting, List.of("host@example.com", "peer@example.com"));
        int cancelledCount = liveEmailService.sendMeetingCancelled(sampleMeeting, List.of("host@example.com"));
        boolean recReady = liveEmailService.sendRecordingReady(
                sampleMeeting,
                Recording.builder().id(9L).title("Design Sync Recording").build());

        assertEquals(2, reminderCount);
        assertEquals(1, cancelledCount);
        assertTrue(recReady);

        ArgumentCaptor<SendSmtpEmail> captor = ArgumentCaptor.forClass(SendSmtpEmail.class);
        verify(transactionalEmailsApi, times(4)).sendTransacEmail(captor.capture());

        List<SendSmtpEmail> emails = captor.getAllValues();
        assertTrue(emails.get(0).getHtmlContent().contains("Starting in 15 minutes"));
        assertTrue(emails.get(0).getHtmlContent().contains("http://localhost:3000/join?code=123-456-7890"));
        assertTrue(emails.get(2).getHtmlContent().contains("Meeting cancelled"));
        assertTrue(emails.get(3).getHtmlContent().contains("Recording ready"));
        assertTrue(emails.get(3).getHtmlContent().contains("http://localhost:3000/dashboard?tab=recordings"));
    }

    @Test
    void reminderScheduler_notifiesHostAndAdmittedAndMarksReminderSentAt() throws Exception {
        User admittedUser = User.builder().id(2L).name("Bob").email("bob@example.com").build();
        MeetingParticipant hostMp = MeetingParticipant.builder()
                .id(10L)
                .meeting(sampleMeeting)
                .user(sampleMeeting.getHost())
                .displayName("Alice Host")
                .role(MeetingParticipant.Role.HOST)
                .status(MeetingParticipant.Status.ADMITTED)
                .build();
        MeetingParticipant guestMp = MeetingParticipant.builder()
                .id(11L)
                .meeting(sampleMeeting)
                .user(admittedUser)
                .displayName("Bob")
                .role(MeetingParticipant.Role.PARTICIPANT)
                .status(MeetingParticipant.Status.ADMITTED)
                .build();

        when(meetingRepository.findMeetingsNeedingReminder(any(), any())).thenReturn(List.of(sampleMeeting));
        when(participantRepository.findAdmittedWithUserByMeetingId(42L)).thenReturn(List.of(hostMp, guestMp));
        when(transactionalEmailsApi.sendTransacEmail(any(SendSmtpEmail.class)))
                .thenReturn(new CreateSmtpEmail().messageId("<rem@brevo>"));

        ReminderScheduler scheduler = new ReminderScheduler(meetingRepository, participantRepository, liveEmailService);
        int notified = scheduler.sendUpcomingMeetingReminders();

        assertEquals(1, notified);
        assertNotNull(sampleMeeting.getReminderSentAt());
        verify(meetingRepository).save(sampleMeeting);
        verify(transactionalEmailsApi, times(2)).sendTransacEmail(any(SendSmtpEmail.class));
    }

    @Test
    void brevoSmtp_sendOtpInviteAndRecordingReady_preparesMimeMessagesSafely() throws Exception {
        MimeMessage regMsg = new MimeMessage(Session.getInstance(new Properties()));
        MimeMessage resetMsg = new MimeMessage(Session.getInstance(new Properties()));
        MimeMessage resetConfirmMsg = new MimeMessage(Session.getInstance(new Properties()));
        MimeMessage inviteMsg = new MimeMessage(Session.getInstance(new Properties()));
        MimeMessage richInviteMsg = new MimeMessage(Session.getInstance(new Properties()));
        MimeMessage recMsg = new MimeMessage(Session.getInstance(new Properties()));

        when(javaMailSender.createMimeMessage())
                .thenReturn(regMsg, resetMsg, resetConfirmMsg, inviteMsg, richInviteMsg, recMsg);

        EmailService smtpService = new EmailService(
                javaMailSender,
                "smtp-user@example.com",
                "xsmtpsib-unit-test-key",
                "no-reply@zoomclone.local",
                "Sabha Meetings",
                "http://localhost:3000");

        assertTrue(smtpService.isSmtpConfigured());
        smtpService.sendRegistrationOtp("newuser@example.com", "654321");
        assertTrue(smtpService.sendPasswordResetOtp("newuser@example.com", "987654"));
        assertTrue(smtpService.sendPasswordChangedConfirmation("newuser@example.com", "New User"));
        assertTrue(smtpService.sendMeetingInvite("guest@example.com", "123-456-7890", "http://localhost:3000/join?code=123-456-7890"));
        InviteResponse smtpInvite = smtpService.sendInvites(sampleMeeting, List.of("guest@example.com"));
        assertEquals(1, smtpInvite.getSentCount());
        assertTrue(smtpService.sendRecordingReady("host@example.com", "https://res.cloudinary.com/demo/video/upload/rec.mp4"));

        verify(javaMailSender, times(6)).send(any(MimeMessage.class));
        assertTrue(regMsg.getSubject().contains("Verify your email"));
        assertEquals("newuser@example.com", regMsg.getAllRecipients()[0].toString());
        assertTrue(resetMsg.getSubject().contains("Password reset"));
        assertTrue(inviteMsg.getSubject().contains("123-456-7890"));
        assertTrue(recMsg.getSubject().contains("recording is ready"));

        ByteArrayOutputStream resetRaw = new ByteArrayOutputStream();
        resetMsg.writeTo(resetRaw);
        String resetMimeText = resetRaw.toString(StandardCharsets.UTF_8);
        assertTrue(resetMimeText.contains("cid:sabha-logo"));
        assertTrue(resetMimeText.contains("<sabha-logo>"));
        assertTrue(resetMimeText.contains("987654"));

        ByteArrayOutputStream inviteRaw = new ByteArrayOutputStream();
        richInviteMsg.writeTo(inviteRaw);
        String inviteMimeText = inviteRaw.toString(StandardCharsets.UTF_8);
        assertTrue(inviteMimeText.contains("cid:sabha-logo"));
        assertTrue(inviteMimeText.contains("<sabha-logo>"));
        assertTrue(inviteMimeText.contains("849201"));
        assertTrue(inviteMimeText.contains("calendar.google.com/calendar/render"));
        assertTrue(inviteMimeText.contains("invite-123-456-7890.ics"));

        // Unconfigured SMTP falls back cleanly to console logging without throwing
        EmailService localDevFallback = new EmailService(
                javaMailSender,
                "",
                "",
                "no-reply@zoomclone.local",
                "Zoom Clone",
                "http://localhost:3000");
        assertFalse(localDevFallback.isSmtpConfigured());
        assertDoesNotThrow(() -> localDevFallback.sendRegistrationOtp("newuser@example.com", "112233"));
        assertTrue(localDevFallback.sendPasswordResetOtp("newuser@example.com", "445566"));

        org.springframework.mail.MailAuthenticationException authFailure =
                new org.springframework.mail.MailAuthenticationException("Authentication failed");
        JavaMailSender failingSender = org.mockito.Mockito.mock(JavaMailSender.class);
        when(failingSender.createMimeMessage()).thenReturn(new MimeMessage(Session.getInstance(new Properties())));
        org.mockito.Mockito.doThrow(authFailure).when(failingSender).send(any(MimeMessage.class));

        EmailService failingSmtp = new EmailService(
                failingSender,
                "bad-user",
                "xsmtpsib-bad",
                "no-reply@zoomclone.local",
                "Zoom Clone",
                "http://localhost:3000");
        assertFalse(failingSmtp.sendPasswordResetOtp("newuser@example.com", "445566"));
    }

    @Test
    void brevoApi_dispatchesRegistrationAndResetOtpsWithoutSmtpAndFailsStrictWhenUnconfigured() throws Exception {
        when(transactionalEmailsApi.sendTransacEmail(any(SendSmtpEmail.class)))
                .thenReturn(new CreateSmtpEmail().messageId("<otp-reg@brevo>"))
                .thenReturn(new CreateSmtpEmail().messageId("<otp-reset@brevo>"))
                .thenThrow(new ApiException(401, "Unauthorized", null, "{\"message\":\"Invalid API key\"}"));

        assertTrue(liveEmailService.isLiveDeliveryEnabled());
        assertFalse(liveEmailService.isSmtpConfigured());
        assertTrue(liveEmailService.sendRegistrationOtp("newuser@example.com", "135790"));
        assertTrue(liveEmailService.sendPasswordResetOtp("newuser@example.com", "246801"));
        assertFalse(liveEmailService.sendPasswordResetOtp("newuser@example.com", "999999"));

        ArgumentCaptor<SendSmtpEmail> captor = ArgumentCaptor.forClass(SendSmtpEmail.class);
        verify(transactionalEmailsApi, times(3)).sendTransacEmail(captor.capture());
        assertTrue(captor.getAllValues().get(0).getHtmlContent().contains("135790"));
        assertTrue(captor.getAllValues().get(1).getHtmlContent().contains("246801"));

        EmailService strictProdUnconfigured = new EmailService(
                meetingInviteRepository,
                null,
                null,
                "brevo",
                "",
                "",
                "",
                "invites@zoomclone.dev",
                "Sabha Meetings",
                "https://sabha-meetings.vercel.app",
                true);
        assertFalse(strictProdUnconfigured.isLiveDeliveryEnabled());
        assertFalse(strictProdUnconfigured.sendRegistrationOtp("newuser@example.com", "135790"));
        assertFalse(strictProdUnconfigured.sendPasswordResetOtp("newuser@example.com", "246801"));
    }
}
