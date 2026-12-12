import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Film,
  MoreHorizontal,
  Play,
  Plus,
  Share2,
  Trash2,
  Umbrella,
  Video,
} from 'lucide-react';
import { buildGoogleCalendarUrl, getEvents } from '../api/calendar';
import { extractApiError } from '../api/errors';
import {
  createMeeting,
  deleteRecording,
  getMyRecordings,
  getRecordingPresignedUrl,
  openMeetingInNewTab,
  resolveRecordingMediaUrl,
  stopRecording,
} from '../api/meetings';
import { EmptyState } from '../components/common/EmptyState';
import { Modal } from '../components/common/Modal';
import { InviteModal } from '../components/InviteModal';
import { ShareMeetingModal } from '../components/ShareMeetingModal';
import { VideoJsPlayer } from '../components/VideoJsPlayer';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../hooks/useAuth';
import { buildMeetingInvitationText, copyTextSafely } from '../utils/meetingShare';

function formatClock(date) {
  return new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

function formatFullDate(date) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

function formatShortDayHeader(date) {
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const datePart = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(date);
  return isToday ? `Today, ${datePart}` : new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

function formatEventTime(iso) {
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(iso));
}

function parseMeetingCode(input) {
  const trimmed = String(input || '').trim();
  if (!trimmed) return '';
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const url = new URL(trimmed);
      const parts = url.pathname.split('/').filter(Boolean);
      const meetingIndex = parts.indexOf('meeting');
      if (meetingIndex !== -1 && parts[meetingIndex + 1]) {
        return parts[meetingIndex + 1];
      }
      return parts[parts.length - 1] || trimmed;
    }
  } catch {
    // Fall back to direct string parsing.
  }
  return trimmed;
}

const isExternalCloudUrl = (url) =>
  typeof url === 'string' &&
  (url.startsWith('https://') || url.startsWith('http://')) &&
  !url.includes('/api/recordings/');

