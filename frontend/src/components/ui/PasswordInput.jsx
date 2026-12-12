import { useState } from 'react';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';

/**
 * Accessible studio password input with keyboard-accessible visibility toggle,
 * fluid focus feedback, and animated role="alert" error display.
 */
export function PasswordInput({
  id,
  label,
  error = '',
  helperText = '',
  helperTone = 'neutral',
  helperId,
  className = '',
  ...inputProps
}) {
  const [visible, setVisible] = useState(false);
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
      <div className="relative mt-1.5">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={`za-input w-full rounded-xl py-2.5 pl-3.5 pr-12 text-base sm:text-sm ${className}`.trim()}
          {...inputProps}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          className="za-focus-ring absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[#475569] transition-all duration-150 hover:bg-[#0F172A]/[0.06] hover:text-[#0F172A] active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          {visible ? (
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Eye className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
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
