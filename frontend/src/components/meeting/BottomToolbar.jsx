import { useEffect, useRef, useState } from 'react';
import { ChevronUp } from 'lucide-react';
import {
  CaptionsIcon,
  ChatBubbleIcon,
  GridIcon,
  HandRaisedIcon,
  LeaveRoomIcon,
  MicIcon,
  PauseIcon,
  PollBarsIcon,
  ReactionSmileIcon,
  RecordIcon,
  ScreenShareIcon,
  SettingsGearIcon,
  UsersGroupIcon,
  VideoCameraIcon,
} from './CallIcons';

const REACTION_EMOJIS = ['👍', '👏', '😂', '🎉', '😮', '❤️', '🤔'];

/**
 * Zoom Meetings-inspired 3-zone dark (#16181D) bottom control dock:
 * - Left: Audio (Mic + device menu ^) and Video toggles
 * - Center: Participants, Chat, Reactions, Share Screen, Raise Hand, Record, Polls, Breakout, Settings
 * - Right: Prominent End Meeting / Leave pill
 */
export function BottomToolbar({
  micEnabled,
  cameraEnabled,
  isCameraForceDisabled,
  isScreenSharing,
  handRaised,
  captionsEnabled = false,
  participantCount = 0,
  waitingCount = 0,
  unreadChatCount = 0,
  livePollsCount = 0,
  pollsCount = 0,
  isHost = false,
  isRecording = false,
  isRecordingPaused = false,
  recordingBusy = false,
  recordingSaving = false,
  hasBreakoutFeature = false,
  activePanel,
  devices,
  selectedMicId,
  selectedSpeakerId,
  onSelectMic,
  onSelectSpeaker,
  onToggleMic,
  onToggleCamera,
  onToggleScreenShare,
  onToggleParticipants,
  onToggleChat,
  onSendReaction,
  onToggleRaiseHand,
  onToggleCaptions,
  onToggleRecording,
  onTogglePauseRecording,
  onTogglePolls,
  onToggleBreakout,
  onOpenSettings,
  onRequestLeaveOrEnd,
  onUserActivity,
}) {
  const [audioMenuOpen, setAudioMenuOpen] = useState(false);
  const [reactionsMenuOpen, setReactionsMenuOpen] = useState(false);
  const [lastSentEmoji, setLastSentEmoji] = useState(null);
  const barRef = useRef(null);
  const reactionPulseTimerRef = useRef(null);

  useEffect(
    () => () => {
      if (reactionPulseTimerRef.current) {
        clearTimeout(reactionPulseTimerRef.current);
      }
    },
    []
  );

  useEffect(() => {
    const onOutside = (e) => {
      if ((audioMenuOpen || reactionsMenuOpen) && barRef.current && !barRef.current.contains(e.target)) {
        setAudioMenuOpen(false);
        setReactionsMenuOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setAudioMenuOpen(false);
        setReactionsMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onOutside);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onOutside);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [audioMenuOpen, reactionsMenuOpen]);

  const showPollsButton = Boolean(onTogglePolls && (isHost || livePollsCount > 0 || pollsCount > 0));
  const showBreakoutButton = Boolean(onToggleBreakout && (isHost || hasBreakoutFeature));
  const showRecordButton = Boolean(isHost && onToggleRecording);

  return (
    <footer
      ref={barRef}
      aria-label="Meeting footer"
      onMouseEnter={onUserActivity}
      className="relative z-30 flex min-h-[60px] w-full shrink-0 items-center justify-between gap-1 border-t border-white/10 bg-[#16181D] px-1.5 py-1.5 text-white shadow-[0_-8px_24px_rgba(0,0,0,0.35)] sm:min-h-[68px] sm:gap-2 sm:px-5"
      style={{ paddingBottom: 'max(0.375rem, env(safe-area-inset-bottom, 0px))' }}
    >
      {/* Audio Device Selector Popover */}
      {audioMenuOpen && (
        <div
          role="dialog"
          aria-label="Audio Settings"
          className="absolute bottom-[74px] left-2.5 z-50 w-72 max-w-[calc(100vw-20px)] rounded-xl border border-white/15 bg-[#1B1E26] p-3.5 text-xs text-white shadow-2xl sm:left-5"
        >
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-white/10 pb-2">
            <span className="font-semibold text-white">Audio Settings</span>
            <span className="text-[11px] text-[#9CA3AF]">
              {micEnabled ? 'Mic On' : 'Muted'}
            </span>
          </div>

          <div className="space-y-2.5">
            <label className="block">
              <span className="text-[11px] text-[#9CA3AF]">Select a Microphone</span>
              <select
                value={selectedMicId || ''}
                onChange={(e) => onSelectMic?.(e.target.value)}
                className="mt-1 h-8 w-full rounded-lg border border-white/15 bg-[#111317] px-2 text-xs text-white focus:border-[#0B5CFF] focus:outline-none"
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
              <span className="text-[11px] text-[#9CA3AF]">Select a Speaker</span>
              <select
                value={selectedSpeakerId || ''}
                onChange={(e) => onSelectSpeaker?.(e.target.value)}
                className="mt-1 h-8 w-full rounded-lg border border-white/15 bg-[#111317] px-2 text-xs text-white focus:border-[#0B5CFF] focus:outline-none"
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
          </div>
        </div>
      )}

      {/* Reactions Emoji Popover (stays open for continuous multi-click bursts) */}
      {reactionsMenuOpen && (
        <div
          role="dialog"
          aria-label="Send reaction"
          className="absolute bottom-[74px] left-1/2 z-50 flex max-w-[calc(100vw-16px)] -translate-x-1/2 items-center gap-1 rounded-full border border-white/15 bg-[#1B1E26] px-2.5 py-1.5 shadow-2xl sm:gap-1.5 sm:px-3 sm:py-2"
        >
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              title={emoji}
              aria-label={`React with ${emoji}`}
              onClick={(e) => {
                e.stopPropagation();
                onUserActivity?.();
                onSendReaction?.(emoji);
                setLastSentEmoji(emoji);
                if (reactionPulseTimerRef.current) {
                  clearTimeout(reactionPulseTimerRef.current);
                }
                reactionPulseTimerRef.current = setTimeout(() => setLastSentEmoji(null), 320);
              }}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-lg transition hover:scale-125 hover:bg-white/10 active:scale-90 sm:h-9 sm:w-9 sm:text-xl ${
                lastSentEmoji === emoji ? 'scale-110 bg-[#0B5CFF]/25 ring-2 ring-[#60A5FA]/70' : ''
              }`}
            >
              {emoji}
            </button>
          ))}
          <button
            type="button"
            aria-label="Close reactions"
            onClick={(e) => {
              e.stopPropagation();
              setReactionsMenuOpen(false);
            }}
            className="ml-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs text-[#9CA3AF] transition hover:bg-white/10 hover:text-white"
          >
            ✕
          </button>
        </div>
      )}

      {/* Left Zone: Audio & Video Controls */}
      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
        <div className="flex shrink-0 items-center rounded-xl">
          <button
            type="button"
            onClick={onToggleMic}
            aria-label={micEnabled ? 'Mute' : 'Unmute'}
            aria-pressed={!micEnabled}
            className={`zm-icon-trigger flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-1 rounded-l-xl px-1.5 py-1 transition sm:min-h-[50px] sm:min-w-[58px] sm:px-2.5 sm:py-1.5 ${
              micEnabled
                ? 'text-[#E5E7EB] hover:bg-white/[0.08] hover:text-white'
                : 'bg-[#EB3941]/15 text-[#FF6B6B] hover:bg-[#EB3941]/25'
            }`}
          >
            <MicIcon muted={!micEnabled} className="h-[19px] w-[19px] sm:h-[22px] sm:w-[22px]" />
            <span className="whitespace-nowrap text-[10.5px] font-medium leading-none sm:text-[12.5px]">
              {micEnabled ? 'Mute' : 'Unmute'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setReactionsMenuOpen(false);
              setAudioMenuOpen((o) => !o);
            }}
            aria-label="Audio Settings"
            aria-expanded={audioMenuOpen}
            className="flex min-h-[44px] w-5 items-center justify-center rounded-r-xl text-[#9CA3AF] transition hover:bg-white/[0.08] hover:text-white sm:min-h-[48px] sm:w-6"
          >
            <ChevronUp
              className={`h-3 w-3 transition-transform sm:h-3.5 sm:w-3.5 ${audioMenuOpen ? 'rotate-180' : ''}`}
            />
          </button>
        </div>

        <button
          type="button"
          disabled={isCameraForceDisabled}
          onClick={onToggleCamera}
          aria-label={cameraEnabled && !isCameraForceDisabled ? 'Stop Video' : 'Start Video'}
          aria-pressed={cameraEnabled && !isCameraForceDisabled}
          className={`zm-icon-trigger flex min-h-[44px] min-w-[52px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1 transition disabled:opacity-50 sm:min-h-[50px] sm:min-w-[66px] sm:px-2.5 sm:py-1.5 ${
            cameraEnabled && !isCameraForceDisabled
              ? 'text-[#E5E7EB] hover:bg-white/[0.08] hover:text-white'
              : 'bg-[#EB3941]/15 text-[#FF6B6B] hover:bg-[#EB3941]/25'
          }`}
        >
          <VideoCameraIcon
            off={!(cameraEnabled && !isCameraForceDisabled)}
            className="h-[19px] w-[19px] sm:h-[22px] sm:w-[22px]"
          />
          <span className="whitespace-nowrap text-[10.5px] font-medium leading-none sm:text-[12.5px]">
            {cameraEnabled && !isCameraForceDisabled ? 'Stop Video' : 'Start Video'}
          </span>
        </button>
      </div>

      {/* Center Zone: Zoom Collaboration Controls */}
      <div
        role="toolbar"
        aria-orientation="horizontal"
        aria-label="Meeting controls"
        className="flex min-w-0 flex-1 items-center justify-start gap-1 overflow-x-auto no-scrollbar sm:justify-center sm:gap-1.5"
      >
        <button
          type="button"
          onClick={onToggleParticipants}
          aria-label={`Participants (${participantCount})`}
          aria-pressed={activePanel === 'participants'}
          className={`zm-icon-trigger relative flex min-h-[44px] min-w-[56px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1 transition sm:min-h-[50px] sm:min-w-[74px] sm:px-2.5 sm:py-1.5 ${
            activePanel === 'participants'
              ? 'bg-[#0B5CFF]/20 text-[#60A5FA]'
              : 'text-[#E5E7EB] hover:bg-white/[0.08] hover:text-white'
          }`}
        >
          <UsersGroupIcon className="h-[19px] w-[19px] sm:h-[22px] sm:w-[22px]" />
          <span className="whitespace-nowrap text-[10.5px] font-medium leading-none sm:text-[12.5px]">
            Participants
          </span>
          <span className="absolute right-1 top-0.5 text-[10px] font-semibold text-[#9CA3AF] sm:right-1.5 sm:top-1 sm:text-[11px]">
            {participantCount}
          </span>
          {waitingCount > 0 && (
            <span
              className="absolute left-1 top-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#FFB400] px-1 text-[10px] font-bold text-black sm:left-1.5 sm:top-1"
              title={`${waitingCount} waiting`}
            >
              {waitingCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onToggleChat}
          aria-label={`Chat${unreadChatCount > 0 ? ` (${unreadChatCount} unread)` : ''}`}
          aria-pressed={activePanel === 'chat'}
          className={`zm-icon-trigger relative flex min-h-[44px] min-w-[46px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1 transition sm:min-h-[50px] sm:min-w-[60px] sm:px-2.5 sm:py-1.5 ${
            activePanel === 'chat'
              ? 'bg-[#0B5CFF]/20 text-[#60A5FA]'
              : 'text-[#E5E7EB] hover:bg-white/[0.08] hover:text-white'
          }`}
        >
          <ChatBubbleIcon className="h-[19px] w-[19px] sm:h-[22px] sm:w-[22px]" />
          <span className="whitespace-nowrap text-[10.5px] font-medium leading-none sm:text-[12.5px]">Chat</span>
          {unreadChatCount > 0 && (
            <span className="absolute right-1 top-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#0B5CFF] px-1 text-[10px] font-bold text-white sm:right-1.5 sm:top-1">
              {unreadChatCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setAudioMenuOpen(false);
            setReactionsMenuOpen((o) => !o);
          }}
          aria-label="Reactions"
          aria-expanded={reactionsMenuOpen}
          className={`zm-icon-trigger flex min-h-[44px] min-w-[52px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1 transition sm:min-h-[50px] sm:min-w-[64px] sm:px-2.5 sm:py-1.5 ${
            reactionsMenuOpen
              ? 'bg-[#0B5CFF]/20 text-[#60A5FA]'
              : 'text-[#E5E7EB] hover:bg-white/[0.08] hover:text-white'
          }`}
        >
          <ReactionSmileIcon className="h-[19px] w-[19px] sm:h-[22px] sm:w-[22px]" />
          <span className="whitespace-nowrap text-[10.5px] font-medium leading-none sm:text-[12.5px]">Reactions</span>
        </button>

        <button
          type="button"
          disabled={isCameraForceDisabled}
          onClick={onToggleScreenShare}
          aria-label={isScreenSharing ? 'Stop Share' : 'Share Screen'}
          aria-pressed={isScreenSharing}
          className={`zm-icon-trigger flex min-h-[44px] min-w-[58px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1 transition disabled:opacity-50 sm:min-h-[50px] sm:min-w-[74px] sm:px-2.5 sm:py-1.5 ${
            isScreenSharing
              ? 'bg-[#22C55E]/20 text-[#4ADE80]'
              : 'text-[#22C55E] hover:bg-[#22C55E]/15 hover:text-[#4ADE80]'
          }`}
        >
          <ScreenShareIcon active={isScreenSharing} className="h-[19px] w-[19px] sm:h-[22px] sm:w-[22px]" />
          <span className="whitespace-nowrap text-[10.5px] font-medium leading-none sm:text-[12.5px]">
            {isScreenSharing ? 'Stop Share' : 'Share Screen'}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleRaiseHand}
          aria-label={handRaised ? 'Lower Hand' : 'Raise Hand'}
          aria-pressed={handRaised}
          className={`zm-icon-trigger flex min-h-[44px] min-w-[56px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1 transition sm:min-h-[50px] sm:min-w-[72px] sm:px-2.5 sm:py-1.5 ${
            handRaised
              ? 'bg-[#FFB400]/20 text-[#FFD60A] zm-hand-pulse'
              : 'text-[#E5E7EB] hover:bg-white/[0.08] hover:text-white'
          }`}
        >
          <HandRaisedIcon className="h-[19px] w-[19px] sm:h-[22px] sm:w-[22px]" />
          <span className="whitespace-nowrap text-[10.5px] font-medium leading-none sm:text-[12.5px]">
            {handRaised ? 'Lower Hand' : 'Raise Hand'}
          </span>
        </button>

        {onToggleCaptions && (
          <button
            type="button"
            onClick={onToggleCaptions}
            aria-label={captionsEnabled ? 'Turn off Captions' : 'Turn on Captions'}
            aria-pressed={captionsEnabled}
            className={`zm-icon-trigger flex min-h-[44px] min-w-[52px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1 transition sm:min-h-[50px] sm:min-w-[66px] sm:px-2.5 sm:py-1.5 ${
              captionsEnabled
                ? 'bg-[#0B5CFF]/20 text-[#60A5FA]'
                : 'text-[#E5E7EB] hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <CaptionsIcon active={captionsEnabled} className="h-[19px] w-[19px] sm:h-[22px] sm:w-[22px]" />
            <span className="whitespace-nowrap text-[10.5px] font-medium leading-none sm:text-[12.5px]">
              Captions
            </span>
          </button>
        )}

        {showRecordButton && isRecording && onTogglePauseRecording && (
          <button
            type="button"
            disabled={recordingBusy}
            onClick={onTogglePauseRecording}
            aria-label={isRecordingPaused ? 'Resume Recording' : 'Pause Recording'}
            aria-pressed={isRecordingPaused}
            className={`zm-icon-trigger flex min-h-[44px] min-w-[54px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1 transition disabled:opacity-50 sm:min-h-[50px] sm:min-w-[66px] sm:px-2.5 sm:py-1.5 ${
              isRecordingPaused
                ? 'bg-[#F59E0B]/20 text-[#FBBF24] hover:bg-[#F59E0B]/30'
                : 'bg-white/[0.08] text-[#E5E7EB] hover:bg-white/[0.14] hover:text-white'
            }`}
          >
            <PauseIcon paused={isRecordingPaused} className="h-[19px] w-[19px] sm:h-[22px] sm:w-[22px]" />
            <span className="whitespace-nowrap text-[10.5px] font-medium leading-none sm:text-[12.5px]">
              {isRecordingPaused ? 'Resume' : 'Pause Rec'}
            </span>
          </button>
        )}

        {showRecordButton && (
          <button
            type="button"
            disabled={recordingBusy}
            onClick={onToggleRecording}
            aria-label={
              isRecording
                ? 'Stop Recording'
                : recordingSaving
                  ? 'Saving Recording'
                  : 'Record'
            }
            aria-pressed={isRecording}
            className={`zm-icon-trigger flex min-h-[44px] min-w-[52px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1 transition disabled:opacity-50 sm:min-h-[50px] sm:min-w-[64px] sm:px-2.5 sm:py-1.5 ${
              isRecording
                ? 'bg-[#EB3941]/25 text-[#FF6B6B]'
                : 'text-[#E5E7EB] hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <RecordIcon
              active={isRecording}
              busy={recordingBusy || (!isRecording && recordingSaving)}
              className="h-[19px] w-[19px] sm:h-[22px] sm:w-[22px]"
            />
            <span className="whitespace-nowrap text-[10.5px] font-medium leading-none sm:text-[12.5px]">
              {isRecording
                ? 'Stop Rec'
                : recordingSaving
                  ? 'Saving...'
                  : 'Record'}
            </span>
          </button>
        )}

        {showPollsButton && (
          <button
            type="button"
            onClick={onTogglePolls}
            aria-label="Polls"
            aria-pressed={activePanel === 'polls'}
            className={`zm-icon-trigger relative flex min-h-[44px] min-w-[46px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1 transition sm:min-h-[50px] sm:min-w-[58px] sm:px-2.5 sm:py-1.5 ${
              activePanel === 'polls'
                ? 'bg-[#0B5CFF]/20 text-[#60A5FA]'
                : 'text-[#E5E7EB] hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <PollBarsIcon className="h-[19px] w-[19px] sm:h-[22px] sm:w-[22px]" />
            <span className="whitespace-nowrap text-[10.5px] font-medium leading-none sm:text-[12.5px]">Polls</span>
            {livePollsCount > 0 && (
              <span className="absolute right-1 top-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#22C55E] px-1 text-[10px] font-bold text-black sm:right-1.5 sm:top-1">
                {livePollsCount}
              </span>
            )}
          </button>
        )}

        {showBreakoutButton && (
          <button
            type="button"
            onClick={onToggleBreakout}
            aria-label="Breakout Rooms"
            aria-pressed={activePanel === 'breakout'}
            className={`zm-icon-trigger flex min-h-[44px] min-w-[54px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1 transition sm:min-h-[50px] sm:min-w-[66px] sm:px-2.5 sm:py-1.5 ${
              activePanel === 'breakout'
                ? 'bg-[#0B5CFF]/20 text-[#60A5FA]'
                : 'text-[#E5E7EB] hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <GridIcon className="h-[19px] w-[19px] sm:h-[22px] sm:w-[22px]" />
            <span className="whitespace-nowrap text-[10.5px] font-medium leading-none sm:text-[12.5px]">
              Breakout
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Settings"
          className="zm-icon-trigger flex min-h-[44px] min-w-[48px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1 text-[#E5E7EB] transition hover:bg-white/[0.08] hover:text-white sm:min-h-[50px] sm:min-w-[60px] sm:px-2.5 sm:py-1.5"
        >
          <SettingsGearIcon className="h-[19px] w-[19px] sm:h-[22px] sm:w-[22px]" />
          <span className="whitespace-nowrap text-[10.5px] font-medium leading-none sm:text-[12.5px]">Settings</span>
        </button>
      </div>

      {/* Right Zone: Prominent Red End / Leave Pill */}
      <div className="flex shrink-0 items-center">
        <button
          type="button"
          onClick={onRequestLeaveOrEnd}
          aria-label={isHost ? 'End or Leave Meeting' : 'Leave'}
          className="zm-icon-trigger inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl bg-[#E0282E] px-2.5 py-2 text-white shadow-sm transition hover:bg-[#F0383E] sm:min-h-[40px] sm:gap-1.5 sm:px-4"
        >
          <LeaveRoomIcon className="h-4 w-4 sm:h-5 sm:w-5" />
          <span className="text-[11.5px] font-semibold leading-none sm:text-sm">
            {isHost ? 'End' : 'Leave'}
          </span>
        </button>
      </div>
    </footer>
  );
}
