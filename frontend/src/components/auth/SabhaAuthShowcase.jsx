import { Mic, ShieldCheck, Video } from 'lucide-react';
import { ZoomLogo } from '../common/ZoomLogo';

const WAVE_BARS = [
  { delay: '0ms', duration: '1.15s', color: '#D85A43' },
  { delay: '110ms', duration: '0.95s', color: '#D85A43' },
  { delay: '220ms', duration: '1.3s', color: '#D9B15F' },
  { delay: '70ms', duration: '1.05s', color: '#D9B15F' },
  { delay: '310ms', duration: '0.9s', color: '#0B5CFF' },
  { delay: '160ms', duration: '1.2s', color: '#0B5CFF' },
  { delay: '40ms', duration: '0.98s', color: '#0B5CFF' },
  { delay: '260ms', duration: '1.25s', color: '#7FA697' },
  { delay: '130ms', duration: '1.02s', color: '#7FA697' },
  { delay: '340ms', duration: '1.18s', color: '#7FA697' },
  { delay: '190ms', duration: '0.92s', color: '#D9B15F' },
  { delay: '80ms', duration: '1.22s', color: '#D85A43' },
];

const COMPACT_WAVE_BARS = WAVE_BARS.slice(0, 8);

/**
 * Pure visual animated Sabha stage (no marketing copy clutter).
 * - Full desktop stage (`compact={false}`): fluid square geometry driven by percentages so it scales smoothly from 1024px to 1440px+ and short laptop heights.
 * - Compact stage (`compact={true}`): clean, balanced header animation for mobile (< 640px) and tablet (640px-1023px) viewports without clipping or pushing forms off-screen.
 */