export function HomePage() {
  const { user, preferences, updatePreferences } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();

  const [now, setNow] = useState(() => new Date());
  const [selectedDay, setSelectedDay] = useState(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });

  const [events, setEvents] = useState([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [eventsError, setEventsError] = useState('');
  const [startingInstant, setStartingInstant] = useState(false);

  const [scheduleMenuOpen, setScheduleMenuOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinError, setJoinError] = useState('');

  const [recordingsOpen, setRecordingsOpen] = useState(false);
  const [recordings, setRecordings] = useState([]);
  const [loadingRecordings, setLoadingRecordings] = useState(false);
  const [activePlayback, setActivePlayback] = useState(null);
  const [playerTheaterMode, setPlayerTheaterMode] = useState(false);
  const [shareTarget, setShareTarget] = useState(null);
  const [inviteTarget, setInviteTarget] = useState(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const loadDaySchedule = useCallback(async () => {
    setLoadingEvents(true);
    setEventsError('');
    try {
      const start = new Date(selectedDay);
      start.setHours(0, 0, 0, 0);
      const end = new Date(selectedDay);
      end.setHours(23, 59, 59, 999);
      const list = await getEvents(start.toISOString(), end.toISOString());
      setEvents(list);
    } catch (err) {
      const msg = extractApiError(err, 'Failed to load daily schedule.');
      setEventsError(msg);
      toast.error(msg);
    } finally {
      setLoadingEvents(false);
    }
  }, [selectedDay, toast]);

  useEffect(() => {
    loadDaySchedule();
  }, [loadDaySchedule]);

  useEffect(() => {
    if (searchParams.get('recordings') === '1') {
      setSearchParams({}, { replace: true });
      handleOpenRecordings();
    }
  }, [searchParams, setSearchParams]);

  const handleInstantMeeting = async () => {
    if (startingInstant) return;
    setStartingInstant(true);
    try {
      const ownerName = user?.fullName || user?.name || 'Instant Meeting';
      const meeting = await createMeeting({
        title: `${ownerName}'s Instant Meeting`,
        waitingRoomEnabled: false,
        durationMinutes: 60,
        autoGeneratePasscode: true,
      });
      if (meeting?.hostPasscode) {
        toast.success(`Meeting ready · Passcode: ${meeting.hostPasscode}`, { duration: 7000 });
      }
      setShareTarget(meeting);
      openMeetingInNewTab(meeting.meetingCode, navigate);
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to start instant meeting.'));
    } finally {
      setStartingInstant(false);
    }
  };

  const handleJoinSubmit = (e) => {
    e.preventDefault();
    const code = parseMeetingCode(joinCodeInput);
    if (!code) {
      setJoinError('Please enter a valid meeting ID or link.');
      return;
    }
    setJoinError('');
    setJoinOpen(false);
    openMeetingInNewTab(code, navigate);
  };

  const handleOpenRecordings = async () => {
    setRecordingsOpen(true);
    setLoadingRecordings(true);
    try {
      const list = await getMyRecordings();
      setRecordings(Array.isArray(list) ? list : []);
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to load recordings.'));
    } finally {
      setLoadingRecordings(false);
    }
  };

  const handlePlayRecording = async (rec) => {
    if (!rec?.id) return;
    if (rec?.status === 'RECORDING') {
      toast.info('Recording is still in progress. Stop the recording first to watch it.');
      return;
    }
    if (rec?.status === 'PROCESSING') {
      toast.info('Recording is still finalizing. Please try again in a moment.');
      return;
    }
    if (rec?.status === 'FAILED') {
      toast.error('This recording failed to process and has no playable media.');
      return;
    }
    const hasFile =
      isExternalCloudUrl(rec?.fileUrl) ||
      Boolean(rec?.storageKey) ||
      Number(rec?.fileSizeBytes) > 0 ||
      Number(rec?.sizeBytes) > 0;
    if (!hasFile) {
      toast.error('No audio or video stream was saved for this recording.');
      return;
    }
    try {
      const res = await getRecordingPresignedUrl(rec.id, { download: false });
      const resolvedUrl = resolveRecordingMediaUrl(res?.url);
      if (!resolvedUrl) {
        toast.error('Unable to resolve a safe playback URL for this recording.');
        return;
      }
      setActivePlayback({
        recordingId: rec.id,
        title: rec.title || `Recording ${rec.meetingCode || rec.id}`,
        url: resolvedUrl,
        mimeType: res?.mimeType || rec.mimeType || (resolvedUrl.includes('.mp4') ? 'video/mp4' : 'video/webm'),
        subtitleVtt: rec.subtitleVtt || '',
        durationSeconds: rec.durationSeconds || 0,
      });
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to load recording stream.'));
    }
  };

  const handleRefreshPlaybackSource = useCallback(async (recordingId) => {
    if (!recordingId) return '';
    try {
      const res = await getRecordingPresignedUrl(recordingId, { download: false });
      const refreshedUrl = resolveRecordingMediaUrl(res?.url);
      if (refreshedUrl) {
        setActivePlayback((curr) =>
          curr && curr.recordingId === recordingId
            ? {
                ...curr,
                url: refreshedUrl,
                mimeType: res?.mimeType || curr.mimeType,
              }
            : curr
        );
      }
      return refreshedUrl;
    } catch {
      return '';
    }
  }, []);

  const handleStopInProgressRecording = async (rec) => {
    if (!rec?.meetingCode) return;
    try {
      await stopRecording(rec.meetingCode, null);
      toast.success('Recording stopped');
      const list = await getMyRecordings();
      setRecordings(Array.isArray(list) ? list : []);
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to stop in-progress recording.'));
    }
  };

  const handleDownloadRecording = async (rec) => {
    if (!rec?.id) return;
    try {
      const res = await getRecordingPresignedUrl(rec.id, { download: true });
      const targetUrl = resolveRecordingMediaUrl(res?.url);
      if (!targetUrl) {
        toast.error('Recording download link is unavailable.');
        return;
      }
      const link = document.createElement('a');
      link.href = targetUrl;
      if (isExternalCloudUrl(targetUrl)) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      } else {
        const isMp4 = (res?.mimeType || rec?.mimeType || '').includes('mp4') || targetUrl.includes('.mp4');
        link.download = `sabha-meeting-${rec.meetingCode || rec.id}.${isMp4 ? 'mp4' : 'webm'}`;
      }
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to download recording.'));
    }
  };

  const shiftDay = (delta) => {
    setSelectedDay((prev) => {
      const next = new Date(prev);
      next.setDate(next.getDate() + delta);
      return next;
    });
  };

  return (
    <div className="mx-auto flex w-full max-w-[1320px] flex-col items-center px-4 py-6 sm:px-6 sm:py-8 lg:px-10 lg:py-10">
      {/* Live Clock Header */}
      <div className="text-center">
        <div
          aria-live="off"
          className="text-4xl font-semibold tracking-tight text-[#111827] sm:text-5xl"
        >
          {formatClock(now)}
        </div>
        <p className="mt-2 text-sm font-medium text-[#6B7280] sm:text-base">
          {formatFullDate(now)}
        </p>
      </div>

      {/* Quick Actions Row: compact 4-across row on mobile, centered row >=sm */}
      <section
        aria-label="Quick actions"
        className="mt-6 grid w-full max-w-[356px] grid-cols-4 gap-2 sm:mt-8 sm:flex sm:max-w-[760px] sm:flex-wrap sm:items-start sm:justify-center sm:gap-8"
      >
        <div className="flex flex-col items-center">
          <button
            type="button"
            disabled={startingInstant}
            onClick={handleInstantMeeting}
            aria-label="New meeting"
            className="relative flex h-14 w-14 min-h-[56px] items-center justify-center rounded-2xl bg-[#F26D21] text-white shadow-sm transition hover:bg-[#DC5F18] active:scale-[0.98] disabled:opacity-60 sm:h-[72px] sm:w-[72px]"
          >
            <Video className="h-6 w-6 sm:h-7 sm:w-7" />
            <ChevronDown className="absolute bottom-1 right-1 h-3 w-3 opacity-90 sm:bottom-1.5 sm:right-1.5 sm:h-3.5 sm:w-3.5" />
          </button>
          <span className="mt-1.5 whitespace-nowrap text-center text-[11px] font-medium leading-tight text-[#111827] sm:mt-2 sm:text-xs">
            {startingInstant ? 'Starting...' : 'New meeting'}
          </span>
        </div>

        <div className="flex flex-col items-center">
          <button
            type="button"
            onClick={() => {
              setJoinError('');
              setJoinCodeInput('');
              setJoinOpen(true);
            }}
            aria-label="Join"
            className="flex h-14 w-14 min-h-[56px] items-center justify-center rounded-2xl bg-[#0B5CFF] text-white shadow-sm transition hover:bg-[#094ED4] active:scale-[0.98] sm:h-[72px] sm:w-[72px]"
          >
            <Plus className="h-6 w-6 sm:h-7 sm:w-7" />
          </button>
          <span className="mt-1.5 whitespace-nowrap text-center text-[11px] font-medium leading-tight text-[#111827] sm:mt-2 sm:text-xs">
            Join
          </span>
        </div>

        <div className="flex flex-col items-center">
          <button
            type="button"
            onClick={() => navigate('/meetings?create=1')}
            aria-label="Schedule"
            className="flex h-14 w-14 min-h-[56px] items-center justify-center rounded-2xl bg-[#0B5CFF] text-white shadow-sm transition hover:bg-[#094ED4] active:scale-[0.98] sm:h-[72px] sm:w-[72px]"
          >
            <Calendar className="h-6 w-6 sm:h-7 sm:w-7" />
          </button>
          <span className="mt-1.5 whitespace-nowrap text-center text-[11px] font-medium leading-tight text-[#111827] sm:mt-2 sm:text-xs">
            Schedule
          </span>
        </div>

        <div className="flex flex-col items-center">
          <button
            type="button"
            onClick={() => navigate('/hub?type=NOTES')}
            aria-label="My Notes"
            className="flex h-14 w-14 min-h-[56px] items-center justify-center rounded-2xl bg-[#0B5CFF] text-white shadow-sm transition hover:bg-[#094ED4] active:scale-[0.98] sm:h-[72px] sm:w-[72px]"
          >
            <FileText className="h-6 w-6 sm:h-7 sm:w-7" />
          </button>
          <span className="mt-1.5 whitespace-nowrap text-center text-[11px] font-medium leading-tight text-[#111827] sm:mt-2 sm:text-xs">
            My Notes
          </span>
        </div>
      </section>

      {/* Today's Schedule Card */}
      <section
        aria-label="Daily schedule"
        className="mt-7 w-full max-w-4xl rounded-2xl border border-[#E5E7EB] bg-white shadow-sm sm:mt-10"
      >
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-4 py-3">
          <button
            type="button"
            onClick={() => navigate('/meetings?create=1')}
            aria-label="Add scheduled event"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-[#6B7280] transition hover:bg-[#F7F8FA] hover:text-[#111827]"
          >
            <Plus className="h-5 w-5" />
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => shiftDay(-1)}
              aria-label="Previous day"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#F7F8FA] hover:text-[#111827]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                setSelectedDay(today);
              }}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 py-1 text-sm font-semibold text-[#111827] hover:bg-[#F7F8FA]"
            >
              <span>{formatShortDayHeader(selectedDay)}</span>
              <ChevronDown className="h-4 w-4 text-[#6B7280]" />
            </button>
            <button
              type="button"
              onClick={() => shiftDay(1)}
              aria-label="Next day"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#F7F8FA] hover:text-[#111827]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setScheduleMenuOpen((prev) => !prev)}
              aria-label="Schedule options"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-[#6B7280] transition hover:bg-[#F7F8FA] hover:text-[#111827]"
            >
              <MoreHorizontal className="h-5 w-5" />
            </button>
            {scheduleMenuOpen && (
              <div className="absolute right-0 top-11 z-20 w-44 rounded-xl border border-[#E5E7EB] bg-white p-1.5 shadow-lg">
                <button
                  type="button"
                  onClick={() => {
                    setScheduleMenuOpen(false);
                    loadDaySchedule();
                  }}
                  className="w-full rounded-lg px-3 py-2 text-left text-xs font-medium text-[#111827] hover:bg-[#F7F8FA]"
                >
                  Refresh schedule
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScheduleMenuOpen(false);
                    navigate('/meetings');
                  }}
                  className="w-full rounded-lg px-3 py-2 text-left text-xs font-medium text-[#111827] hover:bg-[#F7F8FA]"
                >
                  Open full calendar
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="p-4 sm:p-6">
          {loadingEvents ? (
            <div className="space-y-3 py-4">
              <div className="h-14 animate-pulse rounded-xl bg-[#F2F3F5]" />
              <div className="h-14 animate-pulse rounded-xl bg-[#F2F3F5]" />
            </div>
          ) : eventsError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center text-sm text-red-700">
              <p>{eventsError}</p>
              <button
                type="button"
                onClick={loadDaySchedule}
                className="mt-2 font-semibold text-[#0B5CFF] hover:underline"
              >
                Retry
              </button>
            </div>
          ) : events.length === 0 ? (
            <EmptyState
              className="py-6"
              illustration={
                <div className="relative mx-auto flex h-24 w-32 items-center justify-center">
                  <svg
                    viewBox="0 0 160 110"
                    className="h-24 w-32"
                    aria-hidden="true"
                  >
                    <ellipse cx="80" cy="92" rx="64" ry="12" fill="#FEF3C7" />
                    <path
                      d="M16 92 Q48 80 80 92 Q112 104 144 92"
                      fill="none"
                      stroke="#93C5FD"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                    <circle cx="122" cy="24" r="11" fill="#FDE68A" />
                  </svg>
                  <div className="absolute inset-0 flex items-center justify-center pb-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E6F0FF] text-[#0B5CFF]">
                      <Umbrella className="h-7 w-7" />
                    </div>
                  </div>
                </div>
              }
              title="No meetings scheduled."
              subtitle="Your day is clear."
              secondaryAction={
                <button
                  type="button"
                  onClick={() => navigate('/meetings?create=1')}
                  className="min-h-[44px] rounded-lg px-3 py-2 text-sm font-medium text-[#0B5CFF] hover:bg-[#E6F0FF]"
                >
                  + Schedule a meeting
                </button>
              }
            />
          ) : (
            <ul className="space-y-3">
              {events.map((ev) => (
                <li
                  key={ev.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-4 py-3 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#111827]">{ev.title}</p>
                    <p className="mt-0.5 text-xs text-[#6B7280]">
                      {formatEventTime(ev.startTime)} &ndash; {formatEventTime(ev.endTime)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <a
                      href={buildGoogleCalendarUrl(ev)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#374151] transition hover:border-[#0B5CFF] hover:text-[#0B5CFF]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Google Cal</span>
                    </a>
                    {ev.meetingCode && (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await copyTextSafely(buildMeetingInvitationText(ev));
                            if (ok) {
                              toast.success(`Copied details for ${ev.meetingCode}`);
                            } else {
                              toast.error('Unable to copy meeting details.');
                            }
                          }}
                          title="Copy meeting details"
                          aria-label={`Copy details for ${ev.title}`}
                          className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs font-medium text-[#374151] transition hover:bg-[#F2F3F5]"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Copy</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShareTarget(ev)}
                          title="Share meeting"
                          aria-label={`Share ${ev.title}`}
                          className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs font-medium text-[#374151] transition hover:border-[#0B5CFF] hover:text-[#0B5CFF]"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Share</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openMeetingInNewTab(ev.meetingCode, navigate)}
                          className="min-h-[40px] shrink-0 rounded-lg bg-[#0B5CFF] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#094ED4]"
                        >
                          Join
                        </button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-center border-t border-[#E5E7EB] px-4 py-3">
          <button
            type="button"
            onClick={handleOpenRecordings}
            className="inline-flex min-h-[36px] items-center gap-1 text-sm font-medium text-[#0B5CFF] hover:underline"
          >
            <span>Open recordings</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </section>

      {/* Join Meeting Modal */}
      <Modal
        open={joinOpen}
        onClose={() => setJoinOpen(false)}
        title="Join a meeting"
        subtitle="Enter a meeting ID or paste a personal meeting link."
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setJoinOpen(false)}
              className="min-h-[44px] rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-sm font-medium text-[#374151] hover:bg-[#F7F8FA]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="home-join-form"
              className="min-h-[44px] rounded-lg bg-[#0B5CFF] px-4 py-2 text-sm font-semibold text-white hover:bg-[#094ED4]"
            >
              Join Meeting
            </button>
          </>
        }
      >
        <form id="home-join-form" onSubmit={handleJoinSubmit} className="space-y-3">
          <div>
            <label htmlFor="home-join-code" className="block text-sm font-medium text-[#111827]">
              Meeting ID or link
            </label>
            <input
              id="home-join-code"
              type="text"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value)}
              placeholder="e.g. 123-456-7890"
              className="mt-1.5 h-11 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
              autoFocus
            />
            {joinError && <p className="mt-1 text-xs text-red-600">{joinError}</p>}
          </div>
        </form>
      </Modal>

      {/* Recordings Modal (Real GET /api/recordings/mine & DELETE /api/recordings/{id}) */}
      <Modal
        open={recordingsOpen}
        onClose={() => {
          setRecordingsOpen(false);
          setActivePlayback(null);
          setPlayerTheaterMode(false);
        }}
        title="Meeting Recordings"
        subtitle="Cloud and local recordings owned or hosted by your account."
        size={activePlayback && playerTheaterMode ? 'xl' : 'lg'}
      >
        {loadingRecordings ? (
          <div className="space-y-2 py-4">
            <div className="h-14 animate-pulse rounded-xl bg-[#F2F3F5]" />
            <div className="h-14 animate-pulse rounded-xl bg-[#F2F3F5]" />
          </div>
        ) : recordings.length === 0 ? (
          <EmptyState
            illustration={
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F2F3F5] text-[#6B7280]">
                <Film className="h-7 w-7" />
              </div>
            }
            title="No recordings yet"
            subtitle="Recordings started inside meetings will appear here once processed."
          />
        ) : (
          <div className="space-y-4">
            {activePlayback && (
              <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-black p-2">
                <div className="mb-2 flex items-center justify-between px-2 text-xs text-white">
                  <span className="truncate font-medium">{activePlayback.title}</span>
                  <button
                    type="button"
                    onClick={() => setActivePlayback(null)}
                    className="rounded px-2 py-1 hover:bg-white/10"
                  >
                    Close Player
                  </button>
                </div>
                <VideoJsPlayer
                  key={activePlayback.recordingId}
                  src={activePlayback.url}
                  mimeType={activePlayback.mimeType}
                  title={activePlayback.title}
                  durationSeconds={activePlayback.durationSeconds}
                  subtitleVtt={activePlayback.subtitleVtt}
                  defaultSubtitleSize={preferences?.video?.subtitleSize || 'small'}
                  theaterMode={playerTheaterMode}
                  onToggleTheater={() => setPlayerTheaterMode((curr) => !curr)}
                  onRefreshSource={() => handleRefreshPlaybackSource(activePlayback.recordingId)}
                  onSubtitleSizeChange={(nextSize) => {
                    updatePreferences?.({ video: { subtitleSize: nextSize } }).catch(() => {});
                  }}
                />
              </div>
            )}

            <ul className="space-y-2">
              {recordings.map((rec) => {
                const inProgress = rec.status === 'RECORDING';
                const isProcessing = rec.status === 'PROCESSING';
                const hasPlayableMedia =
                  !inProgress &&
                  !isProcessing &&
                  rec.status !== 'FAILED' &&
                  (isExternalCloudUrl(rec.fileUrl) ||
                    Boolean(rec.storageKey) ||
                    Number(rec.fileSizeBytes) > 0 ||
                    Number(rec.sizeBytes) > 0);

                return (
                  <li
                    key={rec.id}
                    className="flex flex-col justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-4 py-3 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            inProgress
                              ? handleStopInProgressRecording(rec)
                              : handlePlayRecording(rec)
                          }
                          className="truncate text-left text-sm font-semibold text-[#111827] hover:text-[#0B5CFF]"
                        >
                          {rec.title || rec.meetingTitle || `Recording #${rec.id}`}
                        </button>
                        {inProgress && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-600" />
                            In Progress
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#6B7280]">
                        {inProgress
                          ? 'Active recording session'
                          : hasPlayableMedia
                            ? rec.status
                            : `${rec.status} (No media file)`}{' '}
                        &middot; {rec.startedAt ? formatEventTime(rec.startedAt) : 'Unknown time'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {inProgress ? (
                        <button
                          type="button"
                          onClick={() => handleStopInProgressRecording(rec)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#DC2626] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#B91C1C]"
                        >
                          Stop Recording
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handlePlayRecording(rec)}
                          disabled={!hasPlayableMedia}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0B5CFF] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#094ED4] disabled:cursor-not-allowed disabled:bg-slate-300"
                        >
                          <Play className="h-3.5 w-3.5" /> Play
                        </button>
                      )}
                      {hasPlayableMedia && (
                        <button
                          type="button"
                          onClick={() => handleDownloadRecording(rec)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F2F3F5]"
                        >
                          <Download className="h-3.5 w-3.5" /> Download
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Delete recording ${rec.id}`}
                        onClick={async () => {
                          try {
                            await deleteRecording(rec.id);
                            setRecordings((prev) => prev.filter((item) => item.id !== rec.id));
                            toast.success('Recording deleted');
                          } catch (err) {
                            toast.error(extractApiError(err, 'Unable to delete recording.'));
                          }
                        }}
                        className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#DC2626] hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </Modal>
      <ShareMeetingModal
        open={Boolean(shareTarget)}
        meeting={shareTarget}
        onClose={() => setShareTarget(null)}
        onOpenEmailInvite={(m) => setInviteTarget(m)}
        onNavigate={navigate}
      />

      <InviteModal
        open={Boolean(inviteTarget)}
        meeting={inviteTarget}
        variant="dashboard"
        onClose={() => setInviteTarget(null)}
      />
    </div>
  );
}
