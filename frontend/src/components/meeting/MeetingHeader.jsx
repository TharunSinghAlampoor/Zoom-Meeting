import { useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, Cloud, Copy, Info, Lock, Share2, ShieldCheck } from 'lucide-react';
import { buildMeetingInviteLink } from '../../api/meetings';
import {
  buildMeetingInvitationText,
  copyTextSafely,
  shareMeetingWithFallback,
} from '../../utils/meetingShare';
import { ZoomLogo } from '../common/ZoomLogo';
import {
  FullscreenIcon,
  GridIcon,
  PauseIcon,
  ReturnMainRoomIcon,
  ShieldIcon,
  SpeakerLayoutIcon,
} from './CallIcons';

function formatRecordingTimer(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mmss = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return hrs > 0 ? `${String(hrs).padStart(2, '0')}:${mmss}` : mmss;
}

/**
 * Pitch-black (#000000) Zoom Meeting Top Bar (Prompt 16C / 6.png):
 * - Far-Left: (i) Info button opening Meeting Details popover + Meeting Topic/Title.
 * - Far-Right: Green Shield Checkmark, Cloud Recording badge (Cloud + red dot + REC), Fullscreen toggle.
 */
export function MeetingHeader({
  visible = true,
  meetingCode,
  meetingTitle,
  hostName,
  passcodeRequired,
  providedPasscode,
  hostPasscode,
  onOpenPasscodeSettings,
  connectionStatus,
  mediaMode,
  viewMode = 'gallery',
  onToggleViewMode,
  isFullscreen,
  onToggleFullscreen,
  activeRecording,
  recordingElapsedSeconds,
  recordingPaused = false,
  recordingBusy,
  recordingSaving = false,
  breakoutRoomName,
  breakoutClosesAt,
  isHost,
  onReturnToMainSession,
  meetingLocked,
  waitingRoomEnabled,
  participantCount = 1,
  e2eeSecurityCode = '',
  e2eeVerifiedPeersCount = 0,
  onToggleLock,
  onToggleRecording,
  onTogglePauseRecording,
  onRecordingNotice,
  onCopyMeetingId,
  onUserActivity,
}) {
  const [infoOpen, setInfoOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedDetails, setCopiedDetails] = useState(false);
  const [copiedPasscode, setCopiedPasscode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [breakoutRemainingSec, setBreakoutRemainingSec] = useState(null);
  const infoRef = useRef(null);
  const securityRef = useRef(null);

  useEffect(() => {
    if (!breakoutRoomName) {
      setBreakoutRemainingSec(null);
      return undefined;
    }
    const targetMs = breakoutClosesAt
      ? new Date(breakoutClosesAt).getTime()
      : Date.now() + 10 * 60 * 1000;
    const computeRemaining = () =>
      Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
    setBreakoutRemainingSec(computeRemaining());
    const id = setInterval(() => setBreakoutRemainingSec(computeRemaining()), 1000);
    return () => clearInterval(id);
  }, [breakoutRoomName, breakoutClosesAt]);

  useEffect(() => {
    const onOutside = (e) => {
      if (infoOpen && infoRef.current && !infoRef.current.contains(e.target)) {
        setInfoOpen(false);
      }
      if (securityOpen && securityRef.current && !securityRef.current.contains(e.target)) {
        setSecurityOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setInfoOpen(false);
        setSecurityOpen(false);
      }
    };
    window.addEventListener('pointerdown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [infoOpen, securityOpen]);

  const handleCopy = async () => {
    await onCopyMeetingId?.();
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const resolvedTitle = meetingTitle || `Meeting ${meetingCode}`;
  const inviteLink = buildMeetingInviteLink(meetingCode);

  const resolvedPasscode = hostPasscode || providedPasscode || '';

  const handleCopyPasscode = async () => {
    if (!resolvedPasscode) return;
    try {
      await navigator.clipboard?.writeText(resolvedPasscode);
      setCopiedPasscode(true);
      setTimeout(() => setCopiedPasscode(false), 1800);
    } catch {
      // Clipboard may be unavailable.
    }
  };

  return (
    <header
      aria-label="Meeting header"
      onMouseEnter={onUserActivity}
      className={`relative z-30 flex h-[54px] w-full shrink-0 items-center justify-between gap-1.5 border-b border-white/10 bg-[#16181D] px-2.5 text-white transition-opacity sm:h-[62px] sm:gap-3 sm:px-5 ${
        visible || infoOpen || securityOpen ? 'opacity-100' : 'opacity-100'
      }`}
    >
      <h1 className="sr-only">{resolvedTitle}</h1>

      {/* Far-Left: Logo + (i) Info button + Topic Title (+ optional Breakout indicator) */}
      <div className="relative flex min-w-0 items-center gap-1.5 sm:gap-3" ref={infoRef}>
        <ZoomLogo variant="emblem-tight" size={44} decorative className="h-8 w-auto shrink-0 sm:h-11" />
        <button
          type="button"
          onClick={() => setInfoOpen((o) => !o)}
          aria-label="Meeting information"
          aria-expanded={infoOpen}
          title="Meeting information"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/80 transition hover:bg-white/10 hover:text-white"
        >
          <Info className="h-4 w-4" />
        </button>

        <span
          className="max-w-[92px] truncate text-xs font-semibold text-white min-[390px]:max-w-[140px] sm:max-w-[320px] sm:text-base md:max-w-[400px]"
          title={resolvedTitle}
        >
          {resolvedTitle}
        </span>

        {breakoutRoomName && (
          <div className="hidden items-center gap-1.5 sm:inline-flex">
            <span
              role="status"
              className="rounded-md bg-[#1A73E8] px-2 py-0.5 text-xs font-semibold text-white"
            >
              {breakoutRoomName} — {formatRecordingTimer(breakoutRemainingSec ?? 600)}
            </span>
            {isHost && (
              <button
                type="button"
                onClick={onReturnToMainSession}
                aria-label="Return to main session"
                className="inline-flex items-center gap-1 rounded-md border border-white/20 bg-[#1F1F1F] px-2 py-0.5 text-xs text-white hover:bg-[#2E2E2E]"
              >
                <ReturnMainRoomIcon className="h-3.5 w-3.5" />
                <span>Return to Main</span>
              </button>
            )}
          </div>
        )}

        {/* Info Popover Card */}
        {infoOpen && (
          <div
            role="dialog"
            aria-label="Meeting information details"
            className="absolute left-0 top-10 z-50 w-80 max-w-[calc(100vw-24px)] rounded-xl border border-white/15 bg-[#1C1C1E] p-4 text-xs text-white shadow-2xl"
          >
            <div className="mb-3 flex items-start justify-between gap-2 border-b border-white/10 pb-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">{resolvedTitle}</p>
                <p className="mt-0.5 text-[11px] text-[#9CA3AF]">
                  {connectionStatus} &middot; End-to-End Encrypted
                </p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#22C55E]/15 px-2 py-0.5 text-[10px] font-semibold text-[#22C55E]">
                <Lock className="h-3 w-3" /> Encrypted
              </span>
            </div>

            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-[#9CA3AF]">Meeting ID</dt>
                <dd className="font-semibold tabular-nums tracking-wide text-white">{meetingCode}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#9CA3AF]">Host</dt>
                <dd className="truncate font-medium text-white">{hostName || 'Meeting Host'}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-[#9CA3AF]">Passcode</dt>
                <dd className="flex items-center gap-1.5 font-semibold tabular-nums tracking-wide text-white">
                  <span>
                    {resolvedPasscode
                      ? resolvedPasscode
                      : passcodeRequired
                        ? 'Required'
                        : 'None'}
                  </span>
                  {resolvedPasscode && (
                    <button
                      type="button"
                      onClick={handleCopyPasscode}
                      aria-label="Copy passcode"
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-white/15 bg-white/5 text-white/80 hover:bg-white/15 hover:text-white"
                    >
                      {copiedPasscode ? <Check className="h-3 w-3 text-[#22C55E]" /> : <Copy className="h-3 w-3" />}
                    </button>
                  )}
                  {isHost && onOpenPasscodeSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        setInfoOpen(false);
                        onOpenPasscodeSettings();
                      }}
                      className="rounded border border-white/15 bg-white/5 px-2 py-0.5 font-sans text-[11px] font-semibold text-[#60A5FA] hover:bg-white/15"
                    >
                      Change
                    </button>
                  )}
                </dd>
              </div>
              {meetingLocked && (
                <div className="flex justify-between gap-3">
                  <dt className="text-[#9CA3AF]">Room Lock</dt>
                  <dd className="font-medium text-[#EB3941]">Locked</dd>
                </div>
              )}
            </dl>

            <div className="mt-3 border-t border-white/10 pt-3">
              <p className="text-[11px] text-[#9CA3AF]">Invite Link</p>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={inviteLink}
                  aria-label="Invite link"
                  className="min-w-0 flex-1 rounded-md border border-white/15 bg-[#0F0F10] px-2.5 py-1.5 text-xs tabular-nums text-white/90 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#0B5CFF] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1A73E8]"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" /> Copy
                    </>
                  )}
                </button>
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const details = buildMeetingInvitationText({
                      title: resolvedTitle,
                      meetingCode,
                      hostName,
                      passcode: resolvedPasscode,
                    });
                    const ok = await copyTextSafely(details);
                    if (ok) {
                      setCopiedDetails(true);
                      setTimeout(() => setCopiedDetails(false), 1800);
                    }
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/15"
                >
                  {copiedDetails ? (
                    <>
                      <Check className="h-3 w-3 text-[#22C55E]" /> Copied Details
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" /> Copy Details
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    shareMeetingWithFallback({
                      title: resolvedTitle,
                      meetingCode,
                      hostName,
                      passcode: resolvedPasscode,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-[#0B5CFF]/40 bg-[#0B5CFF]/20 px-2.5 py-1.5 text-[11px] font-semibold text-[#60A5FA] hover:bg-[#0B5CFF]/30"
                >
                  <Share2 className="h-3 w-3" /> Share
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Far-Right: Green E2EE Shield + View Switcher + Cloud REC Badge + Fullscreen Toggle */}
      <div className="relative flex shrink-0 items-center gap-1 sm:gap-2.5">
        <div ref={securityRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setInfoOpen(false);
              setSecurityOpen((prev) => !prev);
            }}
            aria-label="Meeting security verified and encrypted"
            aria-expanded={securityOpen}
            title={
              meetingLocked
                ? 'Meeting locked & End-to-End Encrypted'
                : 'End-to-End Encryption & Security'
            }
            className="zm-icon-trigger flex h-8 w-8 items-center justify-center rounded-lg text-[#22C55E] hover:bg-white/[0.08]"
          >
            <ShieldIcon className="h-4 w-4" />
          </button>

          {securityOpen && (
            <div
              role="dialog"
              aria-label="End-to-End Encryption Verification"
              className="absolute right-0 top-10 z-50 w-80 max-w-[calc(100vw-24px)] rounded-xl border border-white/15 bg-[#1C1C1E] p-4 text-xs text-white shadow-2xl"
            >
              <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-2.5">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#22C55E]" />
                  <div>
                    <p className="text-sm font-semibold text-white">End-to-End Encrypted</p>
                    <p className="text-[11px] text-[#9CA3AF]">ECDH P-256 &middot; AES-256-GCM</p>
                  </div>
                </div>
                <span className="rounded-full bg-[#22C55E]/15 px-2 py-0.5 text-[10px] font-semibold text-[#22C55E]">
                  Active
                </span>
              </div>

              <div className="mt-3 rounded-lg border border-white/10 bg-[#121316] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                    Security Verification Code
                  </span>
                  {e2eeSecurityCode && (
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard?.writeText(e2eeSecurityCode).catch(() => {});
                        setCopiedCode(true);
                        setTimeout(() => setCopiedCode(false), 1800);
                      }}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-[#60A5FA] hover:bg-white/10"
                    >
                      {copiedCode ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {copiedCode ? 'Copied' : 'Copy'}
                    </button>
                  )}
                </div>
                <p className="mt-1.5 font-mono text-xs font-semibold leading-relaxed tracking-wider text-white">
                  {e2eeSecurityCode || 'Establishing session keys...'}
                </p>
                <p className="mt-1 text-[10px] text-[#9CA3AF]">
                  Compare this code with participants to verify keys across all {participantCount}{' '}
                  {participantCount === 1 ? 'member' : 'members'} ({e2eeVerifiedPeersCount} remote key
                  {e2eeVerifiedPeersCount === 1 ? '' : 's'} verified).
                </p>
              </div>

              <ul className="mt-3 space-y-1.5 border-t border-white/10 pt-3 text-[11px] text-[#E5E7EB]">
                <li className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#22C55E]" /> Encrypted Media &amp; Chat
                  </span>
                  <span className="text-[#22C55E]">Protected</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Passcode Entry</span>
                  <span className={passcodeRequired ? 'text-[#22C55E]' : 'text-[#9CA3AF]'}>
                    {passcodeRequired ? 'Enabled' : 'Off'}
                  </span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Waiting Room</span>
                  <span className={waitingRoomEnabled ? 'text-[#22C55E]' : 'text-[#9CA3AF]'}>
                    {waitingRoomEnabled ? 'Enabled' : 'Off'}
                  </span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Meeting Lock</span>
                  {isHost && onToggleLock ? (
                    <button
                      type="button"
                      onClick={onToggleLock}
                      className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                        meetingLocked
                          ? 'bg-[#EB3941]/20 text-[#FF6B6B]'
                          : 'bg-white/10 text-white hover:bg-white/15'
                      }`}
                    >
                      {meetingLocked ? 'Locked (Unlock)' : 'Unlocked (Lock)'}
                    </button>
                  ) : (
                    <span className={meetingLocked ? 'text-[#EB3941]' : 'text-[#9CA3AF]'}>
                      {meetingLocked ? 'Locked' : 'Unlocked'}
                    </span>
                  )}
                </li>
              </ul>
            </div>
          )}
        </div>

        {onToggleViewMode && (
          <button
            type="button"
            onClick={onToggleViewMode}
            aria-label={`Switch to ${viewMode === 'gallery' ? 'Speaker' : 'Gallery'} view`}
            title={`View: ${viewMode === 'gallery' ? 'Gallery' : 'Speaker'}`}
            className="zm-icon-trigger inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-[#1F232C] px-2.5 text-xs font-medium text-white/90 transition hover:bg-[#2A2F3B] hover:text-white"
          >
            {viewMode === 'gallery' ? (
              <SpeakerLayoutIcon className="h-3.5 w-3.5 text-[#60A5FA]" />
            ) : (
              <GridIcon className="h-3.5 w-3.5 text-[#60A5FA]" />
            )}
            <span className="hidden sm:inline">
              {viewMode === 'gallery' ? 'Speaker' : 'Gallery'}
            </span>
          </button>
        )}

        {isHost && activeRecording && onTogglePauseRecording && (
          <button
            type="button"
            disabled={recordingBusy}
            onClick={onTogglePauseRecording}
            aria-label={recordingPaused ? 'Resume Cloud Recording' : 'Pause Cloud Recording'}
            title={recordingPaused ? 'Resume recording' : 'Pause recording'}
            className={`zm-icon-trigger inline-flex h-7 w-7 items-center justify-center rounded-full border transition sm:h-8 sm:w-8 ${
              recordingPaused
                ? 'border-[#F59E0B]/60 bg-[#F59E0B]/20 text-[#FBBF24] hover:bg-[#F59E0B]/30'
                : 'border-white/15 bg-[#1F232C] text-white/90 hover:bg-[#2A2F3B] hover:text-white'
            } disabled:opacity-65`}
          >
            <PauseIcon paused={recordingPaused} className="h-3.5 w-3.5" />
          </button>
        )}

        {isHost && onToggleRecording ? (
          <button
            type="button"
            disabled={recordingBusy}
            onClick={onToggleRecording}
            aria-label={
              activeRecording
                ? `Cloud Recording ${recordingPaused ? 'paused' : 'active'} ${formatRecordingTimer(recordingElapsedSeconds)} — click to stop`
                : recordingSaving
                  ? 'Saving stopped recording'
                  : 'Click to start Cloud Recording'
            }
            title={
              activeRecording
                ? 'Click to stop Cloud Recording'
                : recordingSaving
                  ? 'Finalizing previous recording in background...'
                  : 'Click to start Cloud Recording'
            }
            className={`zm-icon-trigger inline-flex h-7 items-center gap-1.5 rounded-full border px-2 text-[11px] font-semibold text-white transition sm:h-8 sm:px-2.5 sm:text-xs ${
              activeRecording
                ? recordingPaused
                  ? 'border-[#F59E0B]/55 bg-[#F59E0B]/20 hover:bg-[#F59E0B]/30'
                  : 'border-[#EB3941]/55 bg-[#EB3941]/20 hover:bg-[#EB3941]/30'
                : 'border-white/15 bg-[#1F232C] hover:bg-[#2A2F3B]'
            } disabled:opacity-65`}
          >
            <Cloud className="h-3.5 w-3.5 shrink-0 text-white/90" />
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                activeRecording
                  ? recordingPaused
                    ? 'bg-[#F59E0B]'
                    : 'bg-[#EB3941] animate-pulse'
                  : recordingSaving
                    ? 'bg-[#60A5FA] animate-pulse'
                    : 'bg-[#EB3941]'
              }`}
              aria-hidden="true"
            />
            <span className="whitespace-nowrap tracking-wide">
              {activeRecording
                ? `${recordingPaused ? 'PAUSED' : 'REC'} ${formatRecordingTimer(recordingElapsedSeconds)}`
                : recordingSaving
                  ? 'Saving...'
                  : recordingBusy
                    ? 'Starting...'
                    : 'REC'}
            </span>
          </button>
        ) : (
          activeRecording && (
            <button
              type="button"
              onClick={onRecordingNotice}
              aria-label={`Cloud Recording ${recordingPaused ? 'paused' : 'active'} ${formatRecordingTimer(recordingElapsedSeconds)}`}
              title={recordingPaused ? 'Recording paused' : 'Recording in progress'}
              className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2 text-[11px] font-semibold text-white transition sm:h-8 sm:px-2.5 sm:text-xs ${
                recordingPaused
                  ? 'border-[#F59E0B]/45 bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25'
                  : 'border-[#EB3941]/45 bg-[#EB3941]/15 hover:bg-[#EB3941]/25'
              }`}
            >
              <Cloud className="h-3.5 w-3.5 shrink-0 text-white/90" />
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  recordingPaused ? 'bg-[#F59E0B]' : 'bg-[#EB3941] animate-pulse'
                }`}
                aria-hidden="true"
              />
              <span className="whitespace-nowrap tracking-wide">
                {`${recordingPaused ? 'PAUSED' : 'REC'} ${formatRecordingTimer(recordingElapsedSeconds)}`}
              </span>
            </button>
          )
        )}

        <button
          type="button"
          onClick={onToggleFullscreen}
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          aria-pressed={isFullscreen}
          title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          className="zm-icon-trigger hidden h-8 w-8 items-center justify-center rounded-lg text-white/85 transition hover:bg-white/[0.08] hover:text-white min-[360px]:flex"
        >
          <FullscreenIcon exit={isFullscreen} className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
