export const DEFAULT_USER_PREFERENCES = {
  general: {
    theme: 'light', // 'light' | 'dark' | 'system'
    avatarTheme: 'blue', // 'blue' | 'teal' | 'violet' | 'emerald' | 'coral'
    showAvatars: true,
    confirmLeave: true,
    googleCalendarConnected: false,
    googleCalendarEmail: '',
    autoAddGoogleEvents: false,
    googleLastSyncedAt: '',
  },
  video: {
    mirrorVideo: true,
    hdVideo: true,
    originalRatio: false,
    fontSize: 'medium', // 'small' | 'medium' | 'large'
    subtitleSize: 'small', // 'small' | 'medium' | 'large'
    liveCaptionsEnabled: true,
    touchUpAppearance: false,
    touchUpLevel: 35,
    lowLightAdjust: false,
    virtualBackground: 'none',
    customBackgroundUrl: '',
    virtualAvatar: 'none', // 'none' | 'classic' | 'minimal-bot' | 'studio' | 'focus'
    videoFilter: 'natural', // 'natural' | 'warm' | 'cool' | 'vivid' | 'noir'
    videoEffect: 'none', // 'none' | 'studio-light' | 'vignette' | 'frame-glow'
  },
  audio: {
    autoJoinAudio: true,
    muteMicOnJoin: false,
    noiseSuppression: true,
    echoCancellation: true,
    inputVolume: 85,
    outputVolume: 85,
    playJoinLeaveChime: false,
  },
  chat: {
    fontSize: 'medium', // 'small' | 'medium' | 'large'
    chatSound: true,
    showPreviewInAlert: true,
  },
  notifications: {
    // In meeting
    inMeetingParticipantJoinLeave: true,
    inMeetingWaitingRoomJoinLeave: true,
    inMeetingHandRaiseLower: true,
    inMeetingAudioMutedByHost: true,
    inMeetingVideoStoppedByHost: true,
    inMeetingScreenSharing: true,
    inMeetingFileUpload: true,
    inMeetingClosedCaptioning: true,
    inMeetingLivestream: true,
    inMeetingQaQuestion: true,
    inMeetingQaAnswer: true,
    // Chat received
    chatImReceived: true,
    chatPublicMeetingReceived: true,
    chatPrivateMeetingReceived: true,
    // Meeting permissions (without role/webinar phrasing)
    permissionRecording: true,
    permissionMeetingSecurity: true,
    permissionModeration: true,
    permissionRemoteControl: true,
    permissionClosedCaptioning: true,
  },
};

export const AVATAR_THEMES = {
  blue: { id: 'blue', label: 'Sabha Blue', bg: '#0B5CFF', ring: 'rgba(11, 92, 255, 0.35)' },
  teal: { id: 'teal', label: 'Ocean Teal', bg: '#0D9488', ring: 'rgba(13, 148, 136, 0.35)' },
  violet: { id: 'violet', label: 'Studio Violet', bg: '#7C3AED', ring: 'rgba(124, 58, 237, 0.35)' },
  emerald: { id: 'emerald', label: 'Emerald', bg: '#059669', ring: 'rgba(5, 150, 105, 0.35)' },
  coral: { id: 'coral', label: 'Warm Coral', bg: '#F26D21', ring: 'rgba(242, 109, 33, 0.35)' },
};

