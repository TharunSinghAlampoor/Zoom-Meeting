/**
 * Formats non-negative seconds as a WebVTT timestamp (HH:MM:SS.mmm).
 */
export function formatVttTimestamp(rawSeconds) {
  const safe = Math.max(0, Number.isFinite(Number(rawSeconds)) ? Number(rawSeconds) : 0);
  const totalMs = Math.round(safe * 1000);
  const hours = Math.floor(totalMs / 3600000);
  const minutes = Math.floor((totalMs % 3600000) / 60000);
  const seconds = Math.floor((totalMs % 60000) / 1000);
  const millis = totalMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(
    seconds
  ).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

/**
 * Serializes recorded meeting caption cues into a standards-compliant WebVTT string.
 */
export function cuesToWebVtt(cues = []) {
  if (!Array.isArray(cues) || cues.length === 0) {
    return '';
  }
  const lines = ['WEBVTT', ''];
  let idx = 1;
  for (const cue of cues) {
    const cleanText = String(cue?.text || '').replace(/\r?\n/g, ' ').trim();
    if (!cleanText) {
      continue;
    }
    const startSec = Math.max(0, Number(cue.startSec) || 0);
    const endSec = Math.max(startSec + 1.2, Number(cue.endSec) || startSec + 3.2);
    const prefix = cue?.speaker ? `${String(cue.speaker).trim()}: ` : '';
    lines.push(String(idx++));
    lines.push(`${formatVttTimestamp(startSec)} --> ${formatVttTimestamp(endSec)}`);
    lines.push(`${prefix}${cleanText}`);
    lines.push('');
  }
  return idx > 1 ? lines.join('\n') : '';
}

/**
 * Converts SubRip (.srt) subtitle text into WebVTT so imported files load directly in Video.js.
 */
export function srtToWebVtt(rawText = '') {
  const trimmed = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return '';
  }
  if (/^WEBVTT/i.test(trimmed)) {
    return trimmed;
  }
  const converted = trimmed
    .replace(/\r+/g, '')
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${converted}\n`;
}

function parseTimestampToSeconds(ts) {
  const parts = String(ts || '').trim().replace(',', '.').split(':');
  if (parts.length === 2) {
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  if (parts.length === 3) {
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
  }
  return NaN;
}

/**
 * Parses a WebVTT string into timed cue objects for preview/lookup.
 */
export function parseWebVttCues(vttText = '') {
  const clean = String(vttText || '').replace(/\r+/g, '').trim();
  if (!clean) {
    return [];
  }
  const blocks = clean.split(/\n{2,}/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    const timingIdx = lines.findIndex((line) => line.includes('-->'));
    if (timingIdx < 0) {
      continue;
    }
    const [rawStart, rawEndRest] = lines[timingIdx].split('-->');
    const rawEnd = String(rawEndRest || '').trim().split(/\s+/)[0];
    const startSec = parseTimestampToSeconds(rawStart);
    const endSec = parseTimestampToSeconds(rawEnd);
    const text = lines
      .slice(timingIdx + 1)
      .join(' ')
      .trim();
    if (Number.isFinite(startSec) && Number.isFinite(endSec) && text) {
      cues.push({
        id: `${cues.length + 1}`,
        startSec,
        endSec,
        text,
      });
    }
  }
  return cues;
}
