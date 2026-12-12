import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calendar,
  Copy,
  Film,
  Maximize2,
  Minimize2,
  RefreshCw,
  Share2,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import { getEvents } from '../../api/calendar';
import { extractApiError } from '../../api/errors';
import { getMyMeetings, getMyRecordings, openMeetingInNewTab } from '../../api/meetings';
import { useToast } from '../../context/ToastContext';
import {
  buildMeetingInvitationText,
  copyTextSafely,
  shareMeetingWithFallback,
} from '../../utils/meetingShare';

function formatShortTime(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

/**
 * Real-data Workspace Summary panel backed by GET /api/calendar/events,
 * GET /api/meetings/mine, and GET /api/recordings/mine (no fake AI chat stubs).
 */
export function AiCompanionPanel({ open, onClose }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [events, setEvents] = useState([]);
  const [meetings, setMeetings] = useState([]);
  const [recordings, setRecordings] = useState([]);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const endOfWeek = new Date(startOfDay);
      endOfWeek.setDate(endOfWeek.getDate() + 7);
      endOfWeek.setHours(23, 59, 59, 999);

      const [evList, mtgPage, recList] = await Promise.all([
        getEvents(startOfDay.toISOString(), endOfWeek.toISOString()),
        getMyMeetings({ page: 0, size: 5 }),
        getMyRecordings(),
      ]);
      setEvents(Array.isArray(evList) ? evList : []);
      setMeetings(Array.isArray(mtgPage?.content) ? mtgPage.content : []);
      setRecordings(Array.isArray(recList) ? recList : []);
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to load workspace summary.'));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (open) {
      loadSummary();
    }
  }, [open, loadSummary]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const handleEsc = (event) => {
      if (event.key === 'Escape') {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <aside
      aria-label="Workspace summary panel"
      className={`fixed inset-0 z-50 flex flex-col border-l border-[#E5E7EB] bg-white text-[#111827] md:inset-y-0 md:left-auto md:top-14 md:bottom-0 md:z-40 md:w-[340px] md:shadow-2xl lg:relative lg:top-0 lg:z-20 lg:shrink-0 lg:shadow-none ${
        expanded ? 'lg:w-[440px]' : 'lg:w-[360px]'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#E5E7EB] px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0B5CFF] text-white">
            <Sparkles className="h-4 w-4" />
          </div>
          <span className="text-[15px] font-semibold tracking-tight text-[#111827]">
            Workspace Summary
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={loadSummary}
            disabled={loading}
            aria-label="Refresh summary"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#6B7280] transition hover:bg-[#F2F3F5] hover:text-[#111827]"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-label={expanded ? 'Collapse summary width' : 'Expand summary width'}
            className="hidden h-9 w-9 items-center justify-center rounded-lg text-[#6B7280] transition hover:bg-[#F2F3F5] hover:text-[#111827] lg:flex"
          >
            {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close workspace summary"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-[#6B7280] transition hover:bg-[#F2F3F5] hover:text-[#111827]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Live API Summary Sections */}
      <div
        className="flex-1 space-y-5 overflow-y-auto p-4"
        style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))' }}
      >
        {/* Upcoming Calendar Events (7 days) */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#6B7280]">
              <Calendar className="h-3.5 w-3.5 text-[#0B5CFF]" />
              <span>Upcoming Events ({events.length})</span>
            </h2>
            <button
              type="button"
              onClick={() => navigate('/meetings')}
              className="text-xs font-medium text-[#0B5CFF] hover:underline"
            >
              View all
            </button>
          </div>
          {loading ? (
            <div className="h-14 animate-pulse rounded-xl bg-[#F2F3F5]" />
          ) : events.length === 0 ? (
            <p className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-3.5 text-[13px] text-[#6B7280]">
              No calendar events in the next 7 days.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {events.slice(0, 4).map((ev) => {
                const linkedMeeting = meetings.find((m) => m.meetingCode === ev.meetingCode);
                const isEndedOrPast =
                  linkedMeeting?.status === 'ENDED' ||
                  (ev.endTime ? new Date(ev.endTime) < new Date() : false);
                return (
                  <li
                    key={ev.id}
                    className="flex items-center justify-between gap-2.5 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3.5 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-semibold text-[#111827]">{ev.title}</p>
                      <p className="mt-0.5 text-xs font-medium text-[#6B7280]">
                        {formatShortTime(ev.startTime)}
                      </p>
                    </div>
                    {ev.meetingCode && !isEndedOrPast && (
                      <button
                        type="button"
                        onClick={() => openMeetingInNewTab(ev.meetingCode, navigate)}
                        className="shrink-0 rounded-lg bg-[#0B5CFF] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#094ED4]"
                      >
                        Join
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Recent Meetings */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#6B7280]">
              <Video className="h-3.5 w-3.5 text-[#F26D21]" />
              <span>My Meetings ({meetings.length})</span>
            </h2>
          </div>
          {loading ? (
            <div className="h-14 animate-pulse rounded-xl bg-[#F2F3F5]" />
          ) : meetings.length === 0 ? (
            <p className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-3.5 text-[13px] text-[#6B7280]">
              No meetings found for your account.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {meetings.slice(0, 4).map((m) => (
                <li
                  key={m.id}
                  className="flex items-center justify-between gap-2.5 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3.5 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-semibold text-[#111827]">{m.title}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#6B7280]">
                      <span className="font-medium tracking-wide tabular-nums text-[#374151]">
                        {m.meetingCode}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          m.status === 'ACTIVE'
                            ? 'bg-emerald-100 text-emerald-700'
                            : m.status === 'ENDED'
                              ? 'bg-[#ECEEF1] text-[#6B7280]'
                              : 'bg-[#E6F0FF] text-[#0B5CFF]'
                        }`}
                      >
                        {m.status}
                      </span>
                    </div>
                  </div>
                  {m.status !== 'ENDED' && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyTextSafely(buildMeetingInvitationText(m));
                          if (ok) {
                            toast.success(`Copied details for ${m.meetingCode}`);
                          } else {
                            toast.error('Unable to copy meeting details.');
                          }
                        }}
                        title="Copy meeting details"
                        aria-label={`Copy meeting details for ${m.title}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#374151] transition hover:bg-[#F2F3F5]"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => shareMeetingWithFallback(m, toast)}
                        title="Share meeting details"
                        aria-label={`Share ${m.title}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#374151] transition hover:border-[#0B5CFF] hover:text-[#0B5CFF]"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openMeetingInNewTab(m.meetingCode, navigate)}
                        className="shrink-0 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B5CFF] transition hover:bg-[#E6F0FF]"
                      >
                        Join
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Cloud/Local Recordings */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#6B7280]">
              <Film className="h-3.5 w-3.5 text-[#0B5CFF]" />
              <span>Recordings ({recordings.length})</span>
            </h2>
            {recordings.length > 0 && (
              <button
                type="button"
                onClick={() => navigate('/home?recordings=1')}
                className="text-xs font-semibold text-[#0B5CFF] hover:underline"
              >
                Open player
              </button>
            )}
          </div>
          {loading ? (
            <div className="h-12 animate-pulse rounded-xl bg-[#F2F3F5]" />
          ) : (
            <p className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-3.5 text-[13px] text-[#6B7280]">
              {recordings.length === 0
                ? 'No recordings saved yet.'
                : `${recordings.length} recording${recordings.length === 1 ? '' : 's'} available on your account.`}
            </p>
          )}
        </section>
      </div>
    </aside>
  );
}
