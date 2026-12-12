import client from './client';
import { buildMeetingInviteLink } from './meetings';

export async function getEvents(start, end) {
  const params = {};
  if (start) {
    params.start = typeof start === 'string' ? start : new Date(start).toISOString();
  }
  if (end) {
    params.end = typeof end === 'string' ? end : new Date(end).toISOString();
  }
  const { data } = await client.get('/api/calendar/events', { params });
  return Array.isArray(data) ? data : [];
}

export async function createEvent(payload) {
  const { data } = await client.post('/api/calendar/events', payload);
  return data;
}

export async function deleteEvent(id) {
  await client.delete(`/api/calendar/events/${id}`);
}

export async function importGoogleCalendarIcs(icsContent) {
  const { data } = await client.post('/api/calendar/import-ics', { icsContent });
  return data;
}

export async function downloadEventIcs(eventId, title = 'zoom-event') {
  const { data } = await client.get(`/api/calendar/events/${eventId}/ics`, {
    responseType: 'blob',
  });
  triggerIcsDownload(data, `${title.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() || 'event'}.ics`);
}

export async function downloadAllCalendarIcs() {
  const { data } = await client.get('/api/calendar/export.ics', {
    responseType: 'blob',
  });
  triggerIcsDownload(data, 'zoom-workplace-calendar.ics');
}

function triggerIcsDownload(blobData, filename) {
  const blob = blobData instanceof Blob ? blobData : new Blob([blobData], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function toGoogleUtcStamp(iso) {
  const d = new Date(iso);
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function buildGoogleCalendarUrl(event) {
  if (!event?.startTime) {
    return 'https://calendar.google.com/calendar/u/0/r';
  }
  const start = toGoogleUtcStamp(event.startTime);
  const end = toGoogleUtcStamp(
    event.endTime || new Date(new Date(event.startTime).getTime() + 60 * 60 * 1000).toISOString()
  );
  const joinUrl = event.meetingCode ? buildMeetingInviteLink(event.meetingCode) : '';
  const detailsParts = [];
  if (event.description) {
    detailsParts.push(event.description);
  }
  if (joinUrl) {
    detailsParts.push(`Join Sabha Meeting: ${joinUrl}`);
    detailsParts.push(`Meeting ID: ${event.meetingCode}`);
  }
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title || 'Sabha Meeting',
    dates: `${start}/${end}`,
  });
  if (detailsParts.length > 0) {
    params.set('details', detailsParts.join('\n\n'));
  }
  if (joinUrl) {
    params.set('location', joinUrl);
  }
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
