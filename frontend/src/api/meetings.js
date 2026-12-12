import client, { API_BASE_URL, getStoredToken } from './client';

function joinTokenConfig(joinToken, params) {
  const config = {};
  if (joinToken) {
    config.headers = { Authorization: `Bearer ${joinToken}` };
  }
  if (params) {
    config.params = params;
  }
  return config;
}

export async function createMeeting(payload) {
  const { data } = await client.post('/api/meetings', payload);
  return data;
}

export async function getMyMeetings({ page = 0, size = 10 } = {}) {
  const { data } = await client.get('/api/meetings/mine', {
    params: { page, size },
  });
  return data;
}

export async function getMeetingByCode(code) {
  const { data } = await client.get(`/api/meetings/${encodeURIComponent(code)}`);
  return data;
}

export async function joinMeeting(code, payload = {}) {
  const { data } = await client.post(`/api/meetings/${encodeURIComponent(code)}/join`, payload);
  return data;
}

export async function endMeeting(code) {
  const { data } = await client.post(`/api/meetings/${encodeURIComponent(code)}/end`);
  return data;
}

export async function updateMeeting(code, payload) {
  const { data } = await client.patch(`/api/meetings/${encodeURIComponent(code)}`, payload);
  return data;
}

export async function getWaitingParticipants(code) {
  const { data } = await client.get(`/api/meetings/${encodeURIComponent(code)}/waiting`);
  return data;
}

export async function getChatHistory(code, { since, limit = 50, joinToken } = {}) {
  const params = {};
  if (since) {
    params.since = since;
  }
  if (limit != null) {
    params.limit = limit;
  }
  const { data } = await client.get(
    `/api/meetings/${encodeURIComponent(code)}/chat`,
    joinTokenConfig(joinToken, Object.keys(params).length > 0 ? params : undefined)
  );
  return data;
}

export async function startRecording(code) {
  const { data } = await client.post(`/api/meetings/${encodeURIComponent(code)}/recordings/start`);
  return data;
}

function recordingUploadFilename(code, blob) {
  const mime = String(blob?.type || '').toLowerCase();
  const ext = mime.includes('mp4')
    ? 'mp4'
    : mime.includes('ogg')
      ? 'ogg'
      : mime.includes('matroska') || mime.includes('mkv')
        ? 'mkv'
        : 'webm';
  return `sabha-meeting-recording-${code}.${ext}`;
}

export async function stopRecording(code, blob, subtitleVtt) {
  if (blob || subtitleVtt) {
    const form = new FormData();
    if (blob) {
      form.append('file', blob, recordingUploadFilename(code, blob));
    }
    if (subtitleVtt) {
      form.append('subtitleVtt', subtitleVtt);
    }
    const { data } = await client.post(
      `/api/meetings/${encodeURIComponent(code)}/recordings/stop`,
      form,
      { timeout: 180000 }
    );
    return data;
  }
  const { data } = await client.post(
    `/api/meetings/${encodeURIComponent(code)}/recordings/stop`,
    undefined,
    { timeout: 60000 }
  );
  return data;
}

export async function uploadRecording(code, blob, subtitleVtt) {
  const form = new FormData();
  form.append('file', blob, recordingUploadFilename(code, blob));
  if (subtitleVtt) {
    form.append('subtitleVtt', subtitleVtt);
  }
  const { data } = await client.post(
    `/api/meetings/${encodeURIComponent(code)}/recordings/upload`,
    form,
    { timeout: 180000 }
  );
  return data;
}

export async function getActiveRecording(code, joinToken) {
  const res = await client.get(
    `/api/meetings/${encodeURIComponent(code)}/recordings/active`,
    joinTokenConfig(joinToken)
  );
  return res.status === 204 ? null : res.data;
}

export async function getMeetingRecordings(code) {
  const { data } = await client.get(`/api/meetings/${encodeURIComponent(code)}/recordings`);
  return data;
}

export async function getMyRecordings() {
  const { data } = await client.get('/api/recordings/mine');
  return data;
}