export const VIRTUAL_BACKGROUNDS = [
  { id: 'none', label: 'None', kind: 'none', previewStyle: { background: '#1F232C' } },
  {
    id: 'blur',
    label: 'Soft Blur',
    kind: 'blur',
    previewStyle: {
      background: 'radial-gradient(circle at 35% 30%, #475569, #1E293B 65%, #0F172A)',
    },
  },
  {
    id: 'off-grid',
    label: 'Off Grid',
    kind: 'image',
    imageUrl: '/images/backgrounds/off-grid.jpg',
    previewStyle: {
      backgroundImage: 'url(/images/backgrounds/off-grid.jpg)',
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    },
  },
  {
    id: 'spiral-loft',
    label: 'Spiral Loft',
    kind: 'image',
    imageUrl: '/images/backgrounds/spiral-loft.jpg',
    previewStyle: {
      backgroundImage: 'url(/images/backgrounds/spiral-loft.jpg)',
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    },
  },
  {
    id: 'modern-lobby',
    label: 'Modern Lobby',
    kind: 'image',
    imageUrl: '/images/backgrounds/modern-lobby.jpg',
    previewStyle: {
      backgroundImage: 'url(/images/backgrounds/modern-lobby.jpg)',
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    },
  },
  {
    id: 'art-studio',
    label: 'Art Studio',
    kind: 'image',
    imageUrl: '/images/backgrounds/art-studio.jpg',
    previewStyle: {
      backgroundImage: 'url(/images/backgrounds/art-studio.jpg)',
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    },
  },
  {
    id: 'seaside-studio',
    label: 'Seaside Studio',
    kind: 'image',
    imageUrl: '/images/backgrounds/seaside-studio.jpg',
    previewStyle: {
      backgroundImage: 'url(/images/backgrounds/seaside-studio.jpg)',
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    },
  },
  {
    id: 'creative-office',
    label: 'Creative Office',
    kind: 'image',
    imageUrl: '/images/backgrounds/creative-office.jpg',
    previewStyle: {
      backgroundImage: 'url(/images/backgrounds/creative-office.jpg)',
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    },
  },
  {
    id: 'bright-atrium',
    label: 'Bright Atrium',
    kind: 'image',
    imageUrl: '/images/backgrounds/bright-atrium.jpg',
    previewStyle: {
      backgroundImage: 'url(/images/backgrounds/bright-atrium.jpg)',
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    },
  },
  {
    id: 'boardroom',
    label: 'Boardroom',
    kind: 'image',
    imageUrl: '/images/backgrounds/boardroom.jpg',
    previewStyle: {
      backgroundImage: 'url(/images/backgrounds/boardroom.jpg)',
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    },
  },
  {
    id: 'studio-dark',
    label: 'Dark Studio',
    kind: 'image',
    imageUrl: '/images/backgrounds/dark-studio.jpg',
    previewStyle: {
      backgroundImage: 'url(/images/backgrounds/dark-studio.jpg)',
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    },
  },
  {
    id: 'golden-gate',
    label: 'Golden Gate',
    kind: 'image',
    imageUrl: '/images/backgrounds/golden-gate.jpg',
    previewStyle: {
      backgroundImage: 'url(/images/backgrounds/golden-gate.jpg)',
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    },
  },
  {
    id: 'mountain-view',
    label: 'Mountain View',
    kind: 'image',
    imageUrl: '/images/backgrounds/mountain-view.jpg',
    previewStyle: {
      backgroundImage: 'url(/images/backgrounds/mountain-view.jpg)',
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    },
  },
  {
    id: 'minimal-light',
    label: 'Bright Loft',
    kind: 'gradient',
    gradientColors: ['#F1F5F9', '#CBD5E1'],
    previewStyle: { background: 'linear-gradient(135deg, #E2E8F0, #CBD5E1)' },
  },
  {
    id: 'ocean',
    label: 'Ocean Depth',
    kind: 'gradient',
    gradientColors: ['#0F4C81', '#0A2540'],
    previewStyle: { background: 'linear-gradient(135deg, #0F4C81, #0A2540)' },
  },
];

