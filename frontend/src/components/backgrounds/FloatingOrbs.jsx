/**
 * Soft drifting Sabha tonal orbs creating subtle studio depth behind the centered auth card.
 */
export function FloatingOrbs() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden"
      style={{ pointerEvents: 'none' }}
    >
      <div className="za-orb-a absolute right-[10%] top-[14%] h-56 w-56 rounded-full bg-[#D9B15F]/18 blur-3xl sm:h-72 sm:w-72" />
      <div className="za-orb-b absolute bottom-[12%] left-[8%] h-52 w-52 rounded-full bg-[#7FA697]/20 blur-3xl sm:h-68 sm:w-68" />
      <div className="za-orb-c absolute left-[18%] top-[18%] h-44 w-44 rounded-full bg-[#D85A43]/14 blur-3xl sm:h-60 sm:w-60" />
    </div>
  );
}
