import { useMemo, useState } from 'react';
import { Check, Copy, Link2, Share2, Video } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { extractApiError, extractFieldErrors } from '../api/errors';
import {
  buildMeetingInviteLink,
  createMeeting,
  formatLocalDateInput,
  generateMeetingPasscode,
  getDefaultScheduleWindow,
  openMeetingInNewTab,
} from '../api/meetings';
import { DatePickerField } from '../components/common/DatePickerField';
import { TimePickerField } from '../components/common/TimePickerField';
import { ErrorAlert, LoadingSpinner } from '../components/StatusAlerts';
import { useToast } from '../context/ToastContext';
import {
  buildMeetingInvitationText,
  copyTextSafely,
  shareMeetingWithFallback,
} from '../utils/meetingShare';

export function Schedule() {
  const navigate = useNavigate();
  const toast = useToast();

  const defaultWindow = useMemo(() => getDefaultScheduleWindow(new Date()), []);
  const [title, setTitle] = useState('');
  const [scheduledDate, setScheduledDate] = useState(() => defaultWindow.date);
  const [scheduledTime, setScheduledTime] = useState(() => defaultWindow.startTime);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [passcode, setPasscode] = useState(() => generateMeetingPasscode());
  const [waitingRoomEnabled, setWaitingRoomEnabled] = useState(false);

  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [createdMeeting, setCreatedMeeting] = useState(null);
  const [copiedType, setCopiedType] = useState('');

  const validate = () => {
    const errors = {};
    if (!title.trim()) {
      errors.title = 'Meeting title is required';
    } else if (title.trim().length > 255) {
      errors.title = 'Title must be at most 255 characters';
    }

    const parsedDuration = Number(durationMinutes);
    if (!Number.isInteger(parsedDuration) || parsedDuration < 1 || parsedDuration > 1440) {
      errors.durationMinutes = 'Duration must be between 1 and 1440 minutes';
    }

    if (passcode && passcode.length > 64) {
      errors.passcode = 'Passcode must be at most 64 characters';
    }

    const scheduledAtLocal = scheduledDate && scheduledTime ? `${scheduledDate}T${scheduledTime}:00` : '';
    if (scheduledAtLocal) {
      const parsedDate = new Date(scheduledAtLocal);
      if (Number.isNaN(parsedDate.getTime())) {
        errors.scheduledStart = 'Please choose a valid date and time';
      } else if (parsedDate.getTime() < Date.now() - 30000) {
        errors.scheduledStart = 'Scheduled date and time cannot be in the past';
      }
    }
    return errors;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');
    const validationErrors = validate();
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        title: title.trim(),
        durationMinutes: Number(durationMinutes),
        waitingRoomEnabled,
      };
      if (passcode.trim()) {
        payload.passcode = passcode.trim();
      }
      const scheduledAtLocal = scheduledDate && scheduledTime ? `${scheduledDate}T${scheduledTime}:00` : '';
      if (scheduledAtLocal) {
        payload.scheduledStart = new Date(scheduledAtLocal).toISOString();
      }

      const created = await createMeeting(payload);
      toast.success(
        created?.hostPasscode
          ? `Scheduled "${created.title}" · Passcode: ${created.hostPasscode}`
          : `Scheduled "${created.title}"`
      );
      setCreatedMeeting(created);
    } catch (err) {
      const apiFields = extractFieldErrors(err);
      if (Object.keys(apiFields).length > 0) {
        setFieldErrors(apiFields);
      }
      const message = extractApiError(err, 'Failed to schedule meeting. Please try again.');
      setServerError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl px-4 py-8 sm:px-6">
      <div className="mb-6">
        <Link to="/home" className="text-sm font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400">
          &larr; Back to Home
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">Schedule a Meeting</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Configure title, timing, duration, optional passcode, and waiting room security.
        </p>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-8">
        <ErrorAlert message={serverError} />

        {createdMeeting ? (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Meeting Created &amp; Ready to Share
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Copy the meeting details below or share the invitation with participants.
              </p>
            </div>

            <pre className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 font-sans text-xs leading-relaxed text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
              {buildMeetingInvitationText(createdMeeting)}
            </pre>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyTextSafely(buildMeetingInvitationText(createdMeeting));
                  if (ok) {
                    setCopiedType('details');
                    toast.success('Meeting details copied');
                    setTimeout(() => setCopiedType(''), 1800);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
              >
                {copiedType === 'details' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedType === 'details' ? 'Copied Details' : 'Copy Meeting Details'}</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  const ok = await copyTextSafely(buildMeetingInviteLink(createdMeeting.meetingCode));
                  if (ok) {
                    setCopiedType('link');
                    toast.success('Meeting link copied');
                    setTimeout(() => setCopiedType(''), 1800);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>{copiedType === 'link' ? 'Link Copied' : 'Copy Link'}</span>
              </button>

              <button
                type="button"
                onClick={() => shareMeetingWithFallback(createdMeeting, toast)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-600 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-400"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>Share</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              <Link
                to="/home"
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
              >
                Back to Home
              </Link>
              <button
                type="button"
                onClick={() => openMeetingInNewTab(createdMeeting.meetingCode, navigate)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <Video className="h-3.5 w-3.5" />
                <span>Start / Join Meeting</span>
              </button>
            </div>
          </div>
        ) : (
        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-5">
          <div>
            <label htmlFor="schedule-title" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              Topic / Title <span className="text-red-500">*</span>
            </label>
            <input
              id="schedule-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Weekly Architecture Sync"
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {fieldErrors.title && (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.title}</p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="schedule-date" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                Date
              </label>
              <DatePickerField
                id="schedule-date"
                value={scheduledDate}
                min={formatLocalDateInput(new Date())}
                onChange={setScheduledDate}
                ariaLabel="Meeting date"
              />
            </div>

            <div>
              <label htmlFor="schedule-time" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                Start Time
              </label>
              <TimePickerField
                id="schedule-time"
                value={scheduledTime}
                minTime={
                  scheduledDate === formatLocalDateInput(new Date())
                    ? new Date().toTimeString().slice(0, 5)
                    : undefined
                }
                onChange={setScheduledTime}
                ariaLabel="Meeting start time"
              />
            </div>

            <div>
              <label htmlFor="schedule-duration" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                Duration (minutes)
              </label>
              <select
                id="schedule-duration"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="mt-1 h-11 w-full rounded-xl border border-[#E5E7EB] bg-white px-3.5 text-sm text-slate-900 focus:border-[#0B5CFF] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes</option>
                <option value={45}>45 minutes</option>
                <option value={60}>60 minutes</option>
                <option value={90}>90 minutes</option>
                <option value={120}>120 minutes</option>
              </select>
              {fieldErrors.durationMinutes && (
                <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.durationMinutes}</p>
              )}
            </div>
          </div>
          {fieldErrors.scheduledStart && (
            <p className="-mt-2 text-xs text-red-600 dark:text-red-400">{fieldErrors.scheduledStart}</p>
          )}

          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="schedule-passcode" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                Meeting Passcode
              </label>
              <button
                type="button"
                onClick={() => setPasscode(generateMeetingPasscode())}
                className="text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400"
              >
                Generate new
              </button>
            </div>
            <input
              id="schedule-passcode"
              type="text"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Auto-generated passcode (leave blank for open entry)"
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Auto-generated by default. Edit anytime or clear for open entry.
            </p>
            {fieldErrors.passcode && (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.passcode}</p>
            )}
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
            <input
              type="checkbox"
              checked={waitingRoomEnabled}
              onChange={(e) => setWaitingRoomEnabled(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>
              <span className="block text-sm font-medium text-slate-900 dark:text-white">Enable Waiting Room</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                Participants wait in a lobby until admitted by the host or a co-host.
              </span>
            </span>
          </label>

          <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
            <Link
              to="/home"
              className="rounded-lg border border-slate-200 px-4 py-2.5 text-center text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? <LoadingSpinner size="sm" label="Scheduling..." /> : 'Schedule Meeting'}
            </button>
          </div>
        </form>
        )}
      </div>
    </div>
  );
}