export function resolveVirtualBackgroundDef(videoPrefs = {}) {
  if (videoPrefs.virtualBackground === 'custom' && videoPrefs.customBackgroundUrl) {
    return {
      id: 'custom',
      label: 'Custom Photo',
      kind: 'image',
      imageUrl: videoPrefs.customBackgroundUrl,
      previewStyle: {
        backgroundImage: `url(${videoPrefs.customBackgroundUrl})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      },
    };
  }
  return (
    VIRTUAL_BACKGROUNDS.find((b) => b.id === videoPrefs.virtualBackground) || VIRTUAL_BACKGROUNDS[0]
  );
}

export const VIRTUAL_AVATARS = [
  { id: 'none', label: 'Off', badge: 'Video' },
  { id: 'classic', label: 'Classic', badge: 'C' },
  { id: 'minimal-bot', label: 'Companion', badge: 'AI' },
  { id: 'studio', label: 'Creator', badge: 'ST' },
  { id: 'focus', label: 'Minimalist', badge: 'FX' },
];

export const VIDEO_FILTERS = [
  { id: 'natural', label: 'Natural', css: '' },
  { id: 'warm', label: 'Warm', css: 'sepia(0.18) saturate(1.16) brightness(1.03)' },
  { id: 'cool', label: 'Cool Crisp', css: 'hue-rotate(-8deg) contrast(1.06) saturate(1.05)' },
  { id: 'vivid', label: 'Vivid', css: 'saturate(1.32) contrast(1.08)' },
  { id: 'noir', label: 'Monochrome', css: 'grayscale(1) contrast(1.12)' },
];

export const VIDEO_EFFECTS = [
  { id: 'none', label: 'None' },
  { id: 'studio-light', label: 'Studio Light' },
  { id: 'vignette', label: 'Vignette' },
  { id: 'frame-glow', label: 'Frame Glow' },
];

export const CHAT_FONT_PX = {
  small: '12px',
  medium: '14px',
  large: '16px',
};

export const VIDEO_FONT_PX = {
  small: '12px',
  medium: '13.5px',
  large: '16px',
};

export const SUBTITLE_FONT_PX = {
  small: '11.5px',
  medium: '13.5px',
  large: '16px',
};

export function normalizeUserPreferences(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  return {
    general: { ...DEFAULT_USER_PREFERENCES.general, ...(input.general || {}) },
    video: { ...DEFAULT_USER_PREFERENCES.video, ...(input.video || {}) },
    audio: { ...DEFAULT_USER_PREFERENCES.audio, ...(input.audio || {}) },
    chat: { ...DEFAULT_USER_PREFERENCES.chat, ...(input.chat || {}) },
    notifications: { ...DEFAULT_USER_PREFERENCES.notifications, ...(input.notifications || {}) },
  };
}

export function buildVideoCssFilter(videoPrefs = {}) {
  const parts = [];
  const filterDef = VIDEO_FILTERS.find((f) => f.id === videoPrefs.videoFilter);
  if (filterDef?.css) {
    parts.push(filterDef.css);
  }
  if (videoPrefs.touchUpAppearance) {
    const level = Math.min(100, Math.max(0, Number(videoPrefs.touchUpLevel ?? 35)));
    const bright = (1 + (level / 100) * 0.12).toFixed(2);
    const sat = (1 + (level / 100) * 0.08).toFixed(2);
    const blur = ((level / 100) * 0.75).toFixed(2);
    parts.push(`brightness(${bright}) saturate(${sat}) blur(${blur}px)`);
  }
  if (videoPrefs.lowLightAdjust) {
    parts.push('brightness(1.22) contrast(1.06)');
  }
  if (videoPrefs.videoEffect === 'studio-light') {
    parts.push('brightness(1.08) contrast(1.03)');
  }
  return parts.length > 0 ? parts.join(' ') : 'none';
}

export function getVideoEffectOverlayStyle(videoPrefs = {}) {
  switch (videoPrefs.videoEffect) {
    case 'studio-light':
      return {
        background:
          'radial-gradient(circle at 50% 38%, rgba(255, 248, 232, 0.24) 0%, rgba(255, 255, 255, 0.08) 46%, transparent 76%)',
        boxShadow: 'inset 0 0 80px rgba(255, 250, 240, 0.22)',
      };
    case 'vignette':
      return {
        background: 'radial-gradient(ellipse at center, transparent 40%, rgba(0, 0, 0, 0.72) 100%)',
        boxShadow: 'inset 0 0 90px rgba(0, 0, 0, 0.65)',
      };
    case 'frame-glow':
      return {
        boxShadow: 'inset 0 0 0 4px rgba(59, 130, 246, 0.85), inset 0 0 48px rgba(11, 92, 255, 0.45)',
      };
    default:
      return null;
  }
}

export function applyGlobalPreferences(rawPrefs) {
  if (typeof document === 'undefined') {
    return;
  }
  const prefs = normalizeUserPreferences(rawPrefs);
  const root = document.documentElement;
  const avatarPalette = AVATAR_THEMES[prefs.general.avatarTheme] || AVATAR_THEMES.blue;

  root.style.setProperty('--zm-chat-font-size', CHAT_FONT_PX[prefs.chat.fontSize] || CHAT_FONT_PX.medium);
  root.style.setProperty('--zm-video-font-size', VIDEO_FONT_PX[prefs.video.fontSize] || VIDEO_FONT_PX.medium);
  root.style.setProperty('--zm-subtitle-font-size', SUBTITLE_FONT_PX[prefs.video.subtitleSize] || SUBTITLE_FONT_PX.small);
  root.style.setProperty('--zm-avatar-bg', avatarPalette.bg);
  root.style.setProperty('--zm-avatar-ring', avatarPalette.ring);

  const prefTheme = prefs.general.theme || 'light';
  const systemDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const isDarkWorkplace = prefTheme === 'dark' || (prefTheme === 'system' && systemDark);
  root.setAttribute('data-workplace-theme', isDarkWorkplace ? 'dark' : 'light');
}

export function resizeBackgroundFileToDataUrl(file, maxWidth = 1280, maxHeight = 720) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type?.startsWith('image/')) {
      reject(new Error('Please choose a valid image file.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = maxWidth;
          canvas.height = maxHeight;
          const ctx = canvas.getContext('2d');
          const scale = Math.max(maxWidth / img.width, maxHeight / img.height);
          const drawW = img.width * scale;
          const drawH = img.height * scale;
          const dx = (maxWidth - drawW) / 2;
          const dy = (maxHeight - drawH) / 2;
          ctx.drawImage(img, dx, dy, drawW, drawH);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error('Unable to read image file.'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Failed to load selected file.'));
    reader.readAsDataURL(file);
  });
}

export function resizeImageFileToDataUrl(file, targetSize = 256) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type?.startsWith('image/')) {
      reject(new Error('Please choose a valid image file.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = targetSize;
          canvas.height = targetSize;
          const ctx = canvas.getContext('2d');
          const minDim = Math.min(img.width, img.height);
          const sx = (img.width - minDim) / 2;
          const sy = (img.height - minDim) / 2;
          ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, targetSize, targetSize);
          resolve(canvas.toDataURL('image/jpeg', 0.84));
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error('Unable to read image file.'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Failed to load selected file.'));
    reader.readAsDataURL(file);
  });
}
