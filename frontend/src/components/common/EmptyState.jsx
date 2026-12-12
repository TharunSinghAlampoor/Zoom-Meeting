export function EmptyState({
  illustration,
  title,
  subtitle,
  actionLabel,
  onAction,
  secondaryAction,
  className = '',
}) {
  return (
    <div className={`flex flex-col items-center justify-center px-4 py-10 text-center ${className}`}>
      {illustration && <div className="mb-4">{illustration}</div>}
      {title && <h3 className="text-base font-semibold text-[#111827]">{title}</h3>}
      {subtitle && <p className="mt-1.5 max-w-sm text-sm text-[#6B7280]">{subtitle}</p>}
      {(actionLabel || secondaryAction) && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#0B5CFF] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#094ED4]"
            >
              {actionLabel}
            </button>
          )}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}
