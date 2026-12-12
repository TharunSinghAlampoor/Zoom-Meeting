import { Loader2 } from 'lucide-react';

export function getAnimatedButtonClasses(variant = 'primary', extraClass = '') {
  const base =
    'za-btn inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-65';
  const variants = {
    primary:
      'za-btn-interactive bg-[#0B5CFF] text-white shadow-[0_6px_18px_-6px_rgba(11,92,255,0.48)] hover:bg-[#094EE0] hover:shadow-[0_10px_24px_-6px_rgba(11,92,255,0.52)] active:bg-[#073DB8] active:shadow-[0_3px_10px_-3px_rgba(11,92,255,0.4)]',
    secondary:
      'border border-[#CBD5E1] bg-white text-[#0F172A] shadow-xs hover:border-[#94A3B8] hover:bg-[#F8FAFC] active:bg-[#F1F5F9]',
    outlineBlue:
      'border border-[#0B5CFF] bg-transparent text-[#094EE0] hover:bg-[#0B5CFF]/10 active:bg-[#0B5CFF]/15',
    success: 'bg-[#15803D] text-white shadow-sm hover:bg-[#166534]',
  };
  return `${base} ${variants[variant] || variants.primary} ${extraClass}`.trim();
}

/**
 * Tactile pill CTA button with crisp hover/press feedback, accessible focus ring,
 * and smooth loading status indicator.
 */
export function AnimatedButton({
  type = 'button',
  variant = 'primary',
  loading = false,
  loadingText = 'Loading...',
  disabled = false,
  className = '',
  children,
  ...rest
}) {
  const isLightSurface = variant === 'secondary' || variant === 'outlineBlue';

  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading}
      className={getAnimatedButtonClasses(variant, className)}
      {...rest}
    >
      {loading ? (
        <span className="za-alert-enter inline-flex items-center gap-2" role="status">
          <Loader2
            className={`h-4 w-4 animate-spin motion-reduce:animate-none ${
              isLightSurface ? 'text-[#0B5CFF]' : 'text-white'
            }`}
            aria-hidden="true"
          />
          <span>{loadingText}</span>
        </span>
      ) : (
        children
      )}
    </button>
  );
}
