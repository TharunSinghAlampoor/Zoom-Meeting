import { LoadingSpinner } from '../StatusAlerts';

export function WaitingRoomScreen({
  meetingTitle,
  hostName,
  displayName,
  connectionStatus,
  isAdmitted = false,
  onEnterMeeting,
  onLeave,
}) {
  const statusColor =
    connectionStatus === 'Connected'
      ? '#14B8A6'
      : connectionStatus === 'Reconnecting...'
      ? 'var(--warning)'
      : 'var(--danger)';

  return (
    <main
      className="flex min-h-screen items-center justify-center bg-[#0E0E10] px-6 py-10 text-white"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#18181B] p-8 text-center shadow-2xl">
        {/* Pulsing Waiting Indicator */}
        <div className="flex flex-col items-center justify-center gap-3">
          <div className="relative flex h-14 w-14 items-center justify-center">
            <span
              className={`absolute inline-flex h-full w-full rounded-full opacity-40 animate-ping ${
                isAdmitted ? 'bg-[#14B8A6]' : 'bg-[#2D8CFF]'
              }`}
              aria-hidden="true"
            />
            <span
              className={`relative flex h-9 w-9 items-center justify-center rounded-full ${
                isAdmitted ? 'bg-[#14B8A6]' : 'bg-[#2D8CFF]'
              }`}
            >
              <LoadingSpinner size="sm" label="" />
            </span>
          </div>

          <span
            role="status"
            aria-live="polite"
            className="text-xs font-semibold uppercase tracking-wider text-[#2DD4BF]"
          >
            {isAdmitted ? 'Host admitted you' : 'In Waiting Room'}
          </span>
        </div>

        <h1 className="mt-4 text-xl font-bold text-white">
          {meetingTitle || 'Meeting Room'}
        </h1>
        {hostName && (
          <p className="mt-1 text-[11px] font-medium text-[#A1A1AA]">
            Host: <span className="text-white">{hostName}</span>
          </p>
        )}
        <p className="mt-2 text-[11px] text-[#A1A1AA]">
          {isAdmitted
            ? `Ready to enter as ${displayName || 'Participant'}. Click Join below.`
            : `Please wait, the meeting host will let you in soon (${displayName || 'Participant'}).`}
        </p>

        <div
          className="mt-4 inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#0E0E10] px-3 py-1 text-xs text-[#D4D4D8]"
        >
          <span
            className="h-2 w-2 rounded-full animate-pulse"
            style={{ backgroundColor: statusColor }}
            aria-hidden="true"
          />
          <span>{connectionStatus}</span>
        </div>

        <div className="mt-6 flex flex-col items-center gap-3">
          <button
            type="button"
            disabled={!isAdmitted}
            onClick={onEnterMeeting}
            title="Join"
            aria-label="Join"
            className={`flex h-14 min-h-[56px] w-full items-center justify-center rounded-full px-6 text-sm font-semibold text-white transition ${
              isAdmitted
                ? 'bg-[#0D9488] shadow-lg shadow-teal-900/40 hover:bg-[#0F766E]'
                : 'cursor-not-allowed bg-[#27272A] text-[#71717A] opacity-60'
            }`}
          >
            {isAdmitted ? 'Join' : 'Join (Waiting for Host...)'}
          </button>

          <button
            type="button"
            onClick={onLeave}
            aria-label="Leave waiting room"
            className="w-full rounded-xl border border-white/10 bg-transparent py-2.5 text-xs font-medium text-[#D4D4D8] transition hover:bg-white/5 hover:text-white"
          >
            Leave Waiting Room
          </button>
        </div>
      </div>
    </main>
  );
}
