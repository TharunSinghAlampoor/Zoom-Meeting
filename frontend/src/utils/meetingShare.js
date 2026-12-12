import { buildMeetingInviteLink } from '../api/meetings';

function formatMeetingWindow(meeting) {
  const startRaw = meeting?.startTime || meeting?.scheduledStart;
  const endRaw = meeting?.endTime;
  if (!startRaw) {
    return '';
  }
  const start = new Date(startRaw);
  if (Number.isNaN(start.getTime())) {
    return '';
  }
  const datePart = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(start);
  const startTimePart = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(start);

  if (endRaw) {
    const end = new Date(endRaw);
    if (!Number.isNaN(end.getTime())) {
      const endTimePart = new Intl.DateTimeFormat('en-US', {
        hour: 'numeric',
        minute: '2-digit',
      }).format(end);
      return `${datePart} · ${startTimePart} - ${endTimePart}`;
    }
  }
  if (meeting?.durationMinutes) {
    return `${datePart} · ${startTimePart} (${meeting.durationMinutes} min)`;
  }
  return `${datePart} · ${startTimePart}`;
}

/**
 * Formats complete human-readable Sabha meeting invitation details for copying or sharing.
 */
export function buildMeetingInvitationText(meeting) {
  const code = meeting?.meetingCode || meeting?.code || '';
  const title = meeting?.title || (code ? `Sabha Meeting ${code}` : 'Sabha Meeting');
  const passcode = meeting?.hostPasscode || meeting?.passcode || '';
  const inviteLink = code ? buildMeetingInviteLink(code) : '';
  const timeText = formatMeetingWindow(meeting);
  const hostName = meeting?.hostName || '';

  const lines = ['Sabha Meeting Invitation', `Topic: ${title}`];
  if (hostName) {
    lines.push(`Host: ${hostName}`);
  }
  if (timeText) {
    lines.push(`Time: ${timeText}`);
  }
  if (inviteLink) {
    lines.push(`Join Link: ${inviteLink}`);
  }
  if (code) {
    lines.push(`Meeting ID: ${code}`);
  }
  if (passcode) {
    lines.push(`Passcode: ${passcode}`);
  }
  if (!code && meeting?.description) {
    lines.push(`Details: ${String(meeting.description).trim()}`);
  }
  return lines.join('\n');
}

/**
 * Copies text to clipboard using Clipboard API with textarea fallback.
 */
export async function copyTextSafely(text) {
  const value = String(text || '');
  if (!value) {
    return false;
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fallback below when Clipboard API is blocked.
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = value;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      textarea.remove();
      return copied;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Triggers native OS Web Share when supported, otherwise copies complete meeting details.
 */
export async function shareMeetingWithFallback(meeting, toast) {
  const code = meeting?.meetingCode || meeting?.code || '';
  const title = meeting?.title || (code ? `Sabha Meeting ${code}` : 'Sabha Meeting');
  const url = code ? buildMeetingInviteLink(code) : undefined;
  const detailsText = buildMeetingInvitationText(meeting);

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title,
        text: detailsText,
        url,
      });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to copy on share rejection/unsupported payloads.
    }
  }

  const ok = await copyTextSafely(detailsText);
  if (ok) {
    toast?.success('Meeting details copied for sharing');
    return 'copied';
  }
  toast?.error('Unable to copy meeting details.');
  return 'failed';
}
