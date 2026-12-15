import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Grid,
  KeyRound,
  LayoutGrid,
  Mail,
  Mic,
  MicOff,
  MonitorUp,
  Pause,
  Play,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';

const REACTION_EMOJIS = ['👍', '👏', '😂', '🎉', '😮', '❤️', '🤔'];

export function MeetingSettingsModal({
  open,
  onClose,
  micEnabled,
  cameraEnabled,
  isCameraForceDisabled,
  isScreenSharing,
  viewMode,
  isHost,
  isModerator,
  hostPasscode,
  passcodeRequired,
  passcodeBusy,
  onUpdatePasscode,
  isRecording,
  isRecordingPaused = false,
  recordingBusy,
  participantCount,
  livePollsCount,
  canOpenBreakout,
  hasBreakoutFeature,
  devices,
  selectedMicId,
  selectedCameraId,
  selectedSpeakerId,
  onSelectMic,
  onSelectCamera,
  onSelectSpeaker,
  onToggleMic,
  onToggleCamera,
  onToggleScreenShare,
  onToggleViewMode,
  onCopyInvite,
  onToggleParticipants,
  onTogglePolls,
  onToggleBreakout,
  onToggleRecording,
  onTogglePauseRecording,
  onOpenHostControls,
  onOpenInvite,
  onSendReaction,
  onOpenFullPreferences,
  captionsEnabled = false,
  onToggleCaptions,
  subtitleSize = 'small',
  onChangeSubtitleSize,
}) {
  const modalRef = useRef(null);
  const [passcodeDraft, setPasscodeDraft] = useState(hostPasscode || '');
  const [copiedPasscode, setCopiedPasscode] = useState(false);

  useEffect(() => {
    setPasscodeDraft(hostPasscode || '');
  }, [hostPasscode, open]);

  useFocusTrap(open, modalRef, onClose);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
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
        aria-label="Meeting settings"
        tabIndex={-1}
        className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#1C1C1E] text-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <h2 className="text-base font-semibold text-white">Meeting Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-white/70 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-[13px]">
          {/* Host Meeting Passcode Section */}
          {isHost && onUpdatePasscode && (
            <div className="space-y-2.5 rounded-xl border border-white/15 bg-[#232329] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#9CA3AF]">
                  <KeyRound className="h-3.5 w-3.5 text-[#60A5FA]" />
                  Meeting Passcode
                </span>
                <span className="rounded-full bg-[#121216] px-2.5 py-0.5 text-xs font-semibold tracking-wider tabular-nums text-white">
                  {hostPasscode || (passcodeRequired ? 'Protected' : 'None')}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  maxLength={64}
                  value={passcodeDraft}
                  onChange={(e) => setPasscodeDraft(e.target.value)}
                  placeholder="Enter new passcode"
                  aria-label="Meeting passcode"
                  className="h-9 min-w-[140px] flex-1 rounded-lg border border-white/15 bg-[#121214] px-3 text-sm font-medium tracking-wider tabular-nums text-white placeholder:tracking-normal placeholder:text-xs placeholder:text-[#71717A] focus:border-[#0B5CFF] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={passcodeBusy || !passcodeDraft.trim()}
                  onClick={() => onUpdatePasscode({ passcode: passcodeDraft.trim() })}
                  className="h-9 rounded-lg bg-[#0B5CFF] px-3.5 text-xs font-semibold text-white transition hover:bg-[#1A73E8] disabled:opacity-50"
                >
                  Save
                </button>
                <button
                  type="button"
                  disabled={passcodeBusy}
                  onClick={() => onUpdatePasscode({ regeneratePasscode: true })}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-white/15 bg-[#2B2B33] px-3 text-xs font-medium text-white hover:bg-[#363640] disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> New
                </button>
                {hostPasscode && (
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(hostPasscode);
                      setCopiedPasscode(true);
                      setTimeout(() => setCopiedPasscode(false), 1800);
                    }}
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-white/15 bg-[#2B2B33] px-3 text-xs font-medium text-white hover:bg-[#363640]"
                  >
                    {copiedPasscode ? <Check className="h-3.5 w-3.5 text-[#22C55E]" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedPasscode ? 'Copied' : 'Copy'}
                  </button>
                )}
                {(passcodeRequired || hostPasscode) && (
                  <button
                    type="button"
                    disabled={passcodeBusy}
                    onClick={() => onUpdatePasscode({ clearPasscode: true })}
                    className="h-9 rounded-lg border border-[#EB3941]/40 bg-[#EB3941]/15 px-3 text-xs font-medium text-[#FCA5A5] hover:bg-[#EB3941]/25 disabled:opacity-50"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Quick Audio/Video/Share Controls */}
          <div className="space-y-2">
            <p className="font-semibold uppercase tracking-wide text-[#9CA3AF]">
              Media Controls
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={onToggleMic}
                className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 font-medium transition ${
                  micEnabled
                    ? 'border-white/15 bg-[#262629] text-white hover:bg-[#323236]'
                    : 'border-[#EB3941]/50 bg-[#EB3941]/20 text-[#EB3941]'
                }`}
              >
                {micEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                <span>{micEnabled ? 'Mute Mic' : 'Unmute Mic'}</span>
              </button>

              <button
                type="button"
                disabled={isCameraForceDisabled}
                onClick={onToggleCamera}
                className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 font-medium transition disabled:opacity-50 ${
                  cameraEnabled && !isCameraForceDisabled
                    ? 'border-white/15 bg-[#262629] text-white hover:bg-[#323236]'
                    : 'border-[#EB3941]/50 bg-[#EB3941]/20 text-[#EB3941]'
                }`}
              >
                {cameraEnabled && !isCameraForceDisabled ? (
                  <Video className="h-4 w-4" />
                ) : (
                  <VideoOff className="h-4 w-4" />
                )}
                <span>{cameraEnabled ? 'Stop Video' : 'Start Video'}</span>
              </button>

              <button
                type="button"
                disabled={isCameraForceDisabled}
                onClick={() => {
                  onToggleScreenShare?.();
                  onClose?.();
                }}
                className={`col-span-2 flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 font-medium transition sm:col-span-1 ${
                  isScreenSharing
                    ? 'border-[#2D8CFF] bg-[#2D8CFF]/20 text-[#2D8CFF]'
                    : 'border-white/15 bg-[#262629] text-white hover:bg-[#323236]'
                }`}
              >
                <MonitorUp className="h-4 w-4" />
                <span>{isScreenSharing ? 'Stop Share' : 'Share Screen'}</span>
              </button>
            </div>
          </div>

          {/* Devices */}
          <div className="space-y-2.5">
            <p className="font-semibold uppercase tracking-wide text-[#9CA3AF]">
              Audio &amp; Video Devices
            </p>
            <div className="space-y-2">
              <label className="block">
                <span className="text-[11px] text-[#9CA3AF]">Microphone</span>
                <select
                  value={selectedMicId || ''}
                  onChange={(e) => onSelectMic?.(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-white/15 bg-[#121214] px-2.5 text-xs text-white focus:border-[#2D8CFF] focus:outline-none"
                >
                  {(devices?.mics || []).length === 0 ? (
                    <option value="">Default Microphone</option>
                  ) : (
                    devices.mics.map((d, idx) => (
                      <option key={d.deviceId || idx} value={d.deviceId}>
                        {d.label || `Microphone ${idx + 1}`}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] text-[#9CA3AF]">Speaker</span>
                <select
                  value={selectedSpeakerId || ''}
                  onChange={(e) => onSelectSpeaker?.(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-white/15 bg-[#121214] px-2.5 text-xs text-white focus:border-[#2D8CFF] focus:outline-none"
                >
                  {(devices?.speakers || []).length === 0 ? (
                    <option value="">Default Speaker</option>
                  ) : (
                    devices.speakers.map((d, idx) => (
                      <option key={d.deviceId || idx} value={d.deviceId}>
                        {d.label || `Speaker ${idx + 1}`}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] text-[#9CA3AF]">Camera</span>
                <select
                  value={selectedCameraId || ''}
                  onChange={(e) => onSelectCamera?.(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-white/15 bg-[#121214] px-2.5 text-xs text-white focus:border-[#2D8CFF] focus:outline-none"
                >
                  {(devices?.cameras || []).length === 0 ? (
                    <option value="">Default Camera</option>
                  ) : (
                    devices.cameras.map((d, idx) => (
                      <option key={d.deviceId || idx} value={d.deviceId}>
                        {d.label || `Camera ${idx + 1}`}
                      </option>
                    ))
                  )}
                </select>
              </label>
            </div>
          </div>

          {/* Layout & Tools */}
          <div className="space-y-2">
            <p className="font-semibold uppercase tracking-wide text-[#9CA3AF]">
              Layout &amp; Collaboration
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onToggleViewMode}
                className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#262629] px-3 py-2 text-left hover:bg-[#323236]"
              >
                <LayoutGrid className="h-4 w-4 text-[#2D8CFF]" />
                <span>{viewMode === 'gallery' ? 'Switch to Speaker View' : 'Switch to Gallery View'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleParticipants?.();
                  onClose?.();
                }}
                className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#262629] px-3 py-2 text-left hover:bg-[#323236]"
              >
                <Users className="h-4 w-4 text-white/80" />
                <span>Participants ({participantCount})</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onCopyInvite?.();
                  onClose?.();
                }}
                className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#262629] px-3 py-2 text-left hover:bg-[#323236]"
              >
                <Copy className="h-4 w-4 text-white/80" />
                <span>Copy Invite Link</span>
              </button>

              {isHost && onTogglePolls && (
                <button
                  type="button"
                  onClick={() => {
                    onTogglePolls();
                    onClose?.();
                  }}
                  className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#262629] px-3 py-2 text-left hover:bg-[#323236]"
                >
                  <Grid className="h-4 w-4 text-[#22C55E]" />
                  <span>Polls{livePollsCount > 0 ? ` (${livePollsCount} live)` : ''}</span>
                </button>
              )}

              {(canOpenBreakout || hasBreakoutFeature) && onToggleBreakout && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleBreakout();
                    onClose?.();
                  }}
                  className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#262629] px-3 py-2 text-left hover:bg-[#323236]"
                >
                  <LayoutGrid className="h-4 w-4 text-[#2D8CFF]" />
                  <span>Breakout Rooms</span>
                </button>
              )}

              {isHost && onToggleRecording && (
                <button
                  type="button"
                  disabled={recordingBusy}
                  onClick={() => {
                    onToggleRecording();
                    onClose?.();
                  }}
                  className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#262629] px-3 py-2 text-left hover:bg-[#323236] disabled:opacity-50"
                >
                  <span className="h-2.5 w-2.5 rounded-full bg-[#EB3941]" />
                  <span>{isRecording ? 'Stop Cloud Recording' : 'Start Cloud Recording'}</span>
                </button>
              )}

              {isHost && isRecording && onTogglePauseRecording && (
                <button
                  type="button"
                  disabled={recordingBusy}
                  onClick={() => {
                    onTogglePauseRecording();
                    onClose?.();
                  }}
                  className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#262629] px-3 py-2 text-left hover:bg-[#323236] disabled:opacity-50"
                >
                  {isRecordingPaused ? (
                    <Play className="h-4 w-4 text-[#FBBF24]" />
                  ) : (
                    <Pause className="h-4 w-4 text-[#FBBF24]" />
                  )}
                  <span>{isRecordingPaused ? 'Resume Recording' : 'Pause Recording'}</span>
                </button>
              )}

              {isModerator && onOpenHostControls && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenHostControls();
                    onClose?.();
                  }}
                  className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#262629] px-3 py-2 text-left hover:bg-[#323236]"
                >
                  <Shield className="h-4 w-4 text-[#2D8CFF]" />
                  <span>Host Security Controls</span>
                </button>
              )}

              {isHost && onOpenInvite && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenInvite();
                    onClose?.();
                  }}
                  className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#262629] px-3 py-2 text-left hover:bg-[#323236]"
                >
                  <Mail className="h-4 w-4 text-white/80" />
                  <span>Invite by Email</span>
                </button>
              )}

              {onToggleCaptions && (
                <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/15 bg-[#262629] px-3 py-2">
                  <button
                    type="button"
                    onClick={() => onToggleCaptions()}
                    className="inline-flex items-center gap-2 text-left font-medium text-white hover:text-[#60A5FA]"
                  >
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${captionsEnabled ? 'border-[#0B5CFF] bg-[#0B5CFF] text-white' : 'border-white/30 text-white/70'}`}>
                      CC
                    </span>
                    <span>{captionsEnabled ? 'Live Subtitles On' : 'Live Subtitles Off'}</span>
                  </button>
                  {onChangeSubtitleSize && (
                    <div className="flex items-center gap-1 rounded bg-black/30 p-0.5">
                      {['small', 'medium', 'large'].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => onChangeSubtitleSize(sz)}
                          aria-pressed={subtitleSize === sz}
                          className={`rounded px-2 py-0.5 text-[11px] font-semibold capitalize transition ${
                            subtitleSize === sz
                              ? 'bg-[#0B5CFF] text-white'
                              : 'text-white/75 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {onOpenFullPreferences && (
                <button
                  type="button"
                  onClick={() => {
                    onClose?.();
                    onOpenFullPreferences();
                  }}
                  className="col-span-2 flex items-center gap-2 rounded-lg border border-[#0B5CFF]/40 bg-[#0B5CFF]/15 px-3 py-2 text-left font-medium text-[#60A5FA] hover:bg-[#0B5CFF]/25"
                >
                  <SlidersHorizontal className="h-4 w-4 shrink-0" />
                  <span>Video & Effects, Audio, Fonts & Notification Settings</span>
                </button>
              )}
            </div>
          </div>

          {/* Quick Reactions */}
          {onSendReaction && (
            <div className="space-y-2">
              <p className="font-semibold uppercase tracking-wide text-[#9CA3AF]">
                Reactions
              </p>
              <div className="flex flex-wrap gap-2">
                {REACTION_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    aria-label={`React with ${emoji}`}
                    onClick={() => {
                      onSendReaction(emoji);
                      onClose?.();
                    }}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-[#262629] text-lg transition hover:bg-[#323236] active:scale-90"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
