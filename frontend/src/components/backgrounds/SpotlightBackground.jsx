import { useEffect, useRef } from 'react';

/**
 * Subtle Apple studio white highlight following the cursor on desktop fine pointers.
 */
export function SpotlightBackground() {
  const spotRef = useRef(null);

  useEffect(() => {
    const el = spotRef.current;
    if (!el || typeof window === 'undefined' || !window.matchMedia) {
      return undefined;
    }

    const motionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const fineMq = window.matchMedia('(hover: hover) and (pointer: fine)');

    let rafId = null;
    let targetX = window.innerWidth * 0.55;
    let targetY = window.innerHeight * 0.4;
    let currentX = targetX;
    let currentY = targetY;

    const isAllowed = () => !motionMq.matches && fineMq.matches && !document.hidden;

    const paint = (x, y) => {
      el.style.background = `radial-gradient(480px circle at ${Math.round(x)}px ${Math.round(
        y
      )}px, rgba(255, 255, 255, 0.65), transparent 70%)`;
    };

    const tick = () => {
      rafId = null;
      if (!isAllowed()) {
        return;
      }
      currentX += (targetX - currentX) * 0.14;
      currentY += (targetY - currentY) * 0.14;
      paint(currentX, currentY);
      if (Math.abs(targetX - currentX) > 0.6 || Math.abs(targetY - currentY) > 0.6) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onMouseMove = (e) => {
      if (!isAllowed()) {
        return;
      }
      targetX = e.clientX;
      targetY = e.clientY;
      if (rafId === null) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const syncStatic = () => {
      if (!isAllowed()) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        el.style.background = 'none';
      } else {
        paint(currentX, currentY);
      }
    };

    syncStatic();
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    motionMq.addEventListener('change', syncStatic);
    fineMq.addEventListener('change', syncStatic);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('mousemove', onMouseMove);
      motionMq.removeEventListener('change', syncStatic);
      fineMq.removeEventListener('change', syncStatic);
    };
  }, []);

  return (
    <div
      ref={spotRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0"
      style={{ pointerEvents: 'none' }}
    />
  );
}
