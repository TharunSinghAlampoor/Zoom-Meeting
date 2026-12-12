/**
 * Reusable transparent Sabha brand component backed by transparent Sabha assets.
 * Exports both SabhaLogo and ZoomLogo (legacy import alias) so all screens stay consistent.
 */
const VARIANT_SRC = {
  emblem: '/images/sabha-emblem-transparent.png',
  'emblem-tight': '/images/sabha-emblem-tight.png',
  intro: '/images/sabha-logo-intro.png',
};

export function SabhaLogo({
  variant = 'emblem',
  size = 36,
  decorative = false,
  alt = 'Sabha logo',
  dark = false,
  className = '',
  emblemClassName = '',
  wordmarkSizeClass = 'text-[22px]',
  taglineSizeClass = 'text-[8.5px]',
}) {
  if (variant === 'horizontal' || variant === 'horizontal-dark') {
    const isDarkText = variant === 'horizontal-dark' || dark;
    return (
      <span
        aria-hidden={decorative ? 'true' : undefined}
        className={`inline-flex shrink-0 select-none items-center gap-2.5 ${className}`.trim()}
      >
        <img
          src="/images/sabha-emblem-tight.png"
          alt={decorative ? '' : alt}
          loading="eager"
          className={`shrink-0 object-contain ${emblemClassName || 'h-11 w-auto'}`.trim()}
        />
        <span className="flex flex-col leading-none">
          <span
            className={`font-extrabold tracking-[-0.03em] ${
              isDarkText ? 'text-[#F7F5EF]' : 'sabha-wordmark-ink text-[#15202E]'
            } ${wordmarkSizeClass}`.trim()}
          >
            sabha
          </span>
          <span
            className={`mt-1 font-medium uppercase tracking-[0.14em] ${
              isDarkText ? 'text-[#E5E3DC]/90' : 'sabha-tagline-ink text-[#15202E]/85'
            } ${taglineSizeClass}`.trim()}
          >
            THE MEETING PLATFORM
          </span>
        </span>
      </span>
    );
  }

  const src = VARIANT_SRC[variant] || VARIANT_SRC.emblem;
  const isEmblem = variant === 'emblem' || variant === 'emblem-tight';

  return (
    <img
      src={src}
      alt={decorative ? '' : alt}
      aria-hidden={decorative ? 'true' : undefined}
      width={isEmblem ? size : undefined}
      height={isEmblem ? size : undefined}
      loading="eager"
      className={`shrink-0 select-none object-contain ${className}`.trim()}
    />
  );
}

export const ZoomLogo = SabhaLogo;