export async function getRecordingPresignedUrl(recordingId, { download = false } = {}) {
  const { data } = await client.get(`/api/recordings/${recordingId}/presigned-url`, {
    params: download ? { download: true } : undefined,
  });
  return data;
}

export async function deleteRecording(recordingId) {
  await client.delete(`/api/recordings/${recordingId}`);
}

export function isSafeMediaUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/api/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'blob:';
  } catch {
    return false;
  }
}

export function resolveRecordingMediaUrl(rawUrl) {
  if (!isSafeMediaUrl(rawUrl)) return '';
  const trimmed = rawUrl.trim();
  const base = String(API_BASE_URL || '').replace(/\/+$/, '');
  if (trimmed.startsWith('/')) {
    return `${base}${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.pathname.startsWith('/api/recordings/') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
      base
    ) {
      const apiOrigin = new URL(base).origin;
      if (apiOrigin !== parsed.origin) {
        return `${apiOrigin}${parsed.pathname}${parsed.search}`;
      }
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

export function buildRecordingMediaUrl(recordingId, { download = false } = {}) {
  const base = String(API_BASE_URL || '').replace(/\/+$/, '');
  const query = new URLSearchParams();
  if (download) {
    query.set('download', 'true');
  }
  const qs = query.toString();
  return `${base}/api/recordings/${recordingId}/media${qs ? `?${qs}` : ''}`;
}

export async function getBreakoutRooms(code, joinToken) {
  const { data } = await client.get(
    `/api/meetings/${encodeURIComponent(code)}/breakout-rooms`,
    joinTokenConfig(joinToken)
  );
  return data;
}

export async function createBreakoutRooms(code, payload) {
  const { data } = await client.post(
    `/api/meetings/${encodeURIComponent(code)}/breakout-rooms`,
    payload
  );
  return data;
}

export async function assignBreakoutParticipant(code, payload) {
  const { data } = await client.post(
    `/api/meetings/${encodeURIComponent(code)}/breakout-rooms/assign`,
    payload
  );
  return data;
}

export async function openBreakoutRooms(code) {
  const { data } = await client.post(
    `/api/meetings/${encodeURIComponent(code)}/breakout-rooms/open`
  );
  return data;
}

export async function closeBreakoutRooms(code) {
  const { data } = await client.post(
    `/api/meetings/${encodeURIComponent(code)}/breakout-rooms/close`
  );
  return data;
}

export async function broadcastBreakoutMessage(code, message) {
  await client.post(`/api/meetings/${encodeURIComponent(code)}/breakout-rooms/broadcast`, {
    message,
  });
}

export async function joinBreakoutRoomAsHost(code, roomId) {
  const { data } = await client.post(
    `/api/meetings/${encodeURIComponent(code)}/breakout-rooms/${roomId}/join`
  );
  return data;
}

export async function listPolls(code, joinToken) {
  const { data } = await client.get(
    `/api/meetings/${encodeURIComponent(code)}/polls`,
    joinTokenConfig(joinToken)
  );
  return data;
}

export async function createPoll(code, payload) {
  const { data } = await client.post(`/api/meetings/${encodeURIComponent(code)}/polls`, payload);
  return data;
}

export async function launchPoll(code, pollId) {
  const { data } = await client.post(`/api/polls/${pollId}/launch`);
  return data;
}

export async function votePoll(code, pollId, selection, joinToken) {
  const ids = Array.isArray(selection) ? selection : [selection];
  const body =
    ids.length === 1 ? { optionId: ids[0], optionIds: ids } : { optionIds: ids };
  const { data } = await client.post(
    `/api/polls/${pollId}/vote`,
    body,
    joinTokenConfig(joinToken)
  );
  return data;
}

export async function endPoll(code, pollId) {
  const { data } = await client.post(`/api/polls/${pollId}/end`);
  return data;
}

export async function getPollResults(code, pollId, joinToken) {
  const { data } = await client.get(
    `/api/polls/${pollId}/results`,
    joinTokenConfig(joinToken)
  );
  return data;
}

export async function sharePollResults(code, pollId) {
  const { data } = await client.post(`/api/polls/${pollId}/share`);
  return data;
}

export async function exportPollCsv(code, pollId) {
  const { data } = await client.get(
    `/api/polls/${pollId}/export`,
    { responseType: 'blob' }
  );
  return data;
}

export async function inviteMeetingEmails(code, emails) {
  const { data } = await client.post(
    `/api/meetings/${encodeURIComponent(code)}/invite`,
    { emails }
  );
  return data;
}

export async function fetchLiveKitToken(code, joinToken) {
  const config = joinToken ? { headers: { Authorization: `Bearer ${joinToken}` } } : {};
  const { data } = await client.post(
    `/api/meetings/${encodeURIComponent(code)}/livekit-token`,
    {},
    config
  );
  return data;
}

/**
 * Parses either a raw code ("123-456-7890") or a pasted Zoom Clone URL into a clean meeting code.
 */
export function extractMeetingCode(rawInput) {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return '';
  }

  try {
    if (trimmed.includes('://') || trimmed.startsWith('/')) {
      const parsedUrl = new URL(trimmed, 'http://localhost');
      const queryCode = parsedUrl.searchParams.get('code');
      if (queryCode) {
        return queryCode.trim();
      }
      const segments = parsedUrl.pathname.split('/').filter(Boolean);
      const meetingIndex = segments.indexOf('meeting');
      if (meetingIndex !== -1 && segments[meetingIndex + 1]) {
        return segments[meetingIndex + 1].trim();
      }
      if (segments.length > 0) {
        return segments[segments.length - 1].trim();
      }
    }
  } catch {
    // Fall back to direct pattern matching below for non-URL strings.
  }

  const codeMatch = trimmed.match(/\b\d{3}-\d{3}-\d{4}\b/);
  return codeMatch ? codeMatch[0] : trimmed;
}

export function generateMeetingPasscode() {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return String(100000 + (arr[0] % 900000));
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function formatLocalDateInput(date = new Date()) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatLocalTimeInput(date = new Date()) {
  const d = new Date(date);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatLocalDateTimeInput(date = new Date()) {
  return `${formatLocalDateInput(date)}T${formatLocalTimeInput(date)}`;
}

/**
 * Computes a valid non-past default [start, end] scheduling slot (1 hour duration).
 * - If preferredDate is strictly after today, uses 09:00-10:00 on that day.
 * - If preferredDate is today or in the past, rounds current time up to the next 30-minute boundary.
 */
export function getDefaultScheduleWindow(preferredDate) {
  const now = new Date();
  const todayKey = formatLocalDateInput(now);
  const preferredKey = preferredDate ? formatLocalDateInput(preferredDate) : todayKey;

  if (preferredKey > todayKey) {
    return {
      date: preferredKey,
      startTime: '09:00',
      endTime: '10:00',
    };
  }

  const nextStart = new Date(now.getTime());
  nextStart.setSeconds(0, 0);
  const remainder = nextStart.getMinutes() % 30;
  nextStart.setMinutes(nextStart.getMinutes() + (remainder === 0 ? 30 : 30 - remainder));

  const nextEnd = new Date(nextStart.getTime() + 60 * 60 * 1000);
  return {
    date: formatLocalDateInput(nextStart),
    startTime: formatLocalTimeInput(nextStart),
    endTime: formatLocalTimeInput(nextEnd),
  };
}

export function buildMeetingInviteLink(meetingCode) {
  if (typeof window === 'undefined') {
    return `/join?code=${meetingCode}`;
  }
  return `${window.location.origin}/join?code=${encodeURIComponent(meetingCode)}`;
}

export function openMeetingInNewTab(meetingCode, fallbackNavigate) {
  const path = `/meeting/${encodeURIComponent(meetingCode)}`;
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    const popup = window.open(path, '_blank');
    if (popup) {
      popup.focus?.();
      return true;
    }
  }
  if (typeof fallbackNavigate === 'function') {
    fallbackNavigate(path);
  }
  return false;
}
