import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Download,
  ExternalLink,
  Filter,
  KeyRound,
  Link2,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import {
  buildGoogleCalendarUrl,
  createEvent,
  deleteEvent,
  downloadAllCalendarIcs,
  downloadEventIcs,
  getEvents,
  importGoogleCalendarIcs,
} from '../api/calendar';
import { extractApiError } from '../api/errors';
import {
  buildMeetingInviteLink,
  formatLocalDateInput,
  generateMeetingPasscode,
  getDefaultScheduleWindow,
  getMyMeetings,
  openMeetingInNewTab,
  updateMeeting,
} from '../api/meetings';
import { DatePickerField } from '../components/common/DatePickerField';
import { EmptyState } from '../components/common/EmptyState';
import { Modal } from '../components/common/Modal';
import { TimePickerField } from '../components/common/TimePickerField';
import { InviteModal } from '../components/InviteModal';
import { ShareMeetingModal } from '../components/ShareMeetingModal';
import { useWorkplaceLayout } from '../components/layout/AppShell';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../hooks/useAuth';
import { buildMeetingInvitationText, copyTextSafely } from '../utils/meetingShare';

function toDayKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function buildCalendarCells(year, month) {
  const firstDay = new Date(year, month, 1);
  const startWeekday = firstDay.getDay();
  const gridStart = new Date(year, month, 1 - startWeekday);
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    cells.push(d);
  }
  return cells;
}

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatTimeRange(startIso, endIso) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${fmt.format(new Date(startIso))} - ${fmt.format(new Date(endIso))}`;
}

export function MeetingsPage() {
  const { user, preferences, updatePreferences } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const layout = useWorkplaceLayout();
  const [searchParams, setSearchParams] = useSearchParams();
  const icsFileInputRef = useRef(null);

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const todayKey = toDayKey(today);

  const [viewedMonth, setViewedMonth] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1)
  );
  const [selectedDate, setSelectedDate] = useState(() => new Date(today));
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Hosted/joined meetings from GET /api/meetings/mine
  const [activeTab, setActiveTab] = useState('calendar'); // 'calendar' | 'meetings'
  const [meetingsPage, setMeetingsPage] = useState({ content: [], page: 0, totalPages: 0, totalElements: 0, last: true });
  const [meetingsLoading, setMeetingsLoading] = useState(false);
  const [inviteTarget, setInviteTarget] = useState(null);
  const [shareTarget, setShareTarget] = useState(null);
  const [passcodeModalTarget, setPasscodeModalTarget] = useState(null);
  const [passcodeDraft, setPasscodeDraft] = useState('');
  const [savingPasscode, setSavingPasscode] = useState(false);

  const [viewMode, setViewMode] = useState('Agenda');
  const [searchOpen, setSearchOpen] = useState(false);
  const [agendaSearch, setAgendaSearch] = useState('');
  const [onlyWithMeeting, setOnlyWithMeeting] = useState(false);

  const initialWindow = useMemo(() => getDefaultScheduleWindow(today), [today]);

  const [createOpen, setCreateOpen] = useState(false);
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formDate, setFormDate] = useState(() => initialWindow.date);
  const [formStartTime, setFormStartTime] = useState(() => initialWindow.startTime);
  const [formEndTime, setFormEndTime] = useState(() => initialWindow.endTime);
  const [formCreateMeeting, setFormCreateMeeting] = useState(true);
  const [formPasscode, setFormPasscode] = useState(() => generateMeetingPasscode());
  const [formErrors, setFormErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [googleModalOpen, setGoogleModalOpen] = useState(false);
  const [autoAddGoogle, setAutoAddGoogle] = useState(() => Boolean(preferences?.general?.autoAddGoogleEvents));
  const [savingGooglePrefs, setSavingGooglePrefs] = useState(false);
  const [importingIcs, setImportingIcs] = useState(false);

  const loadMonthEvents = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const start = new Date(viewedMonth.getFullYear(), viewedMonth.getMonth(), 1, 0, 0, 0, 0);
      const end = new Date(viewedMonth.getFullYear(), viewedMonth.getMonth() + 1, 0, 23, 59, 59, 999);
      const list = await getEvents(start.toISOString(), end.toISOString());
      setEvents(list);
    } catch (err) {
      const msg = extractApiError(err, 'Failed to load calendar events.');
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [viewedMonth, toast]);

  const loadMyMeetings = useCallback(async (page = 0) => {
    setMeetingsLoading(true);
    try {
      const data = await getMyMeetings({ page, size: 10 });
      setMeetingsPage(data);
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to load meetings.'));
    } finally {
      setMeetingsLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadMonthEvents();
  }, [loadMonthEvents]);

  useEffect(() => {
    if (activeTab === 'meetings') {
      loadMyMeetings(0);
    }
  }, [activeTab, loadMyMeetings]);

  useEffect(() => {
    if (searchParams.get('create') === '1') {
      setFormDate(toDayKey(selectedDate));
      setCreateOpen(true);
      searchParams.delete('create');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, selectedDate]);

  const calendarCells = useMemo(
    () => buildCalendarCells(viewedMonth.getFullYear(), viewedMonth.getMonth()),
    [viewedMonth]
  );

  const eventDaySet = useMemo(() => {
    const set = new Set();
    events.forEach((ev) => set.add(toDayKey(ev.startTime)));
    return set;
  }, [events]);

  const visibleEvents = useMemo(() => {
    const q = agendaSearch.trim().toLowerCase();
    const selKey = toDayKey(selectedDate);
    const weekStart = new Date(selectedDate);
    weekStart.setDate(selectedDate.getDate() - selectedDate.getDay());
    weekStart.setHours(0, 0, 0, 0);
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 6);
    weekEnd.setHours(23, 59, 59, 999);

    return events
      .filter((ev) => {
        if (onlyWithMeeting && !ev.meetingCode) return false;
        if (q && !`${ev.title} ${ev.description || ''} ${ev.meetingCode || ''}`.toLowerCase().includes(q)) {
          return false;
        }
        if (viewMode === 'Day') {
          return toDayKey(ev.startTime) === selKey;
        }
        if (viewMode === 'Week') {
          const d = new Date(ev.startTime);
          return d >= weekStart && d <= weekEnd;
        }
        return true;
      })
      .sort((a, b) => new Date(a.startTime) - new Date(b.startTime));
  }, [events, agendaSearch, onlyWithMeeting, viewMode, selectedDate]);

  const groupedEvents = useMemo(() => {
    const map = new Map();
    visibleEvents.forEach((ev) => {
      const key = toDayKey(ev.startTime);
      if (!map.has(key)) {
        map.set(key, []);
      }
      map.get(key).push(ev);
    });
    return Array.from(map.entries());
  }, [visibleEvents]);

  const openCreateModal = () => {
    const defaults = getDefaultScheduleWindow(selectedDate);
    setFormErrors({});
    setFormTitle('');
    setFormDescription('');
    setFormDate(defaults.date);
    setFormStartTime(defaults.startTime);
    setFormEndTime(defaults.endTime);
    setFormCreateMeeting(true);
    setFormPasscode(generateMeetingPasscode());
    setCreateOpen(true);
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!formTitle.trim()) {
      errs.title = 'Title is required';
    }
    if (!formDate) {
      errs.date = 'Date is required';
    }
    if (!formStartTime) {
      errs.startTime = 'Start time is required';
    }
    if (!formEndTime) {
      errs.endTime = 'End time is required';
    }
    const startDt = new Date(`${formDate}T${formStartTime}:00`);
    const endDt = new Date(`${formDate}T${formEndTime}:00`);
    const currentDayKey = formatLocalDateInput(new Date());
    if (formDate && formDate < currentDayKey) {
      errs.date = 'Cannot schedule a meeting for a past date';
    } else if (formDate && formStartTime && startDt.getTime() < Date.now() - 30000) {
      errs.startTime = 'Start time cannot be in the past';
    }
    if (formDate && formStartTime && formEndTime && !(endDt > startDt)) {
      errs.endTime = 'End time must be after start time';
    }
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      const createdEvent = await createEvent({
        title: formTitle.trim(),
        description: formDescription.trim() || null,
        startTime: startDt.toISOString(),
        endTime: endDt.toISOString(),
        generateMeetingCode: formCreateMeeting,
        passcode: formCreateMeeting && formPasscode.trim() ? formPasscode.trim() : null,
      });
      toast.success('Meeting created');
      if (preferences?.general?.autoAddGoogleEvents && createdEvent) {
        window.open(buildGoogleCalendarUrl(createdEvent), '_blank', 'noopener,noreferrer');
      }
      setCreateOpen(false);
      if (createdEvent) {
        setShareTarget({
          ...createdEvent,
          passcode: formCreateMeeting && formPasscode.trim() ? formPasscode.trim() : '',
        });
      }
      setViewedMonth(new Date(startDt.getFullYear(), startDt.getMonth(), 1));
      setSelectedDate(new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate()));
      await loadMonthEvents();
      if (activeTab === 'meetings') {
        await loadMyMeetings(0);
      }
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to create calendar event.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteEvent = async (eventId) => {
    setDeletingId(eventId);
    try {
      await deleteEvent(eventId);
      toast.success('Event deleted');
      await loadMonthEvents();
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to delete calendar event.'));
    } finally {
      setDeletingId(null);
    }
  };

  const handleSaveGoogleConnect = async (e) => {
    e?.preventDefault();
    setSavingGooglePrefs(true);
    try {
      await updatePreferences({
        general: {
          googleCalendarConnected: true,
          autoAddGoogleEvents: autoAddGoogle,
          googleLastSyncedAt: new Date().toISOString(),
        },
      });
      toast.success('Google Calendar settings saved');
      setGoogleModalOpen(false);
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to save Google Calendar settings.'));
    } finally {
      setSavingGooglePrefs(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    setSavingGooglePrefs(true);
    try {
      await updatePreferences({
        general: {
          googleCalendarConnected: false,
          autoAddGoogleEvents: false,
        },
      });
      toast.info('Google Calendar disconnected');
      setGoogleModalOpen(false);
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to disconnect Google Calendar.'));
    } finally {
      setSavingGooglePrefs(false);
    }
  };

  const handleImportGoogleIcsFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingIcs(true);
    try {
      const text = await file.text();
      const result = await importGoogleCalendarIcs(text);
      await updatePreferences({
        general: {
          googleCalendarConnected: true,
          googleLastSyncedAt: new Date().toISOString(),
        },
      });
      await loadMonthEvents();
      const skippedMsg =
        result?.skippedPastCount > 0 ? ` (${result.skippedPastCount} past skipped)` : '';
      toast.success(`Imported ${result?.importedCount || 0} Google Calendar event(s)${skippedMsg}`);
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to import Google Calendar (.ics) file.'));
    } finally {
      setImportingIcs(false);
    }
  };

  const openPasscodeModal = (meeting) => {
    setPasscodeModalTarget(meeting);
    setPasscodeDraft(meeting.hostPasscode || generateMeetingPasscode());
  };

  const applyMeetingUpdate = async (payload, successMsg) => {
    if (!passcodeModalTarget) return;
    setSavingPasscode(true);
    try {
      const updated = await updateMeeting(passcodeModalTarget.meetingCode, payload);
      setMeetingsPage((prev) => ({
        ...prev,
        content: (prev.content || []).map((m) =>
          m.meetingCode === updated.meetingCode ? updated : m
        ),
      }));
      setPasscodeModalTarget(updated);
      setPasscodeDraft(updated.hostPasscode || '');
      toast.success(successMsg(updated));
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to update meeting passcode.'));
    } finally {
      setSavingPasscode(false);
    }
  };

  const monthLabel = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
  }).format(viewedMonth);

  const displayName = user?.fullName || user?.name || 'User';

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#F7F8FA]">
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Left Column: Mini Calendar */}
        <aside className="flex shrink-0 flex-col justify-between border-b border-[#E5E7EB] bg-[#F2F3F5] p-4 md:w-[260px] md:border-b-0 md:border-r lg:w-[300px]">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-base font-bold text-[#111827]">Calendar</span>
              <button
                type="button"
                onClick={openCreateModal}
                aria-label="Create calendar event"
                className="flex h-10 w-10 min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-[#0B5CFF] text-white shadow-sm transition hover:bg-[#094ED4]"
              >
                <Plus className="h-5 w-5" />
              </button>
            </div>

            {/* Mini Calendar Header */}
            <div className="mt-4 flex items-center justify-between">
              <span className="text-sm font-semibold text-[#111827]">{monthLabel}</span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  aria-label="Previous year"
                  onClick={() =>
                    setViewedMonth((m) => new Date(m.getFullYear() - 1, m.getMonth(), 1))
                  }
                  className="flex h-8 w-8 items-center justify-center rounded-md text-[#6B7280] hover:bg-white"
                >
                  <ChevronsLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() =>
                    setViewedMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))
                  }
                  className="flex h-8 w-8 items-center justify-center rounded-md text-[#6B7280] hover:bg-white"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() =>
                    setViewedMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))
                  }
                  className="flex h-8 w-8 items-center justify-center rounded-md text-[#6B7280] hover:bg-white"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Next year"
                  onClick={() =>
                    setViewedMonth((m) => new Date(m.getFullYear() + 1, m.getMonth(), 1))
                  }
                  className="flex h-8 w-8 items-center justify-center rounded-md text-[#6B7280] hover:bg-white"
                >
                  <ChevronsRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Weekday labels */}
            <div className="mt-3 grid grid-cols-7 text-center text-[11px] font-medium text-[#6B7280]">
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, idx) => (
                <span key={idx} className="py-1">
                  {d}
                </span>
              ))}
            </div>

            {/* Real Calendar Grid */}
            <div className="grid grid-cols-7 gap-y-1 text-center">
              {calendarCells.map((cellDate) => {
                const cellKey = toDayKey(cellDate);
                const inMonth = cellDate.getMonth() === viewedMonth.getMonth();
                const isToday = cellKey === todayKey;
                const isSelected = cellKey === toDayKey(selectedDate);
                const hasEvent = eventDaySet.has(cellKey);

                return (
                  <button
                    key={cellKey}
                    type="button"
                    onClick={() => setSelectedDate(cellDate)}
                    aria-label={cellDate.toDateString()}
                    aria-pressed={isSelected}
                    className={`relative mx-auto flex h-9 w-9 flex-col items-center justify-center rounded-full text-xs transition ${
                      isSelected
                        ? 'bg-[#0B5CFF] font-semibold text-white'
                        : isToday
                          ? 'border border-[#0B5CFF] bg-[#E6F0FF] font-semibold text-[#0B5CFF]'
                          : inMonth
                            ? 'text-[#111827] hover:bg-white'
                            : 'text-[#9CA3AF] hover:bg-white/60'
                    }`}
                  >
                    <span>{cellDate.getDate()}</span>
                    {hasEvent && (
                      <span
                        className={`mt-0.5 h-1 w-1 rounded-full ${
                          isSelected ? 'bg-white' : 'bg-[#0B5CFF]'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* View Switcher: Calendar Agenda vs My Meetings */}
            <div className="mt-5 space-y-1.5">
              <button
                type="button"
                onClick={() => setActiveTab('calendar')}
                className={`flex min-h-[40px] w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium transition ${
                  activeTab === 'calendar'
                    ? 'bg-[#E6F0FF] text-[#0B5CFF]'
                    : 'text-[#374151] hover:bg-white'
                }`}
              >
                <CalendarIcon className="h-4 w-4" />
                <span>Calendar Events</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('meetings')}
                className={`flex min-h-[40px] w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium transition ${
                  activeTab === 'meetings'
                    ? 'bg-[#E6F0FF] text-[#0B5CFF]'
                    : 'text-[#374151] hover:bg-white'
                }`}
              >
                <Video className="h-4 w-4" />
                <span>My Meetings</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAutoAddGoogle(Boolean(preferences?.general?.autoAddGoogleEvents));
                  setGoogleModalOpen(true);
                }}
                aria-label="Connect Google Calendar"
                className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-left text-xs font-semibold text-[#111827] transition hover:border-[#0B5CFF] hover:text-[#0B5CFF]"
              >
                <span className="flex items-center gap-2 truncate">
                  <Link2 className="h-3.5 w-3.5 shrink-0 text-[#0B5CFF]" />
                  <span className="truncate">
                    {preferences?.general?.googleCalendarConnected
                      ? 'Google Calendar Connected'
                      : 'Connect Google Calendar'}
                  </span>
                </span>
                {preferences?.general?.googleCalendarConnected && (
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#10B981]" />
                )}
              </button>
            </div>
          </div>

          {/* Authenticated User Pill */}
          <div className="mt-5 flex items-center gap-2.5 rounded-xl bg-white p-2.5 shadow-sm ring-1 ring-[#E5E7EB]">
            <span className="h-3 w-3 shrink-0 rounded-full border-4 border-[#0B5CFF]" />
            {user?.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={displayName}
                className="h-7 w-7 shrink-0 rounded-full object-cover"
              />
            ) : (
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                style={{ backgroundColor: 'var(--zm-avatar-bg, #0B5CFF)' }}
              >
                {getInitials(displayName)}
              </span>
            )}
            <span className="truncate text-xs font-medium text-[#111827]">{displayName}</span>
          </div>
        </aside>

        {/* Right Column */}
        <section className="flex min-w-0 flex-1 flex-col bg-white">
          {activeTab === 'calendar' ? (
            <>
              {/* Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] px-4 py-3 sm:px-6">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDate(new Date(today));
                      setViewedMonth(new Date(today.getFullYear(), today.getMonth(), 1));
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F7F8FA]"
                  >
                    <CalendarIcon className="h-3.5 w-3.5 text-[#0B5CFF]" />
                    <span>Today</span>
                  </button>

                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      aria-label="Previous agenda month"
                      onClick={() =>
                        setViewedMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))
                      }
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#F7F8FA]"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next agenda month"
                      onClick={() =>
                        setViewedMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))
                      }
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#F7F8FA]"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  <h1 className="text-base font-semibold text-[#111827] sm:text-lg">{monthLabel}</h1>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {searchOpen && (
                    <input
                      type="search"
                      value={agendaSearch}
                      onChange={(e) => setAgendaSearch(e.target.value)}
                      placeholder="Filter events..."
                      aria-label="Filter calendar events"
                      className="h-9 w-40 rounded-lg border border-[#E5E7EB] bg-[#F7F8FA] px-2.5 text-xs text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
                    />
                  )}
                  <button
                    type="button"
                    aria-label="Search events"
                    onClick={() => setSearchOpen((prev) => !prev)}
                    className={`flex h-10 w-10 items-center justify-center rounded-lg transition ${
                      searchOpen ? 'bg-[#E6F0FF] text-[#0B5CFF]' : 'text-[#6B7280] hover:bg-[#F7F8FA]'
                    }`}
                  >
                    <Search className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Refresh events"
                    onClick={loadMonthEvents}
                    className="flex h-10 w-10 items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#F7F8FA]"
                  >
                    <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    aria-label="Toggle Sabha meetings only filter"
                    onClick={() => setOnlyWithMeeting((prev) => !prev)}
                    title="Show events with Sabha meeting links only"
                    className={`flex h-10 w-10 items-center justify-center rounded-lg transition ${
                      onlyWithMeeting
                        ? 'bg-[#E6F0FF] text-[#0B5CFF]'
                        : 'text-[#6B7280] hover:bg-[#F7F8FA]'
                    }`}
                  >
                    <Filter className="h-4 w-4" />
                  </button>

                  <select
                    aria-label="Calendar view mode"
                    value={viewMode}
                    onChange={(e) => setViewMode(e.target.value)}
                    className="h-9 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-medium text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
                  >
                    <option value="Agenda">Agenda</option>
                    <option value="Day">Day</option>
                    <option value="Week">Week</option>
                    <option value="Month">Month</option>
                  </select>

                  <button
                    type="button"
                    aria-label="Toggle Workspace Summary panel"
                    onClick={() => layout?.toggleAi?.()}
                    className="flex h-10 w-10 items-center justify-center rounded-lg text-[#0B5CFF] hover:bg-[#E6F0FF]"
                  >
                    <Sparkles className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Agenda Body */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                {loading ? (
                  <div className="space-y-3">
                    <div className="h-20 animate-pulse rounded-xl bg-[#F2F3F5]" />
                    <div className="h-20 animate-pulse rounded-xl bg-[#F2F3F5]" />
                  </div>
                ) : error ? (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                    {error}
                  </div>
                ) : groupedEvents.length === 0 ? (
                  <EmptyState
                    className="py-16"
                    illustration={
                      <svg viewBox="0 0 120 100" className="h-24 w-28" aria-hidden="true">
                        <rect x="16" y="20" width="76" height="66" rx="10" fill="#E6F0FF" stroke="#0B5CFF" strokeWidth="2.5" />
                        <path d="M16 36 H92" stroke="#0B5CFF" strokeWidth="2.5" />
                        <circle cx="34" cy="18" r="3" fill="#0B5CFF" />
                        <circle cx="74" cy="18" r="3" fill="#0B5CFF" />
                        <rect x="28" y="46" width="18" height="10" rx="2" fill="#93C5FD" />
                        <rect x="52" y="46" width="26" height="10" rx="2" fill="#BFDBFE" />
                        <path d="M78 78 L104 52 L112 60 L86 86 L74 88 Z" fill="#F26D21" />
                      </svg>
                    }
                    title="No events available yet"
                    subtitle="Create an event to add it to your calendar and optionally auto-generate a Sabha meeting code."
                    actionLabel="+ Create event"
                    onAction={openCreateModal}
                  />
                ) : (
                  <div className="space-y-6">
                    {groupedEvents.map(([dayKey, dayEvents]) => {
                      const headingDate = new Date(`${dayKey}T12:00:00`);
                      const dayTitle = new Intl.DateTimeFormat('en-US', {
                        weekday: 'long',
                        month: 'short',
                        day: 'numeric',
                      }).format(headingDate);

                      return (
                        <div key={dayKey}>
                          <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[#6B7280]">
                            {dayTitle}
                          </h2>
                          <div className="space-y-2.5">
                            {dayEvents.map((ev) => (
                              <div
                                key={ev.id}
                                className="flex flex-col justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-4 sm:flex-row sm:items-center"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-xs font-semibold text-[#0B5CFF]">
                                      {formatTimeRange(ev.startTime, ev.endTime)}
                                    </span>
                                    {ev.meetingCode && (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F0FF] px-2 py-0.5 text-[11px] font-medium text-[#0B5CFF]">
                                        <Video className="h-3 w-3" /> {ev.meetingCode}
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-1 truncate text-sm font-semibold text-[#111827]">
                                    {ev.title}
                                  </p>
                                  {ev.description && (
                                    <p className="mt-0.5 line-clamp-2 text-xs text-[#6B7280]">
                                      {ev.description}
                                    </p>
                                  )}
                                </div>

                                <div className="flex shrink-0 flex-wrap items-center gap-2">
                                  <a
                                    href={buildGoogleCalendarUrl(ev)}
                                    target="_blank"
                                    rel="noreferrer"
                                    title="Add to Google Calendar"
                                    aria-label={`Add ${ev.title} to Google Calendar`}
                                    className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs font-medium text-[#374151] hover:border-[#0B5CFF] hover:text-[#0B5CFF]"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                    <span className="hidden sm:inline">Google Cal</span>
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => downloadEventIcs(ev.id, ev.title).catch(() => toast.error('Download failed'))}
                                    title="Download .ics invite"
                                    aria-label={`Download calendar file for ${ev.title}`}
                                    className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs font-medium text-[#374151] hover:bg-[#F2F3F5]"
                                  >
                                    <Download className="h-3.5 w-3.5" />
                                    <span className="hidden lg:inline">.ics</span>
                                  </button>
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
                                        aria-label={`Copy meeting details for ${ev.title}`}
                                        className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs font-medium text-[#374151] hover:bg-[#F2F3F5]"
                                      >
                                        <Copy className="h-3.5 w-3.5" />
                                        <span className="hidden lg:inline">Copy</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setShareTarget(ev)}
                                        title="Share meeting details"
                                        aria-label={`Share ${ev.title}`}
                                        className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs font-medium text-[#374151] hover:border-[#0B5CFF] hover:text-[#0B5CFF]"
                                      >
                                        <Share2 className="h-3.5 w-3.5" />
                                        <span className="hidden sm:inline">Share</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => openMeetingInNewTab(ev.meetingCode, navigate)}
                                        className="min-h-[40px] rounded-lg bg-[#0B5CFF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#094ED4]"
                                      >
                                        Join
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    disabled={deletingId === ev.id}
                                    onClick={() => handleDeleteEvent(ev.id)}
                                    aria-label={`Delete event ${ev.title}`}
                                    className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#DC2626] hover:bg-red-50 disabled:opacity-50"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            /* My Meetings from GET /api/meetings/mine */
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] px-4 py-3 sm:px-6">
                <div>
                  <h1 className="text-base font-semibold text-[#111827] sm:text-lg">
                    My Meetings ({meetingsPage.totalElements || 0})
                  </h1>
                  <p className="text-xs text-[#6B7280]">
                    Meetings hosted or joined by your account
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => loadMyMeetings(meetingsPage.page || 0)}
                    aria-label="Refresh meetings list"
                    className="flex h-10 w-10 items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#F7F8FA]"
                  >
                    <RefreshCw className={`h-4 w-4 ${meetingsLoading ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="min-h-[40px] rounded-lg bg-[#0B5CFF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#094ED4]"
                  >
                    + Schedule
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                {meetingsLoading ? (
                  <div className="space-y-3">
                    <div className="h-20 animate-pulse rounded-xl bg-[#F2F3F5]" />
                    <div className="h-20 animate-pulse rounded-xl bg-[#F2F3F5]" />
                  </div>
                ) : (meetingsPage.content || []).length === 0 ? (
                  <EmptyState
                    className="py-16"
                    title="No meetings yet"
                    subtitle="Schedule an event with a Sabha meeting code or start an instant meeting from Home."
                    actionLabel="+ Schedule Meeting"
                    onAction={openCreateModal}
                  />
                ) : (
                  <div className="space-y-3">
                    {meetingsPage.content.map((meeting) => (
                      <div
                        key={meeting.id}
                        className="flex flex-col justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-4 sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-semibold text-[#111827]">
                              {meeting.title}
                            </span>
                            <span className="rounded-full bg-[#E6F0FF] px-2 py-0.5 text-[11px] font-semibold text-[#0B5CFF]">
                              {meeting.status}
                            </span>
                          </div>
                          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[#6B7280]">
                            <span>
                              Code: <span className="font-semibold tabular-nums tracking-wide text-[#111827]">{meeting.meetingCode}</span>
                            </span>
                            <span>&middot; {meeting.durationMinutes} min</span>
                            {meeting.hostPasscode ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-0.5 text-xs font-semibold tracking-wide tabular-nums text-[#0B5CFF] ring-1 ring-[#0B5CFF]/25">
                                Passcode: {meeting.hostPasscode}
                              </span>
                            ) : meeting.passcodeRequired ? (
                              <span className="inline-flex items-center rounded-md bg-white px-2.5 py-0.5 text-xs font-medium text-[#374151] ring-1 ring-[#E5E7EB]">
                                Passcode protected
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-md bg-white px-2.5 py-0.5 text-xs font-medium text-[#6B7280] ring-1 ring-[#E5E7EB]">
                                No passcode
                              </span>
                            )}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {meeting.status !== 'ENDED' && meeting.hostId === user?.id && (
                            <button
                              type="button"
                              onClick={() => openPasscodeModal(meeting)}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F2F3F5]"
                            >
                              <KeyRound className="h-3.5 w-3.5" /> Passcode
                            </button>
                          )}
                          {meeting.status !== 'ENDED' && meeting.hostId === user?.id && (
                            <button
                              type="button"
                              onClick={() => setInviteTarget(meeting)}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F2F3F5]"
                            >
                              <Mail className="h-3.5 w-3.5" /> Invite
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await copyTextSafely(buildMeetingInvitationText(meeting));
                              if (ok) {
                                toast.success(
                                  meeting.hostPasscode
                                    ? `Copied meeting details & passcode for ${meeting.meetingCode}`
                                    : `Copied meeting details for ${meeting.meetingCode}`
                                );
                              } else {
                                toast.error('Unable to copy meeting details.');
                              }
                            }}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F2F3F5]"
                          >
                            <Copy className="h-3.5 w-3.5" /> Copy Details
                          </button>
                          <button
                            type="button"
                            onClick={() => setShareTarget(meeting)}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#0B5CFF] hover:bg-[#E6F0FF]"
                          >
                            <Share2 className="h-3.5 w-3.5" /> Share
                          </button>
                          {meeting.status !== 'ENDED' && (
                            <button
                              type="button"
                              onClick={() => openMeetingInNewTab(meeting.meetingCode, navigate)}
                              className="min-h-[38px] rounded-lg bg-[#0B5CFF] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#094ED4]"
                            >
                              Join
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {meetingsPage.totalPages > 1 && (
                  <div className="mt-4 flex items-center justify-between border-t border-[#E5E7EB] pt-3 text-xs">
                    <button
                      type="button"
                      disabled={meetingsPage.page === 0}
                      onClick={() => loadMyMeetings(meetingsPage.page - 1)}
                      className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 font-medium text-[#111827] disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <span className="text-[#6B7280]">
                      Page {meetingsPage.page + 1} of {meetingsPage.totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={meetingsPage.last}
                      onClick={() => loadMyMeetings(meetingsPage.page + 1)}
                      className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 font-medium text-[#111827] disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Create Event Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Schedule Calendar Event"
        subtitle="Creates a calendar event and optionally generates a linked Sabha meeting code."
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="min-h-[44px] rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-sm font-medium text-[#374151] hover:bg-[#F7F8FA]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="calendar-create-form"
              disabled={submitting}
              className="min-h-[44px] rounded-lg bg-[#0B5CFF] px-4 py-2 text-sm font-semibold text-white hover:bg-[#094ED4] disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Save Event'}
            </button>
          </>
        }
      >
        <form id="calendar-create-form" onSubmit={handleCreateSubmit} className="space-y-4">
          <div>
            <label htmlFor="cal-title" className="block text-sm font-medium text-[#111827]">
              Title *
            </label>
            <input
              id="cal-title"
              type="text"
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="Weekly Design Sync"
              className="mt-1 h-11 w-full rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
              autoFocus
            />
            {formErrors.title && <p className="mt-1 text-xs text-red-600">{formErrors.title}</p>}
          </div>

          <div>
            <label htmlFor="cal-desc" className="block text-sm font-medium text-[#111827]">
              Description
            </label>
            <textarea
              id="cal-desc"
              rows={2}
              value={formDescription}
              onChange={(e) => setFormDescription(e.target.value)}
              placeholder="Optional agenda or notes"
              className="mt-1 w-full rounded-lg border border-[#E5E7EB] p-3 text-sm text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="cal-date" className="block text-sm font-medium text-[#111827]">
                Date *
              </label>
              <DatePickerField
                id="cal-date"
                value={formDate}
                min={formatLocalDateInput(new Date())}
                onChange={setFormDate}
                ariaLabel="Event date"
              />
              {formErrors.date && <p className="mt-1 text-xs text-red-600">{formErrors.date}</p>}
            </div>

            <div>
              <label htmlFor="cal-start" className="block text-sm font-medium text-[#111827]">
                Start Time *
              </label>
              <TimePickerField
                id="cal-start"
                value={formStartTime}
                minTime={
                  formDate === formatLocalDateInput(new Date())
                    ? new Date().toTimeString().slice(0, 5)
                    : undefined
                }
                onChange={setFormStartTime}
                ariaLabel="Event start time"
              />
              {formErrors.startTime && (
                <p className="mt-1 text-xs text-red-600">{formErrors.startTime}</p>
              )}
            </div>

            <div>
              <label htmlFor="cal-end" className="block text-sm font-medium text-[#111827]">
                End Time *
              </label>
              <TimePickerField
                id="cal-end"
                value={formEndTime}
                minTime={formStartTime}
                onChange={setFormEndTime}
                ariaLabel="Event end time"
              />
              {formErrors.endTime && (
                <p className="mt-1 text-xs text-red-600">{formErrors.endTime}</p>
              )}
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3.5 py-3">
            <input
              type="checkbox"
              checked={formCreateMeeting}
              onChange={(e) => setFormCreateMeeting(e.target.checked)}
              className="h-4 w-4 accent-[#0B5CFF]"
            />
            <span className="text-sm font-medium text-[#111827]">
              Create Sabha Meeting (auto-generate meeting code &amp; passcode)
            </span>
          </label>

          {formCreateMeeting && (
            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="cal-passcode" className="block text-sm font-medium text-[#111827]">
                  Meeting Passcode
                </label>
                <button
                  type="button"
                  onClick={() => setFormPasscode(generateMeetingPasscode())}
                  className="text-xs font-semibold text-[#0B5CFF] hover:underline"
                >
                  Generate new
                </button>
              </div>
              <input
                id="cal-passcode"
                type="text"
                maxLength={64}
                value={formPasscode}
                onChange={(e) => setFormPasscode(e.target.value)}
                placeholder="Auto-generated if left blank"
                className="mt-1 h-11 w-full rounded-lg border border-[#E5E7EB] px-3 text-sm font-semibold tracking-wide tabular-nums text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
              />
            </div>
          )}
        </form>
      </Modal>

      <Modal
        open={Boolean(passcodeModalTarget)}
        onClose={() => setPasscodeModalTarget(null)}
        title="Meeting Passcode"
        subtitle={
          passcodeModalTarget
            ? `${passcodeModalTarget.title} (${passcodeModalTarget.meetingCode})`
            : ''
        }
        size="sm"
        footer={
          <>
            <button
              type="button"
              disabled={savingPasscode}
              onClick={() =>
                applyMeetingUpdate(
                  { clearPasscode: true },
                  () => 'Passcode removed for this meeting'
                )
              }
              className="min-h-[42px] rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-sm font-medium text-[#DC2626] hover:bg-red-50 disabled:opacity-50"
            >
              Remove
            </button>
            <button
              type="button"
              disabled={savingPasscode}
              onClick={() =>
                applyMeetingUpdate(
                  { regeneratePasscode: true },
                  (u) => `New passcode generated: ${u.hostPasscode}`
                )
              }
              className="min-h-[42px] rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-sm font-medium text-[#111827] hover:bg-[#F7F8FA] disabled:opacity-50"
            >
              Generate New
            </button>
            <button
              type="button"
              disabled={savingPasscode || !passcodeDraft.trim()}
              onClick={() =>
                applyMeetingUpdate(
                  { passcode: passcodeDraft.trim() },
                  (u) => `Passcode updated to ${u.hostPasscode}`
                )
              }
              className="min-h-[42px] rounded-lg bg-[#0B5CFF] px-4 py-2 text-sm font-semibold text-white hover:bg-[#094ED4] disabled:opacity-50"
            >
              {savingPasscode ? 'Saving...' : 'Save Passcode'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label htmlFor="edit-meeting-passcode" className="block text-sm font-medium text-[#111827]">
              Passcode
            </label>
            <input
              id="edit-meeting-passcode"
              type="text"
              maxLength={64}
              value={passcodeDraft}
              onChange={(e) => setPasscodeDraft(e.target.value)}
              placeholder="Enter custom passcode"
              className="mt-1 h-11 w-full rounded-lg border border-[#E5E7EB] px-3 text-base font-semibold tracking-wide tabular-nums text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
            />
            <p className="mt-1.5 text-xs text-[#6B7280]">
              Participants joining by link or meeting code must enter this passcode. As the host, you can enter directly or change it anytime.
            </p>
          </div>
        </div>
      </Modal>

      <InviteModal
        open={Boolean(inviteTarget)}
        meeting={inviteTarget}
        variant="dashboard"
        onClose={() => setInviteTarget(null)}
      />

      <ShareMeetingModal
        open={Boolean(shareTarget)}
        meeting={shareTarget}
        onClose={() => setShareTarget(null)}
        onOpenEmailInvite={(m) => setInviteTarget(m)}
        onNavigate={navigate}
      />

      {/* Google Calendar Sync Modal */}
      <Modal
        open={googleModalOpen}
        onClose={() => setGoogleModalOpen(false)}
        title="Google Calendar"
        subtitle="Manage automatic event opening and .ics schedule sync."
        size="sm"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <div>
              {preferences?.general?.googleCalendarConnected && (
                <button
                  type="button"
                  disabled={savingGooglePrefs}
                  onClick={handleDisconnectGoogle}
                  className="min-h-[40px] rounded-lg px-3 py-2 text-xs font-semibold text-[#DC2626] transition hover:bg-red-50 disabled:opacity-50"
                >
                  Disconnect
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setGoogleModalOpen(false)}
                className="min-h-[40px] rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-sm font-medium text-[#374151] transition hover:bg-[#F7F8FA]"
              >
                Close
              </button>
              <button
                type="submit"
                form="google-calendar-sync-form"
                disabled={savingGooglePrefs}
                className="min-h-[40px] rounded-lg bg-[#0B5CFF] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#094ED4] disabled:opacity-50"
              >
                {savingGooglePrefs ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          <form id="google-calendar-sync-form" onSubmit={handleSaveGoogleConnect} className="space-y-3">
            <div className="flex items-center justify-between rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3.5 py-2.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-[#6B7280]">
                Status
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  preferences?.general?.googleCalendarConnected
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-gray-200/70 text-[#4B5563]'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    preferences?.general?.googleCalendarConnected ? 'bg-emerald-500' : 'bg-[#9CA3AF]'
                  }`}
                />
                {preferences?.general?.googleCalendarConnected ? 'Connected' : 'Not connected'}
              </span>
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-3">
              <span className="text-sm font-medium text-[#111827]">
                Auto-open Google Calendar for new events
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={autoAddGoogle}
                aria-label="Auto-open Google Calendar for new events"
                onClick={() => setAutoAddGoogle((prev) => !prev)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none ${
                  autoAddGoogle ? 'bg-[#0B5CFF]' : 'bg-[#CBD5E1]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full shadow transition-transform ${
                    autoAddGoogle ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                  style={{ backgroundColor: '#FFFFFF' }}
                />
              </button>
            </label>
          </form>

          <div className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-3.5">
            <p className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[#6B7280]">
              Schedule (.ics)
            </p>
            <input
              ref={icsFileInputRef}
              type="file"
              accept=".ics,text/calendar"
              onChange={handleImportGoogleIcsFile}
              className="hidden"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={importingIcs}
                onClick={() => icsFileInputRef.current?.click()}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#BFDBFE] bg-[#E6F0FF] px-3 py-2 text-xs font-semibold text-[#0B5CFF] transition hover:bg-[#DBEAFE] disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                {importingIcs ? 'Importing...' : 'Import (.ics)'}
              </button>
              <button
                type="button"
                onClick={() => downloadAllCalendarIcs().catch(() => toast.error('Export failed'))}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-semibold text-[#111827] transition hover:bg-[#F2F3F5]"
              >
                <Download className="h-3.5 w-3.5" />
                Export (.ics)
              </button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
