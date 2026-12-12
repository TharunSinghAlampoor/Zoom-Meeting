import { useEffect, useRef, useState } from 'react';
import { CloseXIcon } from './CallIcons';

/**
 * Responsive Zoom side panel:
 * - Mobile (<= 768px): 70vh bottom sheet with drag handle, swipe-down to close,
 *   and double-tap header/handle to expand fullscreen (100dvh).
 * - Tablet (769px-1024px): slide-over 384px drawer from right with backdrop tap-to-close.
 * - Desktop (>= 1025px): docked 384px right panel.
 */
export function SidePanel({
  title,
  ariaLabel,
  onClose,
  closeLabel = 'Close panel',
  children,
}) {
  const [sheetFullscreen, setSheetFullscreen] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const touchStartYRef = useRef(null);
  const lastTapRef = useRef(0);

  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const handleTouchStart = (e) => {
    if (e.touches?.[0]) {
      touchStartYRef.current = e.touches[0].clientY;
    }
  };

  const handleTouchMove = (e) => {
    if (touchStartYRef.current == null || !e.touches?.[0]) {
      return;
    }
    const delta = e.touches[0].clientY - touchStartYRef.current;
    if (delta > 0) {
      setDragOffsetY(Math.min(delta, 240));
    }
  };

  const handleTouchEnd = () => {
    if (dragOffsetY > 68) {
      setDragOffsetY(0);
      touchStartYRef.current = null;
      onClose?.();
      return;
    }
    setDragOffsetY(0);
    touchStartYRef.current = null;
  };

  const handleHeaderTap = (e) => {
    if (e.type === 'touchend') {
      const now = Date.now();
      if (now - lastTapRef.current < 320) {
        setSheetFullscreen((f) => !f);
        lastTapRef.current = 0;
        return;
      }
      lastTapRef.current = now;
    }
  };

  return (
    <>
      <div
        className="zm-tablet-backdrop"
        aria-hidden="true"
        onClick={onClose}
      />

      <aside
        role="region"
        aria-label={ariaLabel || title}
        className={`zm-side-panel ${sheetFullscreen ? 'is-fullscreen' : ''}`}
        style={dragOffsetY > 0 ? { transform: `translateY(${dragOffsetY}px)` } : undefined}
      >
        {/* Mobile Bottom Sheet Drag Handle (Swipe down closes; double-tap toggles fullscreen) */}
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={(e) => {
            handleTouchEnd();
            handleHeaderTap(e);
          }}
          onDoubleClick={() => setSheetFullscreen((f) => !f)}
          title="Drag down to close or double-tap for fullscreen"
          className="flex shrink-0 cursor-grab flex-col items-center pt-2 pb-1 md:hidden"
        >
          <div
            className="h-1 w-10 rounded-full"
            style={{ backgroundColor: 'var(--border)' }}
            aria-hidden="true"
          />
        </div>

        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={(e) => {
            handleTouchEnd();
            handleHeaderTap(e);
          }}
          onDoubleClick={() => setSheetFullscreen((f) => !f)}
          className="flex shrink-0 items-center justify-between border-b px-4 py-3 lg:border-t"
          style={{ borderColor: 'var(--border)' }}
        >
          <h2 className="text-[15.5px] font-bold" style={{ color: 'var(--fg-primary)' }}>
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            title={closeLabel}
            aria-label={closeLabel}
            className="flex h-7 w-7 items-center justify-center rounded transition hover:bg-[#2D2D2D]"
            style={{ color: 'var(--fg-secondary)' }}
          >
            <CloseXIcon className="h-4 w-4" />
          </button>
        </div>

        {children}
      </aside>
    </>
  );
}
