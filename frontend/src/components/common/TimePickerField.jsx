import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock } from 'lucide-react';

const HOURS_12 = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTE_STEPS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

function parse24Time(timeStr = '09:00') {
  const match = /^(\d{1,2}):(\d{2})$/.exec((timeStr || '').trim());
  const rawHour = match ? Math.min(23, Math.max(0, Number(match[1]))) : 9;
  const rawMinute = match ? Math.min(59, Math.max(0, Number(match[2]))) : 0;
  const period = rawHour >= 12 ? 'PM' : 'AM';
  const hour12 = rawHour % 12 === 0 ? 12 : rawHour % 12;
  return { hour24: rawHour, hour12, minute: rawMinute, period };
}

function format12HourDisplay(timeStr) {
  if (!timeStr) {
    return 'Select time';
  }
  const { hour12, minute, period } = parse24Time(timeStr);
  return `${String(hour12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${period}`;
}

function to24TimeString(hour12, minute, period) {
  let h = hour12 % 12;
  if (period === 'PM') {
    h += 12;
  }
  return `${String(h).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/**
 * Custom Zoom-styled Time Selector replacing OS-native <input type="time"> popups.
 * Preserves id and 24h value ("HH:mm") contracts, highlighting past slots on minTime.
 */
export function TimePickerField({
  id,
  value = '09:00',
  minTime,
  onChange,
  ariaLabel = 'Select time',
  className = '',
}) {
  const [open, setOpen] = useState(false);
  const [popoverCoords, setPopoverCoords] = useState({ top: 0, left: 0 });
  const rootRef = useRef(null);
  const triggerRef = useRef(null);

  const parsed = useMemo(() => parse24Time(value), [value]);

  useEffect(() => {
    if (open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const popHeight = 305;
      const popWidth = 272;
      const spaceBelow = window.innerHeight - rect.bottom;
      const top = spaceBelow >= popHeight
        ? rect.bottom + 6
        : Math.max(8, rect.top - popHeight - 6);
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - popWidth - 8);
      setPopoverCoords({ top, left });
    }
  }, [open]);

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

  const applySelection = (nextHour12, nextMinute, nextPeriod, shouldClose = false) => {
    const nextValue = to24TimeString(nextHour12, nextMinute, nextPeriod);
    onChange?.(nextValue);
    if (shouldClose) {
      setOpen(false);
    }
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
        <span className="truncate tabular-nums">{format12HourDisplay(value)}</span>
        <Clock className="h-4 w-4 shrink-0 text-[#0B5CFF]" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Choose time"
          style={{ top: `${popoverCoords.top}px`, left: `${popoverCoords.left}px` }}
          className="fixed z-[80] w-[272px] rounded-2xl border border-[#E5E7EB] bg-white p-3.5 shadow-2xl"
        >
          <div className="mb-2.5 flex items-center justify-between border-b border-[#E5E7EB] pb-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#6B7280]">
              Select Time
            </span>
            <div className="inline-flex rounded-lg bg-[#F2F3F5] p-0.5">
              {['AM', 'PM'].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => applySelection(parsed.hour12, parsed.minute, p, false)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    parsed.period === p
                      ? 'bg-[#0B5CFF] text-white shadow-sm'
                      : 'text-[#6B7280] hover:text-[#111827]'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                Hour
              </p>
              <div className="grid max-h-44 grid-cols-3 gap-1 overflow-y-auto pr-0.5">
                {HOURS_12.map((hr) => {
                  const candidateVal = to24TimeString(hr, parsed.minute, parsed.period);
                  const active = parsed.hour12 === hr;
                  const muted = Boolean(minTime && candidateVal < minTime);
                  return (
                    <button
                      key={hr}
                      type="button"
                      onClick={() => applySelection(hr, parsed.minute, parsed.period, false)}
                      className={`flex h-8 items-center justify-center rounded-lg text-xs font-semibold tabular-nums transition ${
                        active
                          ? 'bg-[#0B5CFF] text-white'
                          : muted
                            ? 'text-[#9CA3AF] hover:bg-[#F7F8FA]'
                            : 'text-[#111827] hover:bg-[#E6F0FF] hover:text-[#0B5CFF]'
                      }`}
                    >
                      {String(hr).padStart(2, '0')}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                Minute
              </p>
              <div className="grid max-h-44 grid-cols-3 gap-1 overflow-y-auto pr-0.5">
                {MINUTE_STEPS.map((minStep) => {
                  const candidateVal = to24TimeString(parsed.hour12, minStep, parsed.period);
                  const active = parsed.minute === minStep;
                  const muted = Boolean(minTime && candidateVal < minTime);
                  return (
                    <button
                      key={minStep}
                      type="button"
                      onClick={() => applySelection(parsed.hour12, minStep, parsed.period, false)}
                      className={`flex h-8 items-center justify-center rounded-lg text-xs font-semibold tabular-nums transition ${
                        active
                          ? 'bg-[#0B5CFF] text-white'
                          : muted
                            ? 'text-[#9CA3AF] hover:bg-[#F7F8FA]'
                            : 'text-[#111827] hover:bg-[#E6F0FF] hover:text-[#0B5CFF]'
                      }`}
                    >
                      {String(minStep).padStart(2, '0')}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-[#E5E7EB] pt-2.5 text-xs">
            <span className="font-semibold tabular-nums text-[#0B5CFF]">
              {format12HourDisplay(value)}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg bg-[#0B5CFF] px-3 py-1 font-semibold text-white hover:bg-[#094ED4]"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
