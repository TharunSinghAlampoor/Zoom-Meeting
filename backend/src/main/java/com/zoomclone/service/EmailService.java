package com.zoomclone.service;

import com.zoomclone.dto.InviteResponse;
import com.zoomclone.entity.Meeting;
import com.zoomclone.entity.MeetingInvite;
import com.zoomclone.entity.Recording;
import com.zoomclone.repository.MeetingInviteRepository;
import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mail.MailException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;
import sendinblue.ApiClient;
import sendinblue.ApiException;
import sibApi.TransactionalEmailsApi;
import sibModel.CreateSmtpEmail;
import sibModel.SendSmtpEmail;
import sibModel.SendSmtpEmailAttachment;
import sibModel.SendSmtpEmailSender;
import sibModel.SendSmtpEmailTo;

import java.io.IOException;
import java.io.InputStream;
import java.io.UnsupportedEncodingException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Sends transactional meeting & OTP emails via Brevo SMTP (JavaMailSender + MimeMessageHelper)
 * or legacy Brevo SDK when configured, falling back to safe console logging in local dev.
 */
@Service
@Slf4j
public class EmailService {

    private static final Pattern EMAIL_PATTERN =
            Pattern.compile("^[A-Za-z0-9+_.-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$");
    private static final String LOGO_CONTENT_ID = "sabha-logo";
    private static final String LOGO_CLASSPATH = "email/sabha-logo.png";
    private static final byte[] SABHA_LOGO_BYTES = loadSabhaLogoBytes();
    private static final DateTimeFormatter DISPLAY_DATE_FORMAT =
            DateTimeFormatter.ofPattern("EEE, dd MMM yyyy · hh:mm a z", Locale.ENGLISH)
                    .withZone(ZoneId.systemDefault());
    private static final DateTimeFormatter ICS_UTC_FORMAT =
            DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC);

    private final String provider;
    private final String apiKey;
    private final String smtpUsername;
    private final String smtpPassword;
    private final String fromAddress;
    private final String fromName;
    private final String frontendBaseUrl;
    private final boolean requireLiveDelivery;
    private final JavaMailSender javaMailSender;
    private final TransactionalEmailsApi transactionalEmailsApi;
    private final MeetingInviteRepository meetingInviteRepository;

    public EmailService(
            TransactionalEmailsApi transactionalEmailsApi,
            MeetingInviteRepository meetingInviteRepository,
            String provider,
            String apiKey,
            String fromAddress,
            String fromName,
            String frontendBaseUrl) {
        this(
                meetingInviteRepository,
                transactionalEmailsApi,
                null,
                provider,
                apiKey,
                "",
                "",
                fromAddress,
                fromName,
                frontendBaseUrl,
                false);
    }

    public EmailService(
            JavaMailSender javaMailSender,
            String smtpUsername,
            String smtpPassword,
            String fromAddress,
            String fromName,
            String frontendBaseUrl) {
        this(
                null,
                null,
                javaMailSender,
                "brevo",
                "",
                smtpUsername,
                smtpPassword,
                fromAddress,
                fromName,
                frontendBaseUrl,
                false);
    }

    public EmailService(
            MeetingInviteRepository meetingInviteRepository,
            TransactionalEmailsApi transactionalEmailsApi,
            JavaMailSender javaMailSender,
            String provider,
            String apiKey,
            String smtpUsername,
            String smtpPassword,
            String fromAddress,
            String fromName,
            String frontendBaseUrl,
            boolean requireLiveDelivery) {
        this.javaMailSender = javaMailSender;
        this.transactionalEmailsApi = transactionalEmailsApi;
        this.meetingInviteRepository = meetingInviteRepository;
        this.provider = isNonBlank(provider) ? provider.trim().toLowerCase(Locale.ROOT) : "brevo";
        this.apiKey = apiKey != null ? apiKey.trim() : "";
        this.smtpUsername = smtpUsername != null ? smtpUsername.trim() : "";
        this.smtpPassword = smtpPassword != null ? smtpPassword.trim() : "";
        this.fromAddress = isNonBlank(fromAddress) ? fromAddress.trim() : "no-reply@zoomclone.local";
        this.fromName = isNonBlank(fromName) ? fromName.trim() : "Sabha Meetings";
        this.frontendBaseUrl = normalizeBaseUrl(frontendBaseUrl);
        this.requireLiveDelivery = requireLiveDelivery;
    }

    @Autowired
    public EmailService(
            @Autowired(required = false) JavaMailSender javaMailSender,
            @Autowired(required = false) MeetingInviteRepository meetingInviteRepository,
            @Value("${spring.mail.username:}") String smtpUsername,
            @Value("${spring.mail.password:}") String smtpPassword,
            @Value("${app.email.provider:brevo}") String provider,
            @Value("${app.email.api-key:}") String apiKey,
            @Value("${app.mail.from-address:${app.email.from-address:no-reply@zoomclone.local}}") String fromAddress,
            @Value("${app.mail.from-name:${app.email.from-name:Sabha Meetings}}") String fromName,
            @Value("${app.email.frontend-base-url:http://localhost:3000}") String frontendBaseUrl,
            @Value("${app.email.base-url:}") String brevoBaseUrl,
            @Value("${app.email.require-live-delivery:false}") boolean requireLiveDelivery) {
        this(
                meetingInviteRepository,
                buildDefaultApi(provider, apiKey, brevoBaseUrl),
                javaMailSender,
                provider,
                apiKey,
                smtpUsername,
                smtpPassword,
                fromAddress,
                fromName,
                frontendBaseUrl,
                requireLiveDelivery);
    }

    public boolean isSmtpConfigured() {
        return javaMailSender != null && isNonBlank(smtpUsername) && isNonBlank(smtpPassword);
    }

    public boolean isLiveDeliveryEnabled() {
        return isSmtpConfigured()
                || ("brevo".equalsIgnoreCase(provider) && isNonBlank(apiKey) && transactionalEmailsApi != null);
    }

    public boolean sendRegistrationOtp(String toEmail, String code) {
        if (!isValidEmail(toEmail) || !isNonBlank(code)) {
            return false;
        }
        String subject = "Verify your email address | Sabha Meetings";
        String bodyHtml = """
                <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#374151;">
                  Welcome to <strong>Sabha Meetings</strong>. Please enter the verification code below to activate your account:
                </p>
                <div style="margin:20px 0;padding:18px 20px;background:#F4F7FF;border:1px solid #DBEAFE;border-radius:12px;text-align:center;">
                  <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#1D4ED8;margin-bottom:6px;">
                    Email Verification Code
                  </div>
                  <div style="font-family:'Courier New',Consolas,monospace;font-size:30px;font-weight:700;letter-spacing:7px;color:#0F172A;">
                    %s
                  </div>
                  <div style="margin-top:8px;font-size:12px;color:#6B7280;">
                    Expires in 10 minutes
                  </div>
                </div>
                <p style="margin:0;font-size:13px;line-height:1.5;color:#6B7280;">
                  If you did not create a Sabha account, you can safely ignore this email.
                </p>
                """.formatted(escapeHtml(code));
        String html = buildBrandedEmailHtml(
                "Verification",
                "Verify Your Sabha Account",
                "Confirm your email address to get started",
                bodyHtml,
                "This one-time verification code expires in 10 minutes.");
        String text = "Welcome to Sabha Meetings.\nYour email verification code is: " + code
                + "\nThis code expires in 10 minutes.";
        return dispatchOtpEmail("Registration", toEmail.trim(), code, subject, html, text);
    }

    public boolean sendPasswordResetOtp(String toEmail, String code) {
        if (!isValidEmail(toEmail) || !isNonBlank(code)) {
            return false;
        }
        String loginUrl = frontendBaseUrl + "/login";
        String subject = "Password reset | Sabha account verification code";
        String bodyHtml = """
                <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#374151;">
                  Hello,
                </p>
                <p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:#374151;">
                  We received a request to reset the password for your <strong>Sabha Meetings</strong> account. Use the one-time password reset code below to verify your identity and set a new password:
                </p>
                <div style="margin:20px 0;padding:20px;background:#F4F7FF;border:1px dashed #93C5FD;border-radius:12px;text-align:center;">
                  <div style="font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#1D4ED8;margin-bottom:8px;">
                    Password Reset Code (OTP)
                  </div>
                  <div style="font-family:'Courier New',Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#0F172A;">
                    %s
                  </div>
                  <div style="margin-top:8px;font-size:12px;color:#6B7280;">
                    Valid for 10 minutes &middot; Do not share this code with anyone
                  </div>
                </div>
                <table role="presentation" width="100%%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background:#F9FAFB;border:1px solid #E5E7EB;border-radius:10px;">
                  <tr>
                    <td style="padding:14px 16px;font-size:13px;line-height:1.6;color:#374151;">
                      <strong style="color:#111827;">How to update your password:</strong><br/>
                      1. Enter the 6-digit verification code above on the Forgot Password screen.<br/>
                      2. Choose and confirm your new password to regain access.
                    </td>
                  </tr>
                </table>
                <div style="text-align:center;margin:22px 0 8px;">
                  <a href="%s" style="display:inline-block;background:#0B5CFF;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:10px;">
                    Reset Password in Sabha
                  </a>
                </div>
                <p style="margin:16px 0 0;font-size:12.5px;line-height:1.6;color:#6B7280;">
                  If you did not request a password reset, you can safely ignore this message. Your current password remains unchanged and secure.
                </p>
                """.formatted(escapeHtml(code), escapeHtml(loginUrl));
        String html = buildBrandedEmailHtml(
                "Password Security",
                "Reset Your Sabha Password",
                "Verify your account to create a new password",
                bodyHtml,
                "For your security, Sabha will never ask you for your password via email or phone.");
        String text = String.format(
                "Sabha Meetings — Password Reset%n%n"
                        + "Your one-time password reset code is: %s%n"
                        + "This code is valid for 10 minutes.%n%n"
                        + "Sign in & reset your password at: %s%n%n"
                        + "If you did not request a password reset, your current password remains unchanged.",
                code,
                loginUrl);
        return dispatchOtpEmail("Password reset", toEmail.trim(), code, subject, html, text);
    }

    private boolean dispatchOtpEmail(
            String kind,
            String toEmail,
            String code,
            String subject,
            String html,
            String text) {
        if (!isLiveDeliveryEnabled()) {
            if (requireLiveDelivery) {
                log.error("[EmailService:EMAIL_UNCONFIGURED] Cannot deliver {} OTP to {} in production. Configure EMAIL_API_KEY and EMAIL_FROM_ADDRESS.",
                        kind, toEmail);
                return false;
            }
            log.warn("[EmailService:SMTP_UNCONFIGURED] {} OTP for {} -> {} (local console fallback)",
                    kind, toEmail, code);
            return true;
        }
        DeliveryOutcome outcome = dispatchEmail(toEmail, subject, html, text, null);
        return "SENT".equals(outcome.status());
    }

    public boolean sendPasswordChangedConfirmation(String toEmail, String displayName) {
        if (!isValidEmail(toEmail)) {
            return false;
        }
        String loginUrl = frontendBaseUrl + "/login";
        String greetingName = isNonBlank(displayName) ? displayName.trim() : "there";
        String updatedAt = DISPLAY_DATE_FORMAT.format(Instant.now());
        String subject = "Your Sabha password has been updated";
        String bodyHtml = """
                <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#374151;">
                  Hello %s,
                </p>
                <p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:#374151;">
                  This is a confirmation that the password for your <strong>Sabha Meetings</strong> account (%s) was successfully updated on <strong>%s</strong>.
                </p>
                <div style="text-align:center;margin:22px 0;">
                  <a href="%s" style="display:inline-block;background:#0B5CFF;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:10px;">
                    Sign In with New Password
                  </a>
                </div>
                <p style="margin:0;font-size:12.5px;line-height:1.6;color:#6B7280;">
                  If you did not make this change, reset your password immediately or contact your workspace administrator.
                </p>
                """.formatted(
                escapeHtml(greetingName),
                escapeHtml(toEmail.trim()),
                escapeHtml(updatedAt),
                escapeHtml(loginUrl));
        String html = buildBrandedEmailHtml(
                "Account Updated",
                "Password Successfully Updated",
                "Your Sabha account security update confirmation",
                bodyHtml,
                "Automated security notification from Sabha Meetings.");
        String text = String.format(
                "Hello %s,%n%nYour Sabha Meetings password for %s was updated on %s.%nSign in here: %s%n",
                greetingName,
                toEmail.trim(),
                updatedAt,
                loginUrl);
        DeliveryOutcome outcome = dispatchEmail(toEmail.trim(), subject, html, text, null);
        return "SENT".equals(outcome.status());
    }

    public boolean sendMeetingInvite(String toEmail, String meetingCode, String joinUrl) {
        if (!isValidEmail(toEmail)) {
            return false;
        }
        String resolvedJoinUrl = isNonBlank(joinUrl) ? joinUrl.trim() : buildJoinLink(meetingCode);
        String safeTitle = "Sabha Meeting (" + meetingCode + ")";
        Instant now = Instant.now();
        String dateText = DISPLAY_DATE_FORMAT.format(now);
        String googleCalendarUrl = buildGoogleCalendarUrl(
                safeTitle,
                now,
                60,
                resolvedJoinUrl,
                "Sabha Host",
                meetingCode,
                null);
        String subject = "Meeting invitation: " + safeTitle;
        String html = buildMeetingInviteHtml(
                safeTitle,
                "Sabha Host",
                dateText,
                60,
                meetingCode,
                "Use meeting passcode if required",
                resolvedJoinUrl,
                googleCalendarUrl,
                false);
        String text = String.format(
                "You're invited to %s%nDate: %s%nMeeting ID: %s%nJoin Link: %s%nAdd to Google Calendar: %s%n",
                safeTitle,
                dateText,
                meetingCode,
                resolvedJoinUrl,
                googleCalendarUrl);
        DeliveryOutcome outcome = dispatchEmail(toEmail.trim(), subject, html, text, null);
        return "SENT".equals(outcome.status());
    }

    public boolean sendRecordingReady(String toEmail, String recordingUrl) {
        if (!isValidEmail(toEmail)) {
            return false;
        }
        String resolvedUrl = isNonBlank(recordingUrl)
                ? recordingUrl.trim()
                : frontendBaseUrl + "/home?recordings=1";
        String subject = "Your meeting recording is ready | Sabha Meetings";
        String bodyHtml = """
                <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#374151;">
                  Your <strong>Sabha Meetings</strong> recording has finished processing and is ready to watch or download.
                </p>
                <div style="text-align:center;margin:22px 0;">
                  <a href="%s" style="display:inline-block;background:#0B5CFF;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:10px;">
                    Open Recording
                  </a>
                </div>
                <p style="margin:0;font-size:12.5px;color:#6B7280;word-break:break-all;">
                  Direct Link: <a href="%s" style="color:#0B5CFF;">%s</a>
                </p>
                """.formatted(escapeHtml(resolvedUrl), escapeHtml(resolvedUrl), escapeHtml(resolvedUrl));
        String html = buildBrandedEmailHtml(
                "Cloud Recording",
                "Your Recording Is Ready",
                "Watch or download your Sabha meeting video",
                bodyHtml,
                "Hosted on Sabha Meetings.");
        String text = "Your Sabha meeting recording is ready: " + resolvedUrl;
        DeliveryOutcome outcome = dispatchEmail(toEmail.trim(), subject, html, text, null);
        return "SENT".equals(outcome.status());
    }

    public InviteResponse sendInvites(Meeting meeting, List<String> rawEmails) {
        List<String> normalized = normalizeEmails(rawEmails);
        String joinLink = buildJoinLink(meeting.getMeetingCode());
        String hostName = hostDisplayName(meeting);
        String dateText = formatMeetingTime(meeting);
        int durationMins = meeting.getDurationMinutes() != null && meeting.getDurationMinutes() > 0
                ? meeting.getDurationMinutes()
                : 60;
        String passwordLabel = formatMeetingPasswordDisplay(meeting);
        String rawPasscode = resolveMeetingPassword(meeting);
        Instant startInstant = resolveMeetingStartInstant(meeting);
        String googleCalendarUrl = buildGoogleCalendarUrl(
                meeting.getTitle(),
                startInstant,
                durationMins,
                joinLink,
                hostName,
                meeting.getMeetingCode(),
                rawPasscode);
        String icsText = buildIcsCalendar(meeting, joinLink, hostName);
        byte[] icsBytes = icsText.getBytes(StandardCharsets.UTF_8);

        List<String> sent = new ArrayList<>();
        List<String> failed = new ArrayList<>();
        List<InviteResponse.RecipientResult> results = new ArrayList<>();
        boolean liveMode = isLiveDeliveryEnabled();

        for (String email : normalized) {
            if (!isValidEmail(email)) {
                String err = "Invalid email format";
                failed.add(email);
                results.add(InviteResponse.RecipientResult.builder()
                        .email(email)
                        .status("FAILED")
                        .error(err)
                        .build());
                persistInvite(meeting, email, "FAILED", err);
                continue;
            }

            String subject = "Invitation: " + meeting.getTitle() + " (" + meeting.getMeetingCode() + ")";
            String html = buildMeetingInviteHtml(
                    meeting.getTitle(),
                    hostName,
                    dateText,
                    durationMins,
                    meeting.getMeetingCode(),
                    passwordLabel,
                    joinLink,
                    googleCalendarUrl,
                    true);
            String text = String.format(
                    "You're invited to a Sabha meeting: %s%n"
                            + "Host: %s%n"
                            + "Date: %s (%d min)%n"
                            + "Meeting ID: %s%n"
                            + "Password: %s%n"
                            + "Meeting Link: %s%n"
                            + "Add to Google Calendar: %s%n",
                    meeting.getTitle(),
                    hostName,
                    dateText,
                    durationMins,
                    meeting.getMeetingCode(),
                    passwordLabel,
                    joinLink,
                    googleCalendarUrl);

            SendSmtpEmailAttachment attachment = new SendSmtpEmailAttachment()
                    .name("invite-" + meeting.getMeetingCode() + ".ics")
                    .content(icsBytes);

            DeliveryOutcome outcome = dispatchEmail(email, subject, html, text, attachment);
            if ("SENT".equals(outcome.status())) {
                sent.add(email);
                results.add(InviteResponse.RecipientResult.builder()
                        .email(email)
                        .status("SENT")
                        .messageId(outcome.messageId())
                        .build());
                persistInvite(meeting, email, "SENT", null);
            } else {
                failed.add(email);
                results.add(InviteResponse.RecipientResult.builder()
                        .email(email)
                        .status("FAILED")
                        .error(outcome.error())
                        .build());
                persistInvite(meeting, email, "FAILED", outcome.error());
            }
        }

        return InviteResponse.builder()
                .meetingCode(meeting.getMeetingCode())
                .provider(provider)
                .testMode(!liveMode)
                .totalRequested(normalized.size())
                .sentCount(sent.size())
                .failedCount(failed.size())
                .sent(sent)
                .failed(failed)
                .results(results)
                .build();
    }

    public int sendMeetingReminder(Meeting meeting, Collection<String> recipientEmails) {
        if (meeting == null || recipientEmails == null || recipientEmails.isEmpty()) {
            return 0;
        }
        String joinLink = buildJoinLink(meeting.getMeetingCode());
        String hostName = hostDisplayName(meeting);
        String dateText = formatMeetingTime(meeting);
        int durationMins = meeting.getDurationMinutes() != null && meeting.getDurationMinutes() > 0
                ? meeting.getDurationMinutes()
                : 60;
        String passwordLabel = formatMeetingPasswordDisplay(meeting);
        String googleCalendarUrl = buildGoogleCalendarUrl(
                meeting.getTitle(),
                resolveMeetingStartInstant(meeting),
                durationMins,
                joinLink,
                hostName,
                meeting.getMeetingCode(),
                resolveMeetingPassword(meeting));
        String subject = "Reminder: " + meeting.getTitle() + " starting in 15 minutes";
        String bodyHtml = """
                <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#374151;">
                  Your scheduled Sabha meeting is starting in <strong>15 minutes</strong>.
                </p>
                %s
                %s
                """.formatted(
                buildMeetingDetailsTableHtml(
                        meeting.getTitle(),
                        hostName,
                        dateText,
                        durationMins,
                        meeting.getMeetingCode(),
                        passwordLabel,
                        joinLink),
                buildInviteButtonsHtml(joinLink, googleCalendarUrl));
        String html = buildBrandedEmailHtml(
                "Reminder",
                "Starting in 15 minutes",
                escapeHtml(meeting.getTitle()),
                bodyHtml,
                "Join directly using the meeting link and passcode above.");
        String text = String.format(
                "Starting in 15 minutes: %s%nHost: %s%nScheduled Start: %s%nPassword: %s%nJoin Link: %s%nGoogle Calendar: %s%n",
                meeting.getTitle(),
                hostName,
                dateText,
                passwordLabel,
                joinLink,
                googleCalendarUrl);

        return sendToCollection(recipientEmails, subject, html, text);
    }

    public int sendMeetingCancelled(Meeting meeting, Collection<String> recipientEmails) {
        if (meeting == null || recipientEmails == null || recipientEmails.isEmpty()) {
            return 0;
        }
        String hostName = hostDisplayName(meeting);
        String dateText = formatMeetingTime(meeting);
        String subject = "Meeting cancelled: " + meeting.getTitle();
        String bodyHtml = """
                <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#374151;">
                  The meeting <strong>%s</strong> (%s) hosted by <strong>%s</strong> scheduled for <strong>%s</strong> has been cancelled.
                </p>
                <p style="margin:0;font-size:13px;color:#6B7280;">
                  You can remove this event from your calendar. No further action is required.
                </p>
                """.formatted(
                escapeHtml(meeting.getTitle()),
                escapeHtml(meeting.getMeetingCode()),
                escapeHtml(hostName),
                escapeHtml(dateText));
        String html = buildBrandedEmailHtml(
                "Cancelled",
                "Meeting cancelled",
                escapeHtml(meeting.getTitle()),
                bodyHtml,
                "Notification sent on behalf of the meeting host.");
        String text = String.format(
                "Meeting cancelled: %s (%s)%nHost: %s%nOriginal Time: %s%n",
                meeting.getTitle(),
                meeting.getMeetingCode(),
                hostName,
                dateText);

        return sendToCollection(recipientEmails, subject, html, text);
    }

    public boolean sendRecordingReady(Meeting meeting, Recording recording) {
        if (meeting == null || meeting.getHost() == null || !isValidEmail(meeting.getHost().getEmail())) {
            return false;
        }
        String hostEmail = meeting.getHost().getEmail().trim();
        String recordingsLink = recording != null && isNonBlank(recording.getFileUrl())
                && recording.getFileUrl().startsWith("http")
                ? recording.getFileUrl().trim()
                : frontendBaseUrl + "/dashboard?tab=recordings";
        String recordingTitle = recording != null && isNonBlank(recording.getTitle())
                ? recording.getTitle()
                : meeting.getTitle();
        String subject = "Recording ready: " + meeting.getTitle();
        String bodyHtml = """
                <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#374151;">
                  The recording for <strong>%s</strong> is ready to watch and download in Sabha Meetings.
                </p>
                <div style="text-align:center;margin:22px 0;">
                  <a href="%s" style="display:inline-block;background:#0B5CFF;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:10px;">
                    Open Recordings Dashboard
                  </a>
                </div>
                <p style="margin:0;font-size:12.5px;color:#6B7280;word-break:break-all;">
                  Recording Link: <a href="%s" style="color:#0B5CFF;">%s</a>
                </p>
                """.formatted(
                escapeHtml(recordingTitle),
                escapeHtml(recordingsLink),
                escapeHtml(recordingsLink),
                escapeHtml(recordingsLink));
        String html = buildBrandedEmailHtml(
                "Recording Ready",
                "Recording ready",
                escapeHtml(recordingTitle),
                bodyHtml,
                "Saved securely for your Sabha Meetings account.");
        String text = String.format(
                "Recording ready for %s.%nView or download your recording: %s%n",
                recordingTitle,
                recordingsLink);

        DeliveryOutcome outcome = dispatchEmail(hostEmail, subject, html, text, null);
        return "SENT".equals(outcome.status());
    }

    public String buildIcsCalendar(Meeting meeting, String joinLink, String hostName) {
        Instant start = resolveMeetingStartInstant(meeting);
        int durationMins = meeting.getDurationMinutes() != null && meeting.getDurationMinutes() > 0
                ? meeting.getDurationMinutes()
                : 60;
        Instant end = start.plus(durationMins, ChronoUnit.MINUTES);
        String rawPasscode = resolveMeetingPassword(meeting);
        StringBuilder descBuilder = new StringBuilder();
        descBuilder.append("Sabha Meeting: ").append(meeting.getTitle())
                .append("\nHost: ").append(hostName)
                .append("\nMeeting ID: ").append(meeting.getMeetingCode());
        if (rawPasscode != null) {
            descBuilder.append("\nPassword: ").append(rawPasscode);
        }
        descBuilder.append("\nJoin Link: ").append(joinLink);

        StringBuilder ics = new StringBuilder();
        ics.append("BEGIN:VCALENDAR\r\n")
                .append("VERSION:2.0\r\n")
                .append("PRODID:-//Sabha Meetings//Meeting Invite//EN\r\n")
                .append("CALSCALE:GREGORIAN\r\n")
                .append("METHOD:REQUEST\r\n")
                .append("BEGIN:VEVENT\r\n")
                .append("UID:").append(meeting.getMeetingCode()).append("@zoomclone\r\n")
                .append("DTSTAMP:").append(ICS_UTC_FORMAT.format(Instant.now())).append("\r\n")
                .append("DTSTART:").append(ICS_UTC_FORMAT.format(start)).append("\r\n")
                .append("DTEND:").append(ICS_UTC_FORMAT.format(end)).append("\r\n")
                .append("SUMMARY:").append(escapeIcs(meeting.getTitle())).append("\r\n")
                .append("DESCRIPTION:").append(escapeIcs(descBuilder.toString())).append("\r\n")
                .append("LOCATION:").append(escapeIcs(joinLink)).append("\r\n")
                .append("URL:").append(escapeIcs(joinLink)).append("\r\n")
                .append("ORGANIZER;CN=").append(escapeIcs(hostName)).append(":MAILTO:").append(fromAddress).append("\r\n")
                .append("STATUS:CONFIRMED\r\n")
                .append("SEQUENCE:0\r\n")
                .append("END:VEVENT\r\n")
                .append("END:VCALENDAR\r\n");
        return ics.toString();
    }

    public String buildGoogleCalendarUrl(
            String title,
            Instant startInstant,
            int durationMinutes,
            String joinLink,
            String hostName,
            String meetingCode,
            String passcode) {
        Instant start = startInstant != null ? startInstant : Instant.now();
        int safeDuration = durationMinutes > 0 ? durationMinutes : 60;
        Instant end = start.plus(safeDuration, ChronoUnit.MINUTES);

        String dates = ICS_UTC_FORMAT.format(start) + "/" + ICS_UTC_FORMAT.format(end);
        StringBuilder details = new StringBuilder();
        details.append("Sabha Meeting: ").append(isNonBlank(title) ? title.trim() : "Meeting")
                .append("\nHost: ").append(isNonBlank(hostName) ? hostName.trim() : "Host")
                .append("\nMeeting ID: ").append(isNonBlank(meetingCode) ? meetingCode.trim() : "");
        if (isNonBlank(passcode)) {
            details.append("\nPassword: ").append(passcode.trim());
        }
        details.append("\nJoin Link: ").append(isNonBlank(joinLink) ? joinLink.trim() : "");

        return "https://calendar.google.com/calendar/render?action=TEMPLATE"
                + "&text=" + urlEncode(isNonBlank(title) ? title.trim() : "Sabha Meeting")
                + "&dates=" + urlEncode(dates)
                + "&details=" + urlEncode(details.toString())
                + "&location=" + urlEncode(isNonBlank(joinLink) ? joinLink.trim() : "");
    }

    public String buildJoinLink(String meetingCode) {
        return frontendBaseUrl + "/join?code=" + meetingCode;
    }

    private int sendToCollection(Collection<String> recipientEmails, String subject, String html, String text) {
        Set<String> unique = new LinkedHashSet<>();
        for (String raw : recipientEmails) {
            if (isValidEmail(raw)) {
                unique.add(raw.trim());
            }
        }
        int sentCount = 0;
        for (String recipient : unique) {
            DeliveryOutcome outcome = dispatchEmail(recipient, subject, html, text, null);
            if ("SENT".equals(outcome.status())) {
                sentCount++;
            }
        }
        return sentCount;
    }

    private DeliveryOutcome dispatchEmail(
            String toEmail,
            String subject,
            String htmlContent,
            String textContent,
            SendSmtpEmailAttachment attachment) {
        if (isSmtpConfigured()) {
            String attachName = attachment != null ? attachment.getName() : null;
            byte[] attachBytes = attachment != null ? attachment.getContent() : null;
            return sendViaSmtp(toEmail, subject, htmlContent, textContent, attachName, attachBytes);
        }

        if ("brevo".equalsIgnoreCase(provider) && isNonBlank(apiKey) && transactionalEmailsApi != null) {
            SendSmtpEmail email = new SendSmtpEmail()
                    .sender(new SendSmtpEmailSender().email(fromAddress).name(fromName))
                    .addToItem(new SendSmtpEmailTo().email(toEmail))
                    .subject(subject)
                    .htmlContent(htmlContent)
                    .textContent(textContent);
            if (attachment != null) {
                email.addAttachmentItem(attachment);
            }

            try {
                CreateSmtpEmail response = transactionalEmailsApi.sendTransacEmail(email);
                String msgId = response != null ? response.getMessageId() : null;
                log.info("[EmailService:BrevoSDK] Sent email to={} subject=\"{}\" messageId={}", toEmail, subject, msgId);
                return new DeliveryOutcome("SENT", msgId, null);
            } catch (ApiException ex) {
                String errDetail = isNonBlank(ex.getResponseBody()) ? ex.getResponseBody() : ex.getMessage();
                log.warn("[EmailService:BrevoSDK] Failed sending email to={} status={} error={}", toEmail, ex.getCode(), errDetail);
                return new DeliveryOutcome("FAILED", null, truncate(errDetail, 500));
            } catch (Exception ex) {
                log.warn("[EmailService:BrevoSDK] Unexpected error sending email to={}: {}", toEmail, ex.getMessage());
                return new DeliveryOutcome("FAILED", null, truncate(ex.getMessage(), 500));
            }
        }

        String simulatedId = "test-" + UUID.randomUUID();
        log.warn("[EmailService:SMTP_UNCONFIGURED] Skipping external mail delivery to={} subject=\"{}\" attachment={}",
                toEmail,
                subject,
                attachment != null ? attachment.getName() : "none");
        return new DeliveryOutcome("SENT", simulatedId, null);
    }

    private DeliveryOutcome sendViaSmtp(
            String toEmail,
            String subject,
            String htmlContent,
            String textContent,
            String attachmentName,
            byte[] attachmentBytes) {
        try {
            MimeMessage message = javaMailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(
                    message,
                    MimeMessageHelper.MULTIPART_MODE_MIXED_RELATED,
                    StandardCharsets.UTF_8.name());
            helper.setFrom(fromAddress, fromName);
            helper.setTo(toEmail);
            helper.setSubject(subject);
            helper.setText(
                    isNonBlank(textContent) ? textContent : "",
                    isNonBlank(htmlContent) ? htmlContent : textContent);

            if (htmlContent != null
                    && htmlContent.contains("cid:" + LOGO_CONTENT_ID)
                    && SABHA_LOGO_BYTES != null
                    && SABHA_LOGO_BYTES.length > 0) {
                helper.addInline(LOGO_CONTENT_ID, new ByteArrayResource(SABHA_LOGO_BYTES), "image/png");
            }

            if (isNonBlank(attachmentName) && attachmentBytes != null && attachmentBytes.length > 0) {
                String contentType = attachmentName.toLowerCase(Locale.ROOT).endsWith(".ics")
                        ? "text/calendar; charset=UTF-8; method=REQUEST"
                        : "application/octet-stream";
                helper.addAttachment(attachmentName, new ByteArrayResource(attachmentBytes), contentType);
            }

            javaMailSender.send(message);
            String msgId = "smtp-" + UUID.randomUUID();
            log.info("[EmailService:BrevoSMTP] Sent email to={} subject=\"{}\"", toEmail, subject);
            return new DeliveryOutcome("SENT", msgId, null);
        } catch (MessagingException | MailException | UnsupportedEncodingException ex) {
            log.warn("[EmailService:BrevoSMTP] Failed sending email to={}: {}", toEmail, ex.getMessage());
            return new DeliveryOutcome("FAILED", null, truncate(ex.getMessage(), 500));
        }
    }

    private static byte[] loadSabhaLogoBytes() {
        try (InputStream is = new ClassPathResource(LOGO_CLASSPATH).getInputStream()) {
            return is.readAllBytes();
        } catch (IOException ex) {
            return null;
        }
    }

    private static String buildBrandedEmailHtml(
            String badgeLabel,
            String heading,
            String subtitle,
            String bodyHtml,
            String footerNote) {
        return """
                <!DOCTYPE html>
                <html lang="en">
                <body style="margin:0;padding:0;background-color:#F3F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
                  <table role="presentation" width="100%%" cellpadding="0" cellspacing="0" style="background-color:#F3F5F9;padding:28px 14px;">
                    <tr>
                      <td align="center">
                        <table role="presentation" width="100%%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#FFFFFF;border:1px solid #E5E7EB;border-radius:16px;overflow:hidden;box-shadow:0 8px 24px rgba(15,23,42,0.06);">
                          <tr>
                            <td style="background-color:#0F172A;padding:20px 26px;">
                              <table role="presentation" width="100%%" cellpadding="0" cellspacing="0">
                                <tr>
                                  <td valign="middle" style="width:48px;">
                                    <img src="cid:%s" alt="Sabha" width="40" height="40" style="display:block;border-radius:8px;border:0;outline:none;" />
                                  </td>
                                  <td valign="middle" style="padding-left:10px;">
                                    <div style="font-size:20px;font-weight:800;letter-spacing:-0.02em;color:#FFFFFF;line-height:1.1;">sabha</div>
                                    <div style="font-size:10px;font-weight:600;letter-spacing:1.4px;text-transform:uppercase;color:#94A3B8;margin-top:3px;">THE MEETING PLATFORM</div>
                                  </td>
                                  <td valign="middle" align="right">
                                    <span style="display:inline-block;padding:5px 11px;border-radius:9999px;background-color:#1E293B;border:1px solid #334155;font-size:11px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;color:#93C5FD;">%s</span>
                                  </td>
                                </tr>
                              </table>
                            </td>
                          </tr>
                          <tr>
                            <td style="padding:28px 26px 24px;">
                              <h1 style="margin:0 0 6px;font-size:22px;font-weight:700;color:#111827;line-height:1.3;">%s</h1>
                              <p style="margin:0 0 20px;font-size:13.5px;color:#6B7280;line-height:1.5;">%s</p>
                              %s
                            </td>
                          </tr>
                          <tr>
                            <td style="background-color:#F9FAFB;border-top:1px solid #E5E7EB;padding:16px 26px;">
                              <p style="margin:0;font-size:12px;line-height:1.5;color:#6B7280;">%s</p>
                              <p style="margin:6px 0 0;font-size:11.5px;color:#9CA3AF;">&copy; Sabha Meetings &middot; Secure Video Conferencing &amp; Collaboration</p>
                            </td>
                          </tr>
                        </table>
                      </td>
                    </tr>
                  </table>
                </body>
                </html>
                """.formatted(
                LOGO_CONTENT_ID,
                escapeHtml(badgeLabel),
                escapeHtml(heading),
                escapeHtml(subtitle),
                bodyHtml,
                escapeHtml(footerNote));
    }

    private static String buildMeetingInviteHtml(
            String title,
            String hostName,
            String dateText,
            int durationMinutes,
            String meetingCode,
            String passwordLabel,
            String joinLink,
            String googleCalendarUrl,
            boolean hasIcsAttachment) {
        String bodyHtml = """
                <p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:#374151;">
                  <strong>%s</strong> has invited you to a scheduled <strong>Sabha</strong> video meeting. Review the details below to join or add this event to your Google Calendar.
                </p>
                %s
                %s
                <p style="margin:14px 0 0;font-size:12.5px;line-height:1.6;color:#6B7280;">
                  Having trouble with the buttons above? Copy and paste this link in your browser:<br/>
                  <a href="%s" style="color:#0B5CFF;word-break:break-all;">%s</a>
                </p>
                """.formatted(
                escapeHtml(hostName),
                buildMeetingDetailsTableHtml(title, hostName, dateText, durationMinutes, meetingCode, passwordLabel, joinLink),
                buildInviteButtonsHtml(joinLink, googleCalendarUrl),
                escapeHtml(joinLink),
                escapeHtml(joinLink));
        String footer = hasIcsAttachment
                ? "A standard .ics calendar invitation is also attached for Outlook and Apple Calendar."
                : "You can save this invitation directly to Google Calendar using the button above.";
        return buildBrandedEmailHtml(
                "Meeting Invite",
                title,
                "Hosted by " + hostName,
                bodyHtml,
                footer);
    }

    private static String buildMeetingDetailsTableHtml(
            String title,
            String hostName,
            String dateText,
            int durationMinutes,
            String meetingCode,
            String passwordLabel,
            String joinLink) {
        return """
                <table role="presentation" width="100%%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;">
                  <tr>
                    <td style="padding:12px 16px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#64748B;width:130px;font-weight:600;">Meeting Title</td>
                    <td style="padding:12px 16px;border-bottom:1px solid #E2E8F0;font-size:14px;color:#0F172A;font-weight:700;">%s</td>
                  </tr>
                  <tr>
                    <td style="padding:12px 16px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#64748B;font-weight:600;">Date &amp; Time</td>
                    <td style="padding:12px 16px;border-bottom:1px solid #E2E8F0;font-size:14px;color:#0F172A;font-weight:600;">%s (%d min)</td>
                  </tr>
                  <tr>
                    <td style="padding:12px 16px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#64748B;font-weight:600;">Host</td>
                    <td style="padding:12px 16px;border-bottom:1px solid #E2E8F0;font-size:14px;color:#0F172A;">%s</td>
                  </tr>
                  <tr>
                    <td style="padding:12px 16px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#64748B;font-weight:600;">Meeting ID</td>
                    <td style="padding:12px 16px;border-bottom:1px solid #E2E8F0;font-family:'Courier New',Consolas,monospace;font-size:14px;color:#0F172A;font-weight:600;">%s</td>
                  </tr>
                  <tr>
                    <td style="padding:12px 16px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#64748B;font-weight:600;">Password</td>
                    <td style="padding:12px 16px;border-bottom:1px solid #E2E8F0;">
                      <span style="display:inline-block;padding:4px 10px;border-radius:6px;background-color:#EEF4FF;border:1px solid #BFDBFE;font-family:'Courier New',Consolas,monospace;font-size:14px;font-weight:700;letter-spacing:1.2px;color:#1D4ED8;">%s</span>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:12px 16px;font-size:13px;color:#64748B;font-weight:600;">Meeting Link</td>
                    <td style="padding:12px 16px;font-size:13px;">
                      <a href="%s" style="color:#0B5CFF;font-weight:600;word-break:break-all;text-decoration:underline;">%s</a>
                    </td>
                  </tr>
                </table>
                """.formatted(
                escapeHtml(title),
                escapeHtml(dateText),
                durationMinutes,
                escapeHtml(hostName),
                escapeHtml(meetingCode),
                escapeHtml(passwordLabel),
                escapeHtml(joinLink),
                escapeHtml(joinLink));
    }

    private static String buildInviteButtonsHtml(String joinLink, String googleCalendarUrl) {
        return """
                <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 8px;">
                  <tr>
                    <td style="padding-right:10px;padding-bottom:8px;">
                      <a href="%s" style="display:inline-block;background-color:#0B5CFF;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;">
                        Join Sabha Meeting
                      </a>
                    </td>
                    <td style="padding-bottom:8px;">
                      <a href="%s" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:#FFFFFF;color:#111827;text-decoration:none;font-weight:600;font-size:14px;padding:11px 18px;border-radius:10px;border:1px solid #CBD5E1;">
                        &#128197; Add to Google Calendar
                      </a>
                    </td>
                  </tr>
                </table>
                """.formatted(escapeHtml(joinLink), escapeHtml(googleCalendarUrl));
    }

    private void persistInvite(Meeting meeting, String recipientEmail, String status, String error) {
        if (meetingInviteRepository == null || meeting == null || meeting.getId() == null) {
            return;
        }
        meetingInviteRepository.save(MeetingInvite.builder()
                .meeting(meeting)
                .recipientEmail(truncate(recipientEmail, 255))
                .status(status)
                .errorMessage(truncate(error, 512))
                .sentAt(Instant.now())
                .build());
    }

    private static TransactionalEmailsApi buildDefaultApi(String provider, String apiKey, String brevoBaseUrl) {
        if (!"brevo".equalsIgnoreCase(provider) || !isNonBlank(apiKey)) {
            return null;
        }
        ApiClient client = new ApiClient();
        client.setApiKey(apiKey.trim());
        if (isNonBlank(brevoBaseUrl)) {
            client.setBasePath(brevoBaseUrl.trim());
        }
        return new TransactionalEmailsApi(client);
    }

    private static List<String> normalizeEmails(List<String> rawEmails) {
        Set<String> dedup = new LinkedHashSet<>();
        if (rawEmails == null) {
            return List.of();
        }
        for (String item : rawEmails) {
            if (item == null) {
                continue;
            }
            for (String token : item.split("[,;\\s]+")) {
                String trimmed = token.trim();
                if (!trimmed.isEmpty()) {
                    dedup.add(trimmed);
                }
            }
        }
        return new ArrayList<>(dedup);
    }

    public static boolean isValidEmail(String email) {
        return isNonBlank(email) && EMAIL_PATTERN.matcher(email.trim()).matches();
    }

    private static String hostDisplayName(Meeting meeting) {
        return meeting.getHost() != null && isNonBlank(meeting.getHost().getName())
                ? meeting.getHost().getName()
                : "Host";
    }

    private static Instant resolveMeetingStartInstant(Meeting meeting) {
        if (meeting.getScheduledAt() != null) {
            return meeting.getScheduledAt();
        }
        if (meeting.getStartedAt() != null) {
            return meeting.getStartedAt();
        }
        return Instant.now();
    }

    private static String resolveMeetingPassword(Meeting meeting) {
        return isNonBlank(meeting.getHostPasscode()) ? meeting.getHostPasscode().trim() : null;
    }

    private static String formatMeetingPasswordDisplay(Meeting meeting) {
        String raw = resolveMeetingPassword(meeting);
        if (raw != null) {
            return raw;
        }
        return isNonBlank(meeting.getPasscode())
                ? "Required (ask host for passcode)"
                : "No password required";
    }

    private static String formatMeetingTime(Meeting meeting) {
        if (meeting.getScheduledAt() == null) {
            Instant instant = meeting.getStartedAt() != null ? meeting.getStartedAt() : Instant.now();
            return "Instant Meeting · " + DISPLAY_DATE_FORMAT.format(instant);
        }
        return DISPLAY_DATE_FORMAT.format(meeting.getScheduledAt());
    }

    private static String urlEncode(String value) {
        return URLEncoder.encode(value != null ? value : "", StandardCharsets.UTF_8);
    }

    private static String normalizeBaseUrl(String url) {
        if (!isNonBlank(url)) {
            return "http://localhost:3000";
        }
        String first = url.split(",")[0].trim();
        return first.endsWith("/") ? first.substring(0, first.length() - 1) : first;
    }

    private static boolean isNonBlank(String value) {
        return value != null && !value.isBlank();
    }

    private static String escapeHtml(String value) {
        if (value == null) {
            return "";
        }
        return value
                .replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;");
    }

    private static String escapeIcs(String value) {
        if (value == null) {
            return "";
        }
        return value
                .replace("\\", "\\\\")
                .replace("\r\n", "\\n")
                .replace("\n", "\\n")
                .replace(";", "\\;")
                .replace(",", "\\,");
    }

    private static String truncate(String value, int maxLen) {
        if (value == null || value.length() <= maxLen) {
            return value;
        }
        return value.substring(0, maxLen);
    }

    private record DeliveryOutcome(String status, String messageId, String error) {
    }
}
