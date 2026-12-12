import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  Check,
  Image as ImageIcon,
  MessageSquare,
  Plus,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  User as UserIcon,
  Video as VideoIcon,
  Volume2,
  X,
} from 'lucide-react';
import { extractApiError } from '../../api/errors';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../hooks/useAuth';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import {
  AVATAR_THEMES,
  CHAT_FONT_PX,
  resizeBackgroundFileToDataUrl,
  resizeImageFileToDataUrl,
  resolveVirtualBackgroundDef,
  VIDEO_EFFECTS,
  VIDEO_FILTERS,
  VIDEO_FONT_PX,
  VIRTUAL_AVATARS,
  VIRTUAL_BACKGROUNDS,
} from '../../utils/userPreferences';
import { createVideoProcessor, needsVideoPipeline } from '../../utils/videoEffectsPipeline';

const TABS = [
  { id: 'profile', label: 'Profile', Icon: UserIcon },
  { id: 'general', label: 'General', Icon: Sliders },
  { id: 'video', label: 'Video & Effects', Icon: VideoIcon },
  { id: 'audio', label: 'Audio', Icon: Volume2 },
  { id: 'notifications', label: 'Notifications', Icon: Bell },
  { id: 'chat', label: 'Chat & Fonts', Icon: MessageSquare },
];

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function ToggleRow({ label, checked, disabled, onChange }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-2.5 text-sm text-[#111827]">
      <span className="leading-snug">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={Boolean(checked)}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none disabled:opacity-50 ${
          checked ? 'bg-[#0B5CFF]' : 'bg-[#CBD5E1]'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full shadow transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0.5'
          }`}
          style={{ backgroundColor: '#FFFFFF' }}
        />
      </button>
    </label>
  );
}

export function WorkplaceSettingsModal({ open, initialTab = 'profile', onClose }) {
  const { user, preferences, updateProfile, updatePreferences, logout } = useAuth();
  const toast = useToast();
  const modalRef = useRef(null);
  const fileInputRef = useRef(null);
  const bgFileInputRef = useRef(null);
  const previewVideoRef = useRef(null);
  const previewCanvasRef = useRef(null);
  const previewStreamRef = useRef(null);
  const processorRef = useRef(null);

  const [activeTab, setActiveTab] = useState(initialTab || 'profile');
  const [nameInput, setNameInput] = useState('');
  const [avatarDraft, setAvatarDraft] = useState('');
  const [removeAvatarFlag, setRemoveAvatarFlag] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [cameraPreviewReady, setCameraPreviewReady] = useState(false);
  const [cameras, setCameras] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState(() => {
    try {
      return localStorage.getItem('zoom_pref_camera_id') || '';
    } catch {
      return '';
    }
  });
  const [sliderDrafts, setSliderDrafts] = useState({});
  const wasOpenRef = useRef(false);
  const sliderTimersRef = useRef({});
  const latestPrefsRef = useRef(preferences);
  latestPrefsRef.current = preferences;
  const cameraReadyRef = useRef(cameraPreviewReady);
  cameraReadyRef.current = cameraPreviewReady;

  useFocusTrap(open, modalRef, onClose);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (justOpened) {
      setActiveTab(initialTab || 'profile');
      setSliderDrafts({});
    }
    if (open) {
      setNameInput(user?.fullName || user?.name || '');
      setAvatarDraft(user?.avatarUrl || '');
      setRemoveAvatarFlag(false);
    }
  }, [open, initialTab, user?.avatarUrl, user?.fullName, user?.name]);

  useEffect(() => {
    const timers = sliderTimersRef.current;
    return () => {
      Object.values(timers).forEach((t) => clearTimeout(t));
    };
  }, []);

  // Live camera preview inside the Video & Effects tab
  const hdVideoEnabled = preferences.video.hdVideo !== false;
  useEffect(() => {
    if (!open || activeTab !== 'video' || !navigator.mediaDevices?.getUserMedia) {
      if (previewStreamRef.current) {
        previewStreamRef.current.getTracks().forEach((t) => t.stop());
        previewStreamRef.current = null;
      }
      setCameraPreviewReady(false);
      return undefined;
    }

    let cancelled = false;
    const baseDims = hdVideoEnabled
      ? { width: { ideal: 1280 }, height: { ideal: 720 } }
      : { width: { ideal: 640 }, height: { ideal: 360 } };
    const videoConstraint = selectedCameraId
      ? { deviceId: { exact: selectedCameraId }, ...baseDims }
      : baseDims;

    navigator.mediaDevices
      .getUserMedia({ video: videoConstraint, audio: false })
      .catch(() => navigator.mediaDevices.getUserMedia({ video: true, audio: false }))
      .then(async (stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        previewStreamRef.current = stream;
        if (previewVideoRef.current) {
          previewVideoRef.current.srcObject = stream;
          previewVideoRef.current.play?.().catch(() => {});
        }
        setCameraPreviewReady(true);

        try {
          const all = await navigator.mediaDevices.enumerateDevices?.();
          if (!cancelled && Array.isArray(all)) {
            const videoDevices = all.filter((d) => d.kind === 'videoinput');
            setCameras(videoDevices);
            if (!selectedCameraId && videoDevices[0]?.deviceId) {
              setSelectedCameraId(videoDevices[0].deviceId);
            }
          }
        } catch {
          // Ignore enumerate errors.
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCameraPreviewReady(false);
        }
      });

    return () => {
      cancelled = true;
      if (previewStreamRef.current) {
        previewStreamRef.current.getTracks().forEach((t) => t.stop());
        previewStreamRef.current = null;
      }
      setCameraPreviewReady(false);
    };
  }, [open, activeTab, selectedCameraId, hdVideoEnabled]);

  // Continuous real-time canvas compositing for Virtual Backgrounds, Avatars, Filters & Effects
  const showVideoCanvasPreview =
    cameraPreviewReady || needsVideoPipeline(preferences.video);

  useEffect(() => {
    if (!open || activeTab !== 'video' || !showVideoCanvasPreview) {
      return undefined;
    }

    if (!processorRef.current) {
      processorRef.current = createVideoProcessor();
    }

    const renderTick = () => {
      const canvas = previewCanvasRef.current;
      if (!canvas || !processorRef.current) {
        return;
      }
      const vp = latestPrefsRef.current.video;
      const gp = latestPrefsRef.current.general;
      processorRef.current.renderFrame({
        videoEl: previewVideoRef.current,
        outCanvas: canvas,
        width: vp.hdVideo !== false ? 960 : 640,
        height: vp.hdVideo !== false ? 540 : 360,
        videoPrefs: vp,
        generalPrefs: gp,
        mirror: vp.mirrorVideo !== false,
        hasLiveVideo: cameraReadyRef.current,
      });
    };

    renderTick();
    const intervalId = setInterval(renderTick, 40);
    return () => clearInterval(intervalId);
  }, [open, activeTab, showVideoCanvasPreview, cameraPreviewReady]);

  if (!open) {
    return null;
  }

  const displayName = user?.fullName || user?.name || 'User';
  const avatarPalette = AVATAR_THEMES[preferences.general.avatarTheme] || AVATAR_THEMES.blue;

  const patchPreferenceSection = async (section, patch, label) => {
    try {
      await updatePreferences({ [section]: patch });
      if (label) {
        toast.success(label);
      }
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to save preference.'));
    }
  };

  const handleDebouncedSlider = (section, field, rawVal) => {
    const numVal = Number(rawVal);
    const cacheKey = `${section}.${field}`;
    setSliderDrafts((prev) => ({ ...prev, [cacheKey]: numVal }));
    if (sliderTimersRef.current[cacheKey]) {
      clearTimeout(sliderTimersRef.current[cacheKey]);
    }
    sliderTimersRef.current[cacheKey] = setTimeout(() => {
      patchPreferenceSection(section, { [field]: numVal });
    }, 220);
  };

  const handlePhotoFileChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, 256);
      setAvatarDraft(dataUrl);
      setRemoveAvatarFlag(false);
      setSavingProfile(true);
      await updateProfile({ avatarUrl: dataUrl, removeAvatar: false });
      toast.success('Profile photo updated');
    } catch (err) {
      toast.error(extractApiError(err, err?.message || 'Unable to upload photo.'));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (trimmed.length < 2) {
      toast.error('Display name must be at least 2 characters.');
      return;
    }
    setSavingProfile(true);
    try {
      await updateProfile({
        name: trimmed,
        ...(removeAvatarFlag
          ? { removeAvatar: true }
          : avatarDraft
            ? { avatarUrl: avatarDraft }
            : {}),
      });
      toast.success('Profile saved');
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to update profile.'));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleTestSpeaker = () => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const vol = Math.max(0.02, (preferences.audio.outputVolume / 100) * 0.14);
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      gain.gain.setValueAtTime(vol, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.46);
      setTimeout(() => ctx.close?.().catch(() => {}), 600);
      toast.info('Playing test speaker tone');
    } catch {
      toast.error('Unable to access audio playback');
    }
  };

  const handleBackgroundPhotoChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await resizeBackgroundFileToDataUrl(file, 1280, 720);
      await patchPreferenceSection(
        'video',
        { virtualBackground: 'custom', customBackgroundUrl: dataUrl },
        'Custom background added'
      );
    } catch (err) {
      toast.error(extractApiError(err, err?.message || 'Unable to load background photo.'));
    }
  };

  const activeBgDef = resolveVirtualBackgroundDef(preferences.video);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-3 backdrop-blur-sm sm:p-5"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose?.();
        }
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        tabIndex={-1}
        className="flex h-[min(88dvh,740px)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white text-[#111827] shadow-2xl"
      >
        {/* Top Modal Bar */}
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-3.5">
          <div>
            <h2 className="text-lg font-semibold text-[#111827]">Settings</h2>
            <p className="text-xs text-[#6B7280]">
              Profile, video appearance, audio, notifications, and font preferences synced to your account
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[#6B7280] transition hover:bg-[#F2F3F5] hover:text-[#111827]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body: Left Navigation + Right Content */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav
            aria-label="Settings sections"
            className="flex shrink-0 gap-1 overflow-x-auto border-b border-[#E5E7EB] bg-[#F7F8FA] p-2.5 md:w-52 md:flex-col md:border-b-0 md:border-r md:p-3"
          >
            {TABS.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition ${
                    active
                      ? 'bg-[#E6F0FF] text-[#0B5CFF]'
                      : 'text-[#374151] hover:bg-[#ECEEF1] hover:text-[#111827]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="whitespace-nowrap">{label}</span>
                </button>
              );
            })}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
            {/* PROFILE TAB */}
            {activeTab === 'profile' && (
              <form onSubmit={handleSaveProfile} className="space-y-6">
                <div>
                  <h3 className="text-base font-semibold text-[#111827]">Profile &amp; Photo</h3>
                  <p className="mt-0.5 text-xs text-[#6B7280]">
                    Your profile photo and display name appear across Workplace, Team Chat, and live calls.
                  </p>
                </div>

                <div className="flex flex-col items-start gap-5 rounded-2xl border border-[#E5E7EB] bg-[#F7F8FA] p-5 sm:flex-row sm:items-center">
                  <div className="relative shrink-0">
                    {avatarDraft && !removeAvatarFlag ? (
                      <img
                        src={avatarDraft}
                        alt={nameInput || displayName}
                        className="h-20 w-20 rounded-full object-cover shadow-sm"
                        style={{ boxShadow: `0 0 0 3px ${avatarPalette.ring}` }}
                      />
                    ) : (
                      <div
                        className="flex h-20 w-20 items-center justify-center rounded-full text-2xl font-bold text-white shadow-sm"
                        style={{
                          backgroundColor: avatarPalette.bg,
                          boxShadow: `0 0 0 3px ${avatarPalette.ring}`,
                        }}
                      >
                        {getInitials(nameInput || displayName)}
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        onChange={handlePhotoFileChange}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={savingProfile}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0B5CFF] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#094ED4] disabled:opacity-50"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Upload Photo
                      </button>
                      {(avatarDraft || user?.avatarUrl) && !removeAvatarFlag && (
                        <button
                          type="button"
                          disabled={savingProfile}
                          onClick={async () => {
                            setRemoveAvatarFlag(true);
                            setAvatarDraft('');
                            setSavingProfile(true);
                            try {
                              await updateProfile({ removeAvatar: true });
                              toast.info('Profile photo removed');
                            } catch (err) {
                              toast.error(extractApiError(err, 'Unable to remove photo.'));
                            } finally {
                              setSavingProfile(false);
                            }
                          }}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#DC2626] hover:bg-red-50 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-[#6B7280]">
                      Supports JPG, PNG, or WebP. Photos are automatically cropped square for crisp display.
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="profile-name" className="block text-sm font-medium text-[#111827]">
                      Display Name
                    </label>
                    <input
                      id="profile-name"
                      type="text"
                      maxLength={100}
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      className="mt-1.5 h-11 w-full rounded-lg border border-[#E5E7EB] px-3.5 text-sm text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="profile-email" className="block text-sm font-medium text-[#111827]">
                      Account Email
                    </label>
                    <input
                      id="profile-email"
                      type="email"
                      readOnly
                      value={user?.email || ''}
                      className="mt-1.5 h-11 w-full rounded-lg border border-[#E5E7EB] bg-[#F7F8FA] px-3.5 text-sm text-[#6B7280] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] pt-4">
                  <button
                    type="button"
                    onClick={() => {
                      onClose?.();
                      logout();
                    }}
                    className="min-h-[42px] rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-sm font-medium text-[#DC2626] hover:bg-red-50"
                  >
                    Sign out
                  </button>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="min-h-[42px] rounded-lg bg-[#0B5CFF] px-5 py-2 text-sm font-semibold text-white hover:bg-[#094ED4] disabled:opacity-50"
                  >
                    {savingProfile ? 'Saving...' : 'Save Profile'}
                  </button>
                </div>
              </form>
            )}

            {/* GENERAL TAB */}
            {activeTab === 'general' && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-base font-semibold text-[#111827]">General &amp; Appearance</h3>
                  <p className="mt-0.5 text-xs text-[#6B7280]">
                    Customize Workplace theme, avatar color accents, and general meeting behavior.
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E7EB] p-4 space-y-3">
                  <p className="text-sm font-semibold text-[#111827]">Workspace Theme</p>
                  <div className="grid grid-cols-3 gap-2.5">
                    {[
                      { id: 'light', label: 'Light' },
                      { id: 'dark', label: 'Dark' },
                      { id: 'system', label: 'System' },
                    ].map((opt) => {
                      const selected = preferences.general.theme === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => patchPreferenceSection('general', { theme: opt.id }, `Theme set to ${opt.label}`)}
                          className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-medium transition ${
                            selected
                              ? 'border-[#0B5CFF] bg-[#E6F0FF] text-[#0B5CFF]'
                              : 'border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F7F8FA]'
                          }`}
                        >
                          {selected && <Check className="h-4 w-4" />}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-xl border border-[#E5E7EB] p-4 space-y-3">
                  <p className="text-sm font-semibold text-[#111827]">Avatar Theme &amp; Accent</p>
                  <div className="flex flex-wrap gap-2.5">
                    {Object.values(AVATAR_THEMES).map((themeOpt) => {
                      const selected = preferences.general.avatarTheme === themeOpt.id;
                      return (
                        <button
                          key={themeOpt.id}
                          type="button"
                          onClick={() =>
                            patchPreferenceSection(
                              'general',
                              { avatarTheme: themeOpt.id },
                              `Avatar theme: ${themeOpt.label}`
                            )
                          }
                          className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                            selected
                              ? 'border-[#0B5CFF] bg-[#E6F0FF] text-[#0B5CFF]'
                              : 'border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F7F8FA]'
                          }`}
                        >
                          <span
                            className="h-4 w-4 rounded-full"
                            style={{ backgroundColor: themeOpt.bg }}
                            aria-hidden="true"
                          />
                          <span>{themeOpt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB] px-4">
                  <ToggleRow
                    label="Show profile photos and avatars on participant tiles"
                    checked={preferences.general.showAvatars}
                    onChange={(val) => patchPreferenceSection('general', { showAvatars: val })}
                  />
                  <ToggleRow
                    label="Ask me to confirm when I leave a meeting"
                    checked={preferences.general.confirmLeave}
                    onChange={(val) => patchPreferenceSection('general', { confirmLeave: val })}
                  />
                </div>
              </div>
            )}

            {/* VIDEO & EFFECTS TAB */}
            {activeTab === 'video' && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-base font-semibold text-[#111827]">Video, Backgrounds, Avatars &amp; Effects</h3>
                  <p className="mt-0.5 text-xs text-[#6B7280]">
                    Preview camera appearance, virtual backgrounds, avatars, filters, effects, and video nameplate font size.
                  </p>
                </div>

                {/* Live Video Stage Preview (hidden video stays mounted so switching Avatars never breaks camera) */}
                <div
                  className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-2xl border border-[#E5E7EB] bg-[#111317] shadow-inner"
                  style={activeBgDef.previewStyle}
                >
                  <video
                    ref={previewVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className="pointer-events-none absolute h-px w-px opacity-0"
                  />

                  {showVideoCanvasPreview ? (
                    <canvas
                      ref={previewCanvasRef}
                      aria-label="Live video effects preview"
                      className={`h-full w-full ${
                        preferences.video.originalRatio ? 'bg-[#0F1117] object-contain' : 'object-cover'
                      }`}
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center text-white">
                      {avatarDraft ? (
                        <img
                          src={avatarDraft}
                          alt={displayName}
                          className="h-20 w-20 rounded-full object-cover ring-4 ring-white/25"
                        />
                      ) : (
                        <div
                          className="flex h-20 w-20 items-center justify-center rounded-full text-xl font-bold text-white ring-4 ring-white/25"
                          style={{ backgroundColor: avatarPalette.bg }}
                        >
                          {getInitials(displayName)}
                        </div>
                      )}
                      <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-black/50 px-3 py-1 text-xs font-medium">
                        <Camera className="h-3.5 w-3.5" />
                        Camera Preview
                      </span>
                    </div>
                  )}

                  {!cameraPreviewReady && preferences.video.virtualAvatar === 'none' && needsVideoPipeline(preferences.video) && (
                    <span className="absolute right-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
                      Background preview (no webcam signal)
                    </span>
                  )}

                  <span
                    className="absolute bottom-3 left-3 rounded-full bg-black/65 px-3 py-1 font-medium text-white backdrop-blur-sm"
                    style={{ fontSize: VIDEO_FONT_PX[preferences.video.fontSize] || VIDEO_FONT_PX.medium }}
                  >
                    {displayName}
                  </span>
                </div>

                {/* Camera Selection + HD / Original Ratio / Mirror */}
                <div className="space-y-4 rounded-xl border border-[#E5E7EB] p-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <label htmlFor="settings-camera-select" className="text-sm font-medium text-[#111827]">
                      Camera
                    </label>
                    <select
                      id="settings-camera-select"
                      value={selectedCameraId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setSelectedCameraId(nextId);
                        try {
                          if (nextId) {
                            localStorage.setItem('zoom_pref_camera_id', nextId);
                          } else {
                            localStorage.removeItem('zoom_pref_camera_id');
                          }
                        } catch {
                          // Ignore storage errors.
                        }
                      }}
                      className="h-10 min-w-[200px] flex-1 rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
                    >
                      {cameras.length === 0 ? (
                        <option value="">Default Webcam</option>
                      ) : (
                        cameras.map((cam, idx) => (
                          <option key={cam.deviceId || idx} value={cam.deviceId}>
                            {cam.label || `Camera ${idx + 1}`}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-5 border-t border-[#E5E7EB] pt-3">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[#111827]">
                      <input
                        type="checkbox"
                        checked={preferences.video.hdVideo !== false}
                        onChange={(e) => patchPreferenceSection('video', { hdVideo: e.target.checked })}
                        className="h-4 w-4 rounded accent-[#0B5CFF]"
                      />
                      <span>HD</span>
                    </label>

                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[#111827]">
                      <input
                        type="checkbox"
                        checked={Boolean(preferences.video.originalRatio)}
                        onChange={(e) => patchPreferenceSection('video', { originalRatio: e.target.checked })}
                        className="h-4 w-4 rounded accent-[#0B5CFF]"
                      />
                      <span>Original ratio</span>
                    </label>

                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[#111827]">
                      <input
                        type="checkbox"
                        checked={preferences.video.mirrorVideo !== false}
                        onChange={(e) => patchPreferenceSection('video', { mirrorVideo: e.target.checked })}
                        className="h-4 w-4 rounded accent-[#0B5CFF]"
                      />
                      <span>Mirror my video preview</span>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB] pt-3">
                    <span className="text-sm font-medium text-[#111827]">Video label &amp; overlay font size</span>
                    <div className="flex gap-1.5">
                      {['small', 'medium', 'large'].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => patchPreferenceSection('video', { fontSize: sz }, `Video font size: ${sz}`)}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-semibold capitalize ${
                            preferences.video.fontSize === sz
                              ? 'border-[#0B5CFF] bg-[#E6F0FF] text-[#0B5CFF]'
                              : 'border-[#E5E7EB] bg-white text-[#374151]'
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB] pt-3">
                    <div>
                      <span className="text-sm font-medium text-[#111827]">Subtitle &amp; Closed Caption (CC) size</span>
                      <p className="text-xs text-[#6B7280]">Applies to live captions on meeting start and video playback</p>
                    </div>
                    <div className="flex gap-1.5">
                      {['small', 'medium', 'large'].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => patchPreferenceSection('video', { subtitleSize: sz }, `Subtitle size: ${sz}`)}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-semibold capitalize ${
                            (preferences.video.subtitleSize || 'small') === sz
                              ? 'border-[#0B5CFF] bg-[#E6F0FF] text-[#0B5CFF]'
                              : 'border-[#E5E7EB] bg-white text-[#374151]'
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="divide-y divide-[#E5E7EB] border-t border-[#E5E7EB] pt-1">
                    <div className="py-2">
                      <ToggleRow
                        label="Show live subtitles (CC) while starting and inside meetings"
                        checked={preferences.video.liveCaptionsEnabled !== false}
                        onChange={(val) => patchPreferenceSection('video', { liveCaptionsEnabled: val })}
                      />
                    </div>
                    <div className="py-2">
                      <ToggleRow
                        label="Touch up my appearance"
                        checked={preferences.video.touchUpAppearance}
                        onChange={(val) => patchPreferenceSection('video', { touchUpAppearance: val })}
                      />
                      {preferences.video.touchUpAppearance && (
                        <input
                          type="range"
                          min={0}
                          max={100}
                          aria-label="Touch up intensity"
                          value={sliderDrafts['video.touchUpLevel'] ?? preferences.video.touchUpLevel}
                          onChange={(e) => handleDebouncedSlider('video', 'touchUpLevel', e.target.value)}
                          className="mt-1 w-full accent-[#0B5CFF]"
                        />
                      )}
                    </div>
                    <ToggleRow
                      label="Adjust for low light"
                      checked={preferences.video.lowLightAdjust}
                      onChange={(val) => patchPreferenceSection('video', { lowLightAdjust: val })}
                    />
                  </div>
                </div>

                {/* Backgrounds (Zoom-style photo gallery + Blur + Custom Upload) */}
                <div className="space-y-3 rounded-xl border border-[#E5E7EB] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-[#111827]">
                      <ImageIcon className="h-4 w-4 text-[#0B5CFF]" />
                      Virtual Backgrounds
                    </p>
                    <div>
                      <input
                        ref={bgFileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleBackgroundPhotoChange}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => bgFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-xs font-semibold text-[#0B5CFF] transition hover:bg-[#E6F0FF]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Image
                      </button>
                    </div>
                  </div>
                  <div className="grid max-h-72 grid-cols-2 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-4">
                    {VIRTUAL_BACKGROUNDS.map((bg) => {
                      const active = preferences.video.virtualBackground === bg.id;
                      return (
                        <button
                          key={bg.id}
                          type="button"
                          title={bg.label}
                          onClick={() =>
                            patchPreferenceSection('video', { virtualBackground: bg.id }, `Background: ${bg.label}`)
                          }
                          className={`group relative overflow-hidden rounded-xl border-2 p-0.5 text-left transition ${
                            active
                              ? 'border-[#0B5CFF] shadow-sm ring-2 ring-[#0B5CFF]/25'
                              : 'border-transparent hover:border-[#93C5FD]'
                          }`}
                        >
                          <div
                            className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-[10px] border border-black/10"
                            style={bg.previewStyle}
                          >
                            {bg.id === 'none' && (
                              <span className="text-[11px] font-semibold text-white/80">None</span>
                            )}
                            {bg.id === 'blur' && (
                              <span className="rounded-full bg-black/45 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
                                Blur
                              </span>
                            )}
                          </div>
                          <span
                            className={`mt-1 block truncate px-1 text-center text-[11px] font-medium ${
                              active ? 'font-semibold text-[#0B5CFF]' : 'text-[#374151]'
                            }`}
                          >
                            {bg.label}
                          </span>
                        </button>
                      );
                    })}

                    {preferences.video.customBackgroundUrl && (
                      <button
                        type="button"
                        title="Custom Photo"
                        onClick={() =>
                          patchPreferenceSection('video', { virtualBackground: 'custom' }, 'Background: Custom Photo')
                        }
                        className={`group relative overflow-hidden rounded-xl border-2 p-0.5 text-left transition ${
                          preferences.video.virtualBackground === 'custom'
                            ? 'border-[#0B5CFF] shadow-sm ring-2 ring-[#0B5CFF]/25'
                            : 'border-transparent hover:border-[#93C5FD]'
                        }`}
                      >
                        <div
                          className="aspect-video w-full overflow-hidden rounded-[10px] border border-black/10"
                          style={{
                            backgroundImage: `url(${preferences.video.customBackgroundUrl})`,
                            backgroundSize: 'cover',
                            backgroundPosition: 'center',
                          }}
                        />
                        <span
                          className={`mt-1 block truncate px-1 text-center text-[11px] font-medium ${
                            preferences.video.virtualBackground === 'custom'
                              ? 'font-semibold text-[#0B5CFF]'
                              : 'text-[#374151]'
                          }`}
                        >
                          Custom Photo
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Avatars & Filters & Effects */}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2 rounded-xl border border-[#E5E7EB] p-4">
                    <p className="text-sm font-semibold text-[#111827]">Avatars</p>
                    <div className="flex flex-wrap gap-1.5">
                      {VIRTUAL_AVATARS.map((av) => (
                        <button
                          key={av.id}
                          type="button"
                          onClick={() => patchPreferenceSection('video', { virtualAvatar: av.id })}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                            preferences.video.virtualAvatar === av.id
                              ? 'border-[#0B5CFF] bg-[#E6F0FF] text-[#0B5CFF]'
                              : 'border-[#E5E7EB] bg-white text-[#374151]'
                          }`}
                        >
                          {av.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2 rounded-xl border border-[#E5E7EB] p-4">
                    <p className="text-sm font-semibold text-[#111827]">Filters &amp; Effects</p>
                    <div className="flex flex-wrap gap-1.5">
                      {VIDEO_FILTERS.map((fl) => (
                        <button
                          key={fl.id}
                          type="button"
                          onClick={() => patchPreferenceSection('video', { videoFilter: fl.id })}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                            preferences.video.videoFilter === fl.id
                              ? 'border-[#0B5CFF] bg-[#E6F0FF] text-[#0B5CFF]'
                              : 'border-[#E5E7EB] bg-white text-[#374151]'
                          }`}
                        >
                          {fl.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-1.5 border-t border-[#E5E7EB] pt-2">
                      {VIDEO_EFFECTS.map((ef) => (
                        <button
                          key={ef.id}
                          type="button"
                          onClick={() => patchPreferenceSection('video', { videoEffect: ef.id })}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                            preferences.video.videoEffect === ef.id
                              ? 'border-[#0B5CFF] bg-[#E6F0FF] text-[#0B5CFF]'
                              : 'border-[#E5E7EB] bg-white text-[#374151]'
                          }`}
                        >
                          {ef.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* AUDIO TAB */}
            {activeTab === 'audio' && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-base font-semibold text-[#111827]">Audio</h3>
                  <p className="mt-0.5 text-xs text-[#6B7280]">
                    Configure microphone, speaker volume, noise suppression, and chime preferences.
                  </p>
                </div>

                <div className="space-y-4 rounded-xl border border-[#E5E7EB] p-4">
                  <div>
                    <div className="flex items-center justify-between text-sm font-medium text-[#111827]">
                      <span>Speaker Output Volume</span>
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-semibold tabular-nums text-[#6B7280]">
                          {sliderDrafts['audio.outputVolume'] ?? preferences.audio.outputVolume}%
                        </span>
                        <button
                          type="button"
                          onClick={handleTestSpeaker}
                          className="rounded-lg border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-1 text-xs font-semibold text-[#0B5CFF] hover:bg-[#E6F0FF]"
                        >
                          Test Speaker
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      aria-label="Speaker Output Volume"
                      value={sliderDrafts['audio.outputVolume'] ?? preferences.audio.outputVolume}
                      onChange={(e) => handleDebouncedSlider('audio', 'outputVolume', e.target.value)}
                      className="mt-2 w-full accent-[#0B5CFF]"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-sm font-medium text-[#111827]">
                      <span>Microphone Input Volume</span>
                      <span className="text-xs font-semibold tabular-nums text-[#6B7280]">
                        {sliderDrafts['audio.inputVolume'] ?? preferences.audio.inputVolume}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      aria-label="Microphone Input Volume"
                      value={sliderDrafts['audio.inputVolume'] ?? preferences.audio.inputVolume}
                      onChange={(e) => handleDebouncedSlider('audio', 'inputVolume', e.target.value)}
                      className="mt-2 w-full accent-[#0B5CFF]"
                    />
                  </div>
                </div>

                <div className="divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB] px-4">
                  <ToggleRow
                    label="Automatically join audio by computer when joining a meeting"
                    checked={preferences.audio.autoJoinAudio}
                    onChange={(val) => patchPreferenceSection('audio', { autoJoinAudio: val })}
                  />
                  <ToggleRow
                    label="Mute my microphone when joining a meeting"
                    checked={preferences.audio.muteMicOnJoin}
                    onChange={(val) => patchPreferenceSection('audio', { muteMicOnJoin: val })}
                  />
                  <ToggleRow
                    label="Suppress background noise"
                    checked={preferences.audio.noiseSuppression}
                    onChange={(val) => patchPreferenceSection('audio', { noiseSuppression: val })}
                  />
                  <ToggleRow
                    label="Enable echo cancellation"
                    checked={preferences.audio.echoCancellation}
                    onChange={(val) => patchPreferenceSection('audio', { echoCancellation: val })}
                  />
                  <ToggleRow
                    label="Play notification chime when participants join or leave"
                    checked={preferences.audio.playJoinLeaveChime}
                    onChange={(val) => patchPreferenceSection('audio', { playJoinLeaveChime: val })}
                  />
                </div>
              </div>
            )}

            {/* NOTIFICATIONS TAB (matches uploaded images without webinar roles) */}
            {activeTab === 'notifications' && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-base font-semibold text-[#111827]">Notifications &amp; Meeting Alerts</h3>
                  <p className="mt-0.5 text-xs text-[#6B7280]">
                    Alerts appear neatly at the top center of your screen according to your toggles below.
                  </p>
                </div>

                {/* Card 1: In meeting */}
                <div className="divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB] p-4">
                  <h4 className="pb-2 text-sm font-semibold text-[#111827]">In meeting</h4>
                  <div>
                    <ToggleRow
                      label="Participant has joined/left meeting"
                      checked={preferences.notifications.inMeetingParticipantJoinLeave}
                      onChange={(val) => patchPreferenceSection('notifications', { inMeetingParticipantJoinLeave: val })}
                    />
                    <ToggleRow
                      label="Participant has joined/left waiting room"
                      checked={preferences.notifications.inMeetingWaitingRoomJoinLeave}
                      onChange={(val) => patchPreferenceSection('notifications', { inMeetingWaitingRoomJoinLeave: val })}
                    />
                    <ToggleRow
                      label="Participant has raised/lowered hand"
                      checked={preferences.notifications.inMeetingHandRaiseLower}
                      onChange={(val) => patchPreferenceSection('notifications', { inMeetingHandRaiseLower: val })}
                    />
                  </div>
                  <div>
                    <ToggleRow
                      label="Audio muted by host"
                      checked={preferences.notifications.inMeetingAudioMutedByHost}
                      onChange={(val) => patchPreferenceSection('notifications', { inMeetingAudioMutedByHost: val })}
                    />
                    <ToggleRow
                      label="Video stopped by host"
                      checked={preferences.notifications.inMeetingVideoStoppedByHost}
                      onChange={(val) => patchPreferenceSection('notifications', { inMeetingVideoStoppedByHost: val })}
                    />
                    <ToggleRow
                      label="Screen sharing started/stopped by a participant"
                      checked={preferences.notifications.inMeetingScreenSharing}
                      onChange={(val) => patchPreferenceSection('notifications', { inMeetingScreenSharing: val })}
                    />
                    <ToggleRow
                      label="In-meeting file upload completed"
                      checked={preferences.notifications.inMeetingFileUpload}
                      onChange={(val) => patchPreferenceSection('notifications', { inMeetingFileUpload: val })}
                    />
                  </div>
                  <div>
                    <ToggleRow
                      label="Closed captioning is available"
                      checked={preferences.notifications.inMeetingClosedCaptioning}
                      onChange={(val) => patchPreferenceSection('notifications', { inMeetingClosedCaptioning: val })}
                    />
                    <ToggleRow
                      label="Livestream started/stopped"
                      checked={preferences.notifications.inMeetingLivestream}
                      onChange={(val) => patchPreferenceSection('notifications', { inMeetingLivestream: val })}
                    />
                    <ToggleRow
                      label="Q&A question received"
                      checked={preferences.notifications.inMeetingQaQuestion}
                      onChange={(val) => patchPreferenceSection('notifications', { inMeetingQaQuestion: val })}
                    />
                    <ToggleRow
                      label="Q&A answer received"
                      checked={preferences.notifications.inMeetingQaAnswer}
                      onChange={(val) => patchPreferenceSection('notifications', { inMeetingQaAnswer: val })}
                    />
                  </div>
                </div>

                {/* Card 2: Chat received */}
                <div className="divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB] p-4">
                  <h4 className="pb-2 text-sm font-semibold text-[#111827]">Chat received</h4>
                  <ToggleRow
                    label="IM chat received"
                    checked={preferences.notifications.chatImReceived}
                    onChange={(val) => patchPreferenceSection('notifications', { chatImReceived: val })}
                  />
                  <ToggleRow
                    label="Public in-meeting chat received"
                    checked={preferences.notifications.chatPublicMeetingReceived}
                    onChange={(val) => patchPreferenceSection('notifications', { chatPublicMeetingReceived: val })}
                  />
                  <ToggleRow
                    label="Private in-meeting chat received"
                    checked={preferences.notifications.chatPrivateMeetingReceived}
                    onChange={(val) => patchPreferenceSection('notifications', { chatPrivateMeetingReceived: val })}
                  />
                </div>

                {/* Card 3: Meeting permissions */}
                <div className="divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB] p-4">
                  <h4 className="pb-2 text-sm font-semibold text-[#111827]">Meeting permissions</h4>
                  <ToggleRow
                    label="Recording permission granted/revoked"
                    checked={preferences.notifications.permissionRecording}
                    onChange={(val) => patchPreferenceSection('notifications', { permissionRecording: val })}
                  />
                  <ToggleRow
                    label="Meeting security & lock changes"
                    checked={preferences.notifications.permissionMeetingSecurity}
                    onChange={(val) => patchPreferenceSection('notifications', { permissionMeetingSecurity: val })}
                  />
                  <ToggleRow
                    label="Moderation privilege granted/revoked"
                    checked={preferences.notifications.permissionModeration}
                    onChange={(val) => patchPreferenceSection('notifications', { permissionModeration: val })}
                  />
                  <ToggleRow
                    label="Remote control permission granted/revoked"
                    checked={preferences.notifications.permissionRemoteControl}
                    onChange={(val) => patchPreferenceSection('notifications', { permissionRemoteControl: val })}
                  />
                  <ToggleRow
                    label="Closed captioning typing permission granted/revoked"
                    checked={preferences.notifications.permissionClosedCaptioning}
                    onChange={(val) => patchPreferenceSection('notifications', { permissionClosedCaptioning: val })}
                  />
                </div>
              </div>
            )}

            {/* CHAT & FONT SIZE TAB */}
            {activeTab === 'chat' && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-base font-semibold text-[#111827]">Chat &amp; Font Size</h3>
                  <p className="mt-0.5 text-xs text-[#6B7280]">
                    Customize chat message font size, alert previews, and chat alerts.
                  </p>
                </div>

                <div className="space-y-3 rounded-xl border border-[#E5E7EB] p-4">
                  <p className="text-sm font-semibold text-[#111827]">Chat Font Size</p>
                  <div className="grid grid-cols-3 gap-2.5">
                    {[
                      { id: 'small', label: 'Small (12px)' },
                      { id: 'medium', label: 'Medium (14px)' },
                      { id: 'large', label: 'Large (16px)' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => patchPreferenceSection('chat', { fontSize: opt.id }, `Chat font size: ${opt.label}`)}
                        className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                          preferences.chat.fontSize === opt.id
                            ? 'border-[#0B5CFF] bg-[#E6F0FF] text-[#0B5CFF]'
                            : 'border-[#E5E7EB] bg-white text-[#374151]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="mt-2 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-3.5">
                    <p className="text-xs font-semibold text-[#6B7280]">Live Preview</p>
                    <p
                      className="mt-1 text-[#111827]"
                      style={{ fontSize: CHAT_FONT_PX[preferences.chat.fontSize] || CHAT_FONT_PX.medium }}
                    >
                      Hi team — let&apos;s kick off today&apos;s architecture walkthrough!
                    </p>
                  </div>
                </div>

                <div className="divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB] px-4">
                  <ToggleRow
                    label="Show chat message preview in top-center alert banners"
                    checked={preferences.chat.showPreviewInAlert}
                    onChange={(val) => patchPreferenceSection('chat', { showPreviewInAlert: val })}
                  />
                  <ToggleRow
                    label="Play gentle alert sound on incoming messages"
                    checked={preferences.chat.chatSound}
                    onChange={(val) => patchPreferenceSection('chat', { chatSound: val })}
                  />
                  <ToggleRow
                    label="Alert on public in-meeting chat messages"
                    checked={preferences.notifications.chatPublicMeetingReceived}
                    onChange={(val) => patchPreferenceSection('notifications', { chatPublicMeetingReceived: val })}
                  />
                  <ToggleRow
                    label="Alert on private in-meeting chat messages"
                    checked={preferences.notifications.chatPrivateMeetingReceived}
                    onChange={(val) => patchPreferenceSection('notifications', { chatPrivateMeetingReceived: val })}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
