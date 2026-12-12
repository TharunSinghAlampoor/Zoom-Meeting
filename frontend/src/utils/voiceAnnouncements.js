const STAGE_MESSAGES = {
  IN_PROGRESS: 'Recording in progress',
  STOP: 'Recording stopped',
};

// Strictly female ("lady") voice preference order, prioritizing natural US English Zoom-like voices.
const FEMALE_VOICE_PRIORITY = [
  'Microsoft Ava Online',
  'Microsoft Aria Online',
  'Microsoft Jenny Online',
  'Microsoft Emma Online',
  'Microsoft Michelle Online',
  'Google US English',
  'Microsoft Ava',
  'Microsoft Aria',
  'Microsoft Jenny',
  'Microsoft Emma',
  'Microsoft Michelle',
  'Microsoft Ana',
  'Samantha',
  'Ava',
  'Allison',
  'Google UK English Female',
  'Microsoft Libby Online',
  'Microsoft Sonia Online',
  'Microsoft Libby',
  'Microsoft Sonia',
  'Karen',
  'Victoria',
  'Moira',
  'Tessa',
  'Microsoft Zira',
  'Microsoft Hazel',
  'Microsoft Susan',
  'Microsoft Catherine',
  'Microsoft Linda',
  'Microsoft Eva',
];

const MALE_VOICE_NAME_RE =
  /\b(male|man|boy|david|mark|daniel|george|guy|ryan|andrew|brian|christopher|eric|roger|steffan|sean|liam|william|thomas|james|richard|oliver|alex|fred|bruce|ralph|albert|rishi|aaron|arthur|eddy|reed|rocko|grandpa|jacques|luca|junior)\b/i;

const FEMALE_VOICE_NAME_RE =
  /\b(female|woman|lady|aria|jenny|ava|emma|michelle|ana|zira|samantha|karen|victoria|moira|tessa|hazel|susan|libby|sonia|natasha|catherine|linda|eva|heera|serena|kate|fiona|veena|allison|stephanie|sara|claire|google us english)\b/i;

let lastAnnouncement = { stage: '', ts: 0 };
let lockedVoiceName = '';
let activeUtterance = null;
let pendingSpeakTimer = null;
let speechSeq = 0;

if (typeof window !== 'undefined' && window.speechSynthesis) {
  try {
    // Trigger browser async voice list loading early so a female voice is ready before recording starts.
    window.speechSynthesis.getVoices?.();
  } catch {
    // Ignore speech synthesis initialization errors.
  }
}

function playRecordingChime(kind) {
  if (typeof window === 'undefined') {
    return;
  }
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    return;
  }
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = kind === 'STOP' ? [784, 587.33] : [587.33, 880];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const t0 = now + idx * 0.11;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.05, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.15);
    });
    setTimeout(() => {
      ctx.close?.().catch(() => {});
    }, 450);
  } catch {
    // Ignore audio context autoplay or hardware restrictions.
  }
}

function isFemaleVoiceCandidate(voice) {
  const name = voice?.name || '';
  if (!name || MALE_VOICE_NAME_RE.test(name)) {
    return false;
  }
  return (
    FEMALE_VOICE_PRIORITY.some((needle) => name.includes(needle)) ||
    FEMALE_VOICE_NAME_RE.test(name)
  );
}

function findPreferredFemaleVoice(voices) {
  if (!Array.isArray(voices) || voices.length === 0) {
    return null;
  }
  const femaleVoices = voices.filter(isFemaleVoiceCandidate);
  if (femaleVoices.length === 0) {
    return null;
  }

  for (const needle of FEMALE_VOICE_PRIORITY) {
    const exactLangMatch = femaleVoices.find(
      (v) => v.name?.includes(needle) && v.lang?.toLowerCase().startsWith('en')
    );
    if (exactLangMatch) {
      return exactLangMatch;
    }
    const anyLangMatch = femaleVoices.find((v) => v.name?.includes(needle));
    if (anyLangMatch) {
      return anyLangMatch;
    }
  }

  return (
    femaleVoices.find((v) => v.lang?.toLowerCase().startsWith('en-us')) ||
    femaleVoices.find((v) => v.lang?.toLowerCase().startsWith('en')) ||
    femaleVoices[0]
  );
}

