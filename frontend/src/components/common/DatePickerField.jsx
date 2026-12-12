import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';

function toDayString(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseDayString(dayStr) {
  if (!dayStr || !/^\d{4}-\d{2}-\d{2}$/.test(dayStr)) {
    return null;
  }
  const [y, m, d] = dayStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function formatReadableDate(dayStr) {
  const parsed = parseDayString(dayStr);
  if (!parsed) {
    return 'Select date';
  }
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(parsed);
}

function buildCalendarGrid(year, month) {
  const firstDay = new Date(year, month, 1);
  const startWeekday = firstDay.getDay();
  const gridStart = new Date(year, month, 1 - startWeekday);
  const cells = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    cells.push(d);
  }
  return cells;
}

/**
 * Custom Zoom-styled Calendar Date Picker replacing OS-native <input type="date"> popups.
 * Preserves id and value (YYYY-MM-DD) contracts while blocking past dates cleanly.
 */
export function DatePickerField({
  id,
  value = '',
  min,
  onChange,
  ariaLabel = 'Select date',
  className = '',
}) {
  const todayStr = useMemo(() => toDayString(new Date()), []);
  const effectiveMin = min || todayStr;
  const selectedDateObj = useMemo(() => parseDayString(value) || new Date(), [value]);

  const [open, setOpen] = useState(false);
  const [popoverCoords, setPopoverCoords] = useState({ top: 0, left: 0 });
  const [viewedMonth, setViewedMonth] = useState(
    () => new Date(selectedDateObj.getFullYear(), selectedDateObj.getMonth(), 1)
  );
  const rootRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (open) {
      const target = parseDayString(value) || new Date();
      setViewedMonth(new Date(target.getFullYear(), target.getMonth(), 1));
      if (triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        const popHeight = 340;
        const popWidth = 288;
        const spaceBelow = window.innerHeight - rect.bottom;
        const top = spaceBelow >= popHeight
          ? rect.bottom + 6
          : Math.max(8, rect.top - popHeight - 6);
        const left = Math.min(Math.max(8, rect.left), window.innerWidth - popWidth - 8);
        setPopoverCoords({ top, left });
      }
    }
  }, [open, value]);

  useEffect(() => {
    if (!open) return undefined;
    const onOutside = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const monthLabel = useMemo(
    () =>
      new Intl.DateTimeFormat('en-US', {
        month: 'long',
        year: 'numeric',
      }).format(viewedMonth),
    [viewedMonth]
  );

  const cells = useMemo(
    () => buildCalendarGrid(viewedMonth.getFullYear(), viewedMonth.getMonth()),
    [viewedMonth]
  );

  const selectDay = (cellDate) => {
    const nextStr = toDayString(cellDate);
    if (effectiveMin && nextStr < effectiveMin) {
      return;
    }
    onChange?.(nextStr);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        data-value={value}
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="mt-1 flex h-11 w-full items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-white px-3 text-left text-sm font-medium text-[#111827] transition hover:border-[#2D8CFF] focus:border-[#0B5CFF] focus:outline-none"
      >
        <span className="truncate tabular-nums">{formatReadableDate(value)}</span>
        <CalendarIcon className="h-4 w-4 shrink-0 text-[#0B5CFF]" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Choose date"
          style={{ top: `${popoverCoords.top}px`, left: `${popoverCoords.left}px` }}
          className="fixed z-[80] w-[288px] rounded-2xl border border-[#E5E7EB] bg-white p-3.5 shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2 pb-2.5">
            <span className="text-sm font-semibold text-[#111827]">{monthLabel}</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous calendar month"
                onClick={() =>
                  setViewedMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))
                }
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#F2F3F5] hover:text-[#111827]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Next calendar month"
                onClick={() =>
                  setViewedMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))
                }
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#F2F3F5] hover:text-[#111827]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 text-center text-[11px] font-semibold text-[#6B7280]">
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((w) => (
              <span key={w} className="py-1">
                {w}
              </span>
            ))}
          </div>

          <div className="mt-1 grid grid-cols-7 gap-y-1 text-center">
            {cells.map((cell) => {
              const key = toDayString(cell);
              const inMonth = cell.getMonth() === viewedMonth.getMonth();
              const isSelected = key === value;
              const isToday = key === todayStr;
              const isDisabled = Boolean(effectiveMin && key < effectiveMin);

              return (
                <button
                  key={key}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => selectDay(cell)}
                  aria-label={cell.toDateString()}
                  aria-pressed={isSelected}
                  className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full text-xs font-medium transition ${
                    isSelected
                      ? 'bg-[#0B5CFF] font-semibold text-white shadow-sm'
                      : isDisabled
                        ? 'cursor-not-allowed text-[#D1D5DB] opacity-55'
                        : isToday
                          ? 'border border-[#0B5CFF] bg-[#E6F0FF] font-semibold text-[#0B5CFF] hover:bg-[#DBEAFE]'
                          : inMonth
                            ? 'text-[#111827] hover:bg-[#F2F3F5]'
                            : 'text-[#9CA3AF] hover:bg-[#F7F8FA]'
                  }`}
                >
                  {cell.getDate()}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-[#E5E7EB] pt-2.5 text-xs">
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const nowStr = toDayString(now);
                onChange?.(effectiveMin && nowStr < effectiveMin ? effectiveMin : nowStr);
                setOpen(false);
              }}
              className="rounded-lg px-2.5 py-1.5 font-semibold text-[#0B5CFF] hover:bg-[#E6F0FF]"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg px-2.5 py-1.5 font-medium text-[#6B7280] hover:bg-[#F2F3F5]"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
