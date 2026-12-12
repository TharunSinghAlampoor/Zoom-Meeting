import { useEffect, useRef, useState } from 'react';
import { DragHandleIcon, PauseIcon, PencilIcon } from './CallIcons';

/**
 * Draggable Zoom-style floating toolbar displayed when sharing screen.
 */
export function FloatingShareBar({
  isPaused = false,
  isAnnotating = false,
  onStopShare,
  onTogglePause,
  onToggleAnnotate,
}) {
  const barRef = useRef(null);
  const dragStateRef = useRef(null);
  const [pos, setPos] = useState(null); // null => top-center default

  useEffect(() => {
    const onPointerMove = (e) => {
      const drag = dragStateRef.current;
      if (!drag || !barRef.current) {
        return;
      }
      const rect = barRef.current.getBoundingClientRect();
      const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
      const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
      const nextX = Math.min(maxLeft, Math.max(8, e.clientX - drag.offsetX));
      const nextY = Math.min(maxTop, Math.max(8, e.clientY - drag.offsetY));
      setPos({ x: nextX, y: nextY });
    };

    const onPointerUp = () => {
      dragStateRef.current = null;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const handlePointerDown = (e) => {
    if (e.target.closest('button')) {
      return;
    }
    const rect = barRef.current?.getBoundingClientRect();
    if (!rect) {
      return;
    }
    dragStateRef.current = {
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
    };
  };

  const positionStyle = pos
    ? { left: `${pos.x}px`, top: `${pos.y}px`, transform: 'none' }
    : { left: '50%', top: '60px', transform: 'translateX(-50%)' };

  return (
    <div
      ref={barRef}
      role="region"
      aria-label="Screen sharing controls"
      onPointerDown={handlePointerDown}
      style={positionStyle}
      className="zm-share-bar"
    >
      <DragHandleIcon className="h-4 w-4 shrink-0 opacity-80" />
      <span className="whitespace-nowrap text-xs font-semibold sm:text-sm">
        {isPaused ? 'Screen share paused' : 'You are sharing your screen'}
      </span>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onStopShare}
          className="rounded px-2.5 py-1 text-xs font-semibold text-white transition"
          style={{ backgroundColor: 'var(--danger-hover)' }}
        >
          Stop Share
        </button>

        <button
          type="button"
          onClick={onTogglePause}
          aria-pressed={isPaused}
          aria-label={isPaused ? 'Resume screen share' : 'Pause screen share'}
          className="inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-black/25"
          style={{ backgroundColor: 'rgba(0, 0, 0, 0.25)' }}
        >
          <PauseIcon paused={isPaused} className="h-3.5 w-3.5" />
          <span>{isPaused ? 'Resume' : 'Pause'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleAnnotate}
          aria-pressed={isAnnotating}
          aria-label={isAnnotating ? 'Stop annotating screen' : 'Annotate shared screen'}
          className="inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-black/25"
          style={{
            backgroundColor: isAnnotating ? '#1A1A1A' : 'rgba(0, 0, 0, 0.25)',
          }}
        >
          <PencilIcon className="h-3.5 w-3.5" />
          <span>Annotate</span>
        </button>
      </div>
    </div>
  );
}
