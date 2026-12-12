export function MeetingEndedScreen({ message, onLeave, isAuthenticated }) {
  return (
    <main
      className="flex min-h-screen items-center justify-center px-6 py-10"
      style={{ backgroundColor: 'var(--bg-primary)', color: 'var(--fg-primary)' }}
    >
      <div className="zm-surface w-full max-w-md p-8 text-center">
        <h1 className="text-xl font-bold" style={{ color: 'var(--fg-primary)' }}>
          {message || 'The host has ended the meeting'}
        </h1>
        <p className="mt-2 text-xs" style={{ color: 'var(--fg-secondary)' }}>
          All audio, video, and signaling connections have been closed.
        </p>

        <button
          type="button"
          onClick={onLeave}
          aria-label="Leave meeting screen"
          className="zm-btn-primary mt-6 w-full px-4 py-2.5 text-sm"
        >
          {isAuthenticated ? 'Return to Home' : 'Leave'}
        </button>
      </div>
    </main>
  );
}
