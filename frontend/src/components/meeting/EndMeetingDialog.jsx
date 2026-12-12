import { useRef } from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';

export function EndMeetingDialog({
  open,
  isHost,
  endingMeeting,
  onEndForAll,
  onLeaveOnly,
  onCancel,
}) {
  const dialogRef = useRef(null);
  useFocusTrap(open, dialogRef, onCancel);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onCancel?.();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="end-meeting-dialog-title"
        tabIndex={-1}
        className="zm-surface w-full max-w-sm p-5"
      >
        <h2
          id="end-meeting-dialog-title"
          className="text-base font-bold"
          style={{ color: 'var(--fg-primary)' }}
        >
          {isHost ? 'End or Leave Meeting?' : 'Leave Meeting?'}
        </h2>
        <p className="mt-1.5 text-xs" style={{ color: 'var(--fg-secondary)' }}>
          {isHost
            ? 'You can end this meeting for every participant or leave while keeping the room open.'
            : 'You can rejoin anytime with the meeting link while the meeting remains active.'}
        </p>

        <div className="mt-5 flex flex-col gap-2">
          {isHost && (
            <button
              type="button"
              disabled={endingMeeting}
              onClick={onEndForAll}
              className="zm-btn-danger w-full px-4 py-2.5 text-sm"
            >
              {endingMeeting ? 'Ending Meeting...' : 'End Meeting for All'}
            </button>
          )}

          <button
            type="button"
            disabled={endingMeeting}
            onClick={onLeaveOnly}
            className="zm-btn-secondary w-full px-4 py-2.5 text-sm"
          >
            Leave Meeting
          </button>

          <button
            type="button"
            disabled={endingMeeting}
            onClick={onCancel}
            className="mt-1 w-full rounded-lg px-4 py-2 text-xs font-medium hover:bg-[#2D2D2D]"
            style={{ color: 'var(--fg-secondary)' }}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