function selectFemaleZoomVoice(synth) {
  try {
    const voices = synth.getVoices?.() || [];
    if (voices.length === 0) {
      return null;
    }
    if (lockedVoiceName) {
      const existing = voices.find((v) => v.name === lockedVoiceName && isFemaleVoiceCandidate(v));
      if (existing) {
        return existing;
      }
    }
    const chosen = findPreferredFemaleVoice(voices);
    if (chosen) {
      lockedVoiceName = chosen.name;
    }
    return chosen;
  } catch {
    return null;
  }
}

function waitForVoices(synth, timeoutMs = 400) {
  return new Promise((resolve) => {
    const current = synth.getVoices?.() || [];
    if (current.length > 0) {
      resolve(current);
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      synth.removeEventListener?.('voiceschanged', onVoicesChanged);
      resolve(synth.getVoices?.() || []);
    };
    const onVoicesChanged = () => finish();
    const timer = setTimeout(finish, timeoutMs);
    synth.addEventListener?.('voiceschanged', onVoicesChanged);
  });
}

/**
 * Announces cloud recording state transitions aloud like the Zoom automated female voice prompt
 * ("Recording in progress", "Recording stopped").
 */
export function announceRecordingVoice(stage, options = {}) {
  if (typeof window === 'undefined') {
    return;
  }

  const text = STAGE_MESSAGES[stage];
  if (!text) {
    return;
  }

  const now = Date.now();
  if (
    !options.force &&
    lastAnnouncement.stage === stage &&
    now - lastAnnouncement.ts < 2500
  ) {
    return;
  }
  lastAnnouncement = { stage, ts: now };

  if (!Array.isArray(window.__zoomVoiceAnnouncements)) {
    window.__zoomVoiceAnnouncements = [];
  }
  window.__zoomVoiceAnnouncements.push({ stage, text, ts: now });

  playRecordingChime(stage);

  const synth = window.speechSynthesis;
  if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') {
    return;
  }

  speechSeq += 1;
  const seq = speechSeq;
  if (pendingSpeakTimer) {
    clearTimeout(pendingSpeakTimer);
    pendingSpeakTimer = null;
  }

  try {
    synth.cancel();
  } catch {
    // Ignore cancel errors.
  }

  pendingSpeakTimer = setTimeout(async () => {
    pendingSpeakTimer = null;
    if (seq !== speechSeq) {
      return;
    }
    try {
      await waitForVoices(synth, 400);
      if (seq !== speechSeq) {
        return;
      }

      const chosenVoice = selectFemaleZoomVoice(synth);
      // Never fall back to a male or unknown default OS voice.
      if (!chosenVoice) {
        return;
      }

      const utterance = new window.SpeechSynthesisUtterance(`${text}.`);
      utterance.voice = chosenVoice;
      utterance.lang = chosenVoice.lang || 'en-US';
      utterance.rate = 0.96;
      utterance.pitch = 1.0;
      utterance.volume = 1;

      activeUtterance = utterance;
      const clearRef = () => {
        if (activeUtterance === utterance) {
          activeUtterance = null;
        }
      };
      utterance.onend = clearRef;
      utterance.onerror = clearRef;

      synth.speak(utterance);
    } catch {
      // Ignore browser speech synthesis failures safely.
    }
  }, 220);
}

export function stopVoiceAnnouncements() {
  speechSeq += 1;
  if (pendingSpeakTimer) {
    clearTimeout(pendingSpeakTimer);
    pendingSpeakTimer = null;
  }
  activeUtterance = null;
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore cleanup errors.
    }
  }
}