export function SabhaAuthShowcase({ compact = false }) {
  if (compact) {
    return (
      <div
        aria-hidden="true"
        className="za-compact-stage za-hero-in relative mx-auto flex h-[116px] w-full max-w-[440px] items-center justify-center overflow-visible select-none sm:h-[154px]"
      >
        {/* Subtle Concentric Resonance Wave Rings */}
        <div className="za-pulse-ring-1 pointer-events-none absolute h-[96px] w-[96px] rounded-full border border-[#D85A43]/22 sm:h-[126px] sm:w-[126px]" />
        <div className="za-pulse-ring-2 pointer-events-none absolute h-[126px] w-[126px] rounded-full border border-[#0B5CFF]/15 sm:h-[164px] sm:w-[164px]" />

        {/* Left Floating Minimal Video Chip */}
        <div className="za-tile-float-a absolute left-1 top-3 flex items-center gap-1.5 rounded-xl border border-black/[0.06] bg-white/90 px-2.5 py-1.5 shadow-[0_10px_24px_-10px_rgba(21,32,46,0.14)] backdrop-blur-md sm:left-3 sm:top-3 sm:gap-2 sm:rounded-2xl sm:px-3 sm:py-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#D85A43]/12 text-[#D85A43] sm:h-7 sm:w-7 sm:rounded-xl">
            <Video className="h-3.5 w-3.5" />
          </span>
          <span className="za-beacon h-2 w-2 rounded-full bg-[#22C55E]" />
          <span className="hidden h-1.5 w-9 rounded-full bg-[#E5E7EB] sm:block" />
        </div>

        {/* Tablet-only Top-Right Mini Avatar Cluster */}
        <div className="za-tile-float-b absolute right-3 top-2 hidden items-center rounded-2xl border border-black/[0.06] bg-white/90 p-2 shadow-[0_10px_24px_-10px_rgba(21,32,46,0.14)] backdrop-blur-md sm:flex">
          <div className="flex -space-x-1.5">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#D85A43] text-[9px] font-bold text-white ring-2 ring-white">
              A
            </span>
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#D9B15F] text-[9px] font-bold text-white ring-2 ring-white">
              S
            </span>
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#7FA697] text-[9px] font-bold text-white ring-2 ring-white">
              K
            </span>
          </div>
        </div>

        {/* Tablet-only Bottom-Left Security Pill */}
        <div className="za-tile-float-b absolute bottom-2 left-4 hidden items-center gap-1.5 rounded-full border border-black/[0.06] bg-white/90 px-3 py-1.5 shadow-[0_10px_24px_-10px_rgba(21,32,46,0.12)] backdrop-blur-md sm:flex">
          <ShieldCheck className="h-3.5 w-3.5 text-[#16A34A]" />
          <span className="h-1.5 w-10 rounded-full bg-[#E5E7EB]" />
        </div>

        {/* Right Floating Audio Tile */}
        <div className="za-tile-float-b absolute bottom-3 right-1 flex items-center gap-1.5 rounded-xl border border-black/[0.06] bg-white/90 px-2.5 py-1.5 shadow-[0_10px_24px_-10px_rgba(21,32,46,0.14)] backdrop-blur-md sm:bottom-3 sm:right-3 sm:gap-2 sm:rounded-2xl sm:px-3 sm:py-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#0B5CFF]/10 text-[#0B5CFF] sm:h-7 sm:w-7">
            <Mic className="h-3.5 w-3.5" />
          </span>
          <div className="flex h-3.5 items-end gap-[2.5px]">
            <span className="za-wave-bar h-2.5 w-[2.5px] rounded-full bg-[#0B5CFF]" style={{ animationDelay: '0ms' }} />
            <span className="za-wave-bar h-3.5 w-[2.5px] rounded-full bg-[#0B5CFF]" style={{ animationDelay: '150ms' }} />
            <span className="za-wave-bar h-2 w-[2.5px] rounded-full bg-[#0B5CFF]" style={{ animationDelay: '300ms' }} />
          </div>
        </div>

        {/* Center Compact Pedestal + Soundwave */}
        <div className="relative z-10 flex flex-col items-center">
          <div className="za-showcase-float relative flex h-16 w-16 items-center justify-center rounded-[20px] border border-white/85 bg-white/90 shadow-[0_18px_40px_-14px_rgba(21,32,46,0.18)] backdrop-blur-xl sm:h-20 sm:w-20 sm:rounded-[24px]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-1.5 rounded-[14px] bg-gradient-to-br from-[#F8F7F4] via-white to-[#F2F0EA] sm:rounded-[18px]"
            />
            <ZoomLogo
              variant="emblem-tight"
              size={64}
              decorative
              className="relative z-10 h-11 w-auto drop-shadow-[0_6px_14px_rgba(21,32,46,0.14)] sm:h-14"
            />
          </div>

          <div className="mt-2.5 flex h-5 items-end gap-1 rounded-full border border-black/[0.06] bg-white/90 px-3 py-1 shadow-[0_4px_12px_-4px_rgba(21,32,46,0.08)] backdrop-blur-md sm:mt-3 sm:h-6 sm:gap-1.5 sm:px-3.5">
            {COMPACT_WAVE_BARS.map((bar, idx) => (
              <span
                key={idx}
                className="za-wave-bar h-3 w-[2.5px] rounded-full sm:h-3.5 sm:w-[3px]"
                style={{
                  backgroundColor: bar.color,
                  animationDelay: bar.delay,
                  animationDuration: bar.duration,
                }}
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="za-stage-box za-hero-in relative mx-auto flex items-center justify-center select-none"
    >
      {/* Concentric Resonance Wave Rings */}
      <div className="za-pulse-ring-1 pointer-events-none absolute h-[56%] w-[56%] rounded-full border border-[#D85A43]/22" />
      <div className="za-pulse-ring-2 pointer-events-none absolute h-[76%] w-[76%] rounded-full border border-[#0B5CFF]/15" />
      <div className="za-pulse-ring-3 pointer-events-none absolute h-[94%] w-[94%] rounded-full border border-[#7FA697]/20" />

      {/* Smooth Orbiting Brand Nodes */}
      <div className="za-orbit-cw pointer-events-none absolute h-[76%] w-[76%]">
        <span className="absolute -top-2 left-1/2 h-3.5 w-3.5 -translate-x-1/2 rounded-full bg-[#D85A43] shadow-[0_0_16px_rgba(216,90,67,0.45)] xl:h-4 xl:w-4" />
        <span className="absolute -bottom-1.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-[#7FA697] shadow-[0_0_14px_rgba(127,166,151,0.5)] xl:h-3 xl:w-3" />
      </div>

      <div className="za-orbit-ccw pointer-events-none absolute h-[56%] w-[56%]">
        <span className="absolute left-0 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#D9B15F] shadow-[0_0_14px_rgba(217,177,95,0.5)] xl:h-3.5 xl:w-3.5" />
        <span className="absolute right-0 top-1/2 h-2.5 w-2.5 -translate-y-1/2 translate-x-1/2 rounded-full bg-[#0B5CFF] shadow-[0_0_14px_rgba(11,92,255,0.45)] xl:h-3 xl:w-3" />
      </div>

      {/* Floating Minimal Video Tile Top-Left */}
      <div className="za-tile-float-a absolute left-[2%] top-[7%] flex items-center gap-2 rounded-2xl border border-black/[0.06] bg-white/92 px-3 py-2 shadow-[0_14px_32px_-12px_rgba(21,32,46,0.14)] backdrop-blur-md xl:gap-2.5 xl:px-3.5 xl:py-2.5">
        <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[#D85A43]/12 text-[#D85A43] xl:h-8 xl:w-8">
          <Video className="h-3.5 w-3.5 xl:h-4 xl:w-4" />
        </span>
        <div className="flex items-center gap-1.5">
          <span className="za-beacon h-2 w-2 rounded-full bg-[#22C55E]" />
          <span className="h-2 w-10 rounded-full bg-[#E5E7EB] xl:w-12" />
        </div>
      </div>

      {/* Floating Audio Tile Top-Right */}
      <div className="za-tile-float-b absolute right-[2%] top-[13%] flex items-center gap-2 rounded-2xl border border-black/[0.06] bg-white/92 px-2.5 py-2 shadow-[0_14px_32px_-12px_rgba(21,32,46,0.14)] backdrop-blur-md xl:px-3 xl:py-2.5">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0B5CFF]/10 text-[#0B5CFF]">
          <Mic className="h-3.5 w-3.5" />
        </span>
        <div className="flex h-4 items-end gap-[3px]">
          <span className="za-wave-bar h-3 w-[3px] rounded-full bg-[#0B5CFF]" style={{ animationDelay: '0ms' }} />
          <span className="za-wave-bar h-4 w-[3px] rounded-full bg-[#0B5CFF]" style={{ animationDelay: '150ms' }} />
          <span className="za-wave-bar h-2.5 w-[3px] rounded-full bg-[#0B5CFF]" style={{ animationDelay: '300ms' }} />
        </div>
      </div>

      {/* Floating Security Pill Bottom-Left */}
      <div className="za-tile-float-b absolute bottom-[13%] left-[3%] flex items-center gap-2 rounded-full border border-black/[0.06] bg-white/92 px-3 py-1.5 shadow-[0_14px_32px_-12px_rgba(21,32,46,0.12)] backdrop-blur-md xl:px-3.5 xl:py-2">
        <ShieldCheck className="h-4 w-4 text-[#16A34A]" />
        <span className="h-2 w-12 rounded-full bg-[#E5E7EB] xl:w-14" />
      </div>

      {/* Floating Mini Avatar Tiles Bottom-Right */}
      <div className="za-tile-float-a absolute bottom-[8%] right-[2%] flex items-center rounded-2xl border border-black/[0.06] bg-white/92 p-2 shadow-[0_14px_32px_-12px_rgba(21,32,46,0.14)] backdrop-blur-md xl:p-2.5">
        <div className="flex -space-x-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#D85A43] text-[9.5px] font-bold text-white ring-2 ring-white xl:h-7 xl:w-7 xl:text-[10px]">
            A
          </span>
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#D9B15F] text-[9.5px] font-bold text-white ring-2 ring-white xl:h-7 xl:w-7 xl:text-[10px]">
            S
          </span>
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#7FA697] text-[9.5px] font-bold text-white ring-2 ring-white xl:h-7 xl:w-7 xl:text-[10px]">
            K
          </span>
        </div>
      </div>

      {/* Center Sabha Emblem Pedestal + Audio Waveform */}
      <div className="relative z-10 flex w-full flex-col items-center">
        <div className="za-showcase-float relative flex aspect-square w-[40%] max-w-[188px] items-center justify-center rounded-[24%] border border-white/85 bg-white/88 shadow-[0_28px_64px_-20px_rgba(21,32,46,0.18)] backdrop-blur-xl">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-[6%] rounded-[20%] bg-gradient-to-br from-[#F8F7F4] via-white to-[#F2F0EA]"
          />
          <ZoomLogo
            variant="emblem-tight"
            size={128}
            decorative
            className="relative z-10 h-[66%] w-auto drop-shadow-[0_10px_22px_rgba(21,32,46,0.14)]"
          />
        </div>

        {/* Live Soundwave Bars */}
        <div className="mt-4 flex h-7 items-end gap-1.5 rounded-full border border-black/[0.06] bg-white/88 px-4 py-1.5 shadow-[0_6px_16px_-6px_rgba(21,32,46,0.1)] backdrop-blur-md xl:mt-5">
          {WAVE_BARS.map((bar, idx) => (
            <span
              key={idx}
              className="za-wave-bar h-4 w-[3.5px] rounded-full"
              style={{
                backgroundColor: bar.color,
                animationDelay: bar.delay,
                animationDuration: bar.duration,
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
