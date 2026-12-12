export function LoadingSpinner({ label = 'Loading...', size = 'md', light = false }) {
  const spinnerSize = size === 'sm' ? 'h-4 w-4 border-2' : 'h-7 w-7 border-[3px]';
  const textClass = light ? 'text-[#6B7280]' : 'text-slate-600 dark:text-slate-300';
  const ringClass = light
    ? 'border-[#0B5CFF] border-t-transparent'
    : 'border-blue-600 border-t-transparent dark:border-blue-400';

  return (
    <div className={`inline-flex items-center gap-2.5 text-sm ${textClass}`} role="status">
      <span
        className={`${spinnerSize} animate-spin rounded-full ${ringClass}`}
        aria-hidden="true"
      />
      <span>{label}</span>
    </div>
  );
}

export function ErrorAlert({ message, onRetry, light = false }) {
  if (!message) {
    return null;
  }
  const containerClass = light
    ? 'border-red-200 bg-red-50 text-red-700'
    : 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200';
  const retryClass = light
    ? 'bg-red-100 text-red-800 hover:bg-red-200'
    : 'bg-red-100 text-red-800 hover:bg-red-200 dark:bg-red-900 dark:text-red-100';

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-sm ${containerClass}`}
      role="alert"
    >
      <span>{message}</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className={`rounded-md px-2.5 py-1 text-xs font-medium ${retryClass}`}
        >
          Retry
        </button>
      )}
    </div>
  );
}

export function SuccessAlert({ message, light = false }) {
  if (!message) {
    return null;
  }
  const containerClass = light
    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
    : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200';

  return (
    <div
      className={`rounded-lg border px-4 py-3 text-sm ${containerClass}`}
      role="status"
    >
      {message}
    </div>
  );
}

const STATUS_STYLES = {
  ACTIVE: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  SCHEDULED: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
  ENDED: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

const LIGHT_STATUS_STYLES = {
  ACTIVE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  SCHEDULED: 'bg-blue-50 text-[#0B5CFF] border-blue-200',
  ENDED: 'bg-gray-100 text-[#6B7280] border-[#E5E7EB]',
};

export function MeetingStatusBadge({ status, light = false }) {
  const palette = light ? LIGHT_STATUS_STYLES : STATUS_STYLES;
  const style = palette[status] || palette.SCHEDULED;
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${style}`}>
      {status}
    </span>
  );
}
