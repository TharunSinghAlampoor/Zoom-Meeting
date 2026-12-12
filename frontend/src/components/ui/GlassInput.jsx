import { AlertCircle } from 'lucide-react';

/**
 * Accessible studio form input with fluid focus state, high-contrast label feedback,
 * helper text support, and animated role="alert" error display.
 */
export function GlassInput({
  id,
  label,
  error = '',
  helperText = '',
  helperTone = 'neutral',
  helperId,
  className = '',
  ...inputProps
}) {
  const errorId = error && id ? `${id}-error` : undefined;
  const resolvedHelperId = helperText ? helperId || (id ? `${id}-helper` : undefined) : undefined;
  const describedBy = [resolvedHelperId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="group">
      <label
        htmlFor={id}
        className={`za-readable-text block text-sm font-semibold transition-colors duration-200 ${
          error
            ? 'text-[#B91C1C]'
            : 'text-[#0F172A] group-focus-within:text-[#0B5CFF]'
        }`}
      >
        {label}
      </label>
      <input
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={`za-input mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-base sm:text-sm ${className}`.trim()}
        {...inputProps}
      />
      {helperText && (
        <p
          id={resolvedHelperId}
          className={`za-readable-text mt-1.5 text-xs font-medium ${
            helperTone === 'success' ? 'text-[#047857]' : 'text-[#475569]'
          }`}
        >
          {helperText}
        </p>
      )}
      {error && (
        <p
          id={errorId}
          role="alert"
          className="za-alert-enter za-readable-text mt-1.5 flex items-start gap-1.5 text-xs font-semibold text-[#B91C1C]"
        >
          <AlertCircle className="mt-[1px] h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
