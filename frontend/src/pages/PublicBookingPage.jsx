import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Calendar as CalendarIcon, CheckCircle2, Clock } from 'lucide-react';
import { extractApiError } from '../api/errors';
import { formatLocalDateInput, getDefaultScheduleWindow } from '../api/meetings';
import { createPublicBooking, getPublicPage } from '../api/scheduler';
import { DatePickerField } from '../components/common/DatePickerField';
import { TimePickerField } from '../components/common/TimePickerField';
import { ZoomLogo } from '../components/common/ZoomLogo';
import { LoadingSpinner } from '../components/StatusAlerts';
import { useToast } from '../context/ToastContext';

export function PublicBookingPage() {
  const { slug } = useParams();
  const toast = useToast();

  const today = useMemo(() => new Date(), []);
  const defaultWin = useMemo(() => getDefaultScheduleWindow(today), [today]);

  const [pageInfo, setPageInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [slotDate, setSlotDate] = useState(() => defaultWin.date);
  const [slotTime, setSlotTime] = useState(() => defaultWin.startTime);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [confirmed, setConfirmed] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    getPublicPage(slug)
      .then((data) => {
        if (active) {
          setPageInfo(data);
        }
      })
      .catch((err) => {
        if (active) {
          setLoadError(extractApiError(err, 'This scheduling link is unavailable or inactive.'));
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!clientName.trim()) {
      errs.clientName = 'Your name is required';
    }
    if (!clientEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail.trim())) {
      errs.clientEmail = 'Please enter a valid email address';
    }
    const chosenDt = new Date(`${slotDate}T${slotTime}:00`);
    if (!slotDate || !slotTime || Number.isNaN(chosenDt.getTime())) {
      errs.startTime = 'Please select a valid date and time';
    } else if (chosenDt.getTime() < Date.now() - 30000) {
      errs.startTime = 'Booking slot cannot be in the past';
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      const booking = await createPublicBooking({
        slug,
        clientName: clientName.trim(),
        clientEmail: clientEmail.trim(),
        startTime: chosenDt.toISOString(),
      });
      setConfirmed(booking);
      toast.success('Time slot confirmed');
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to confirm booking.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#F7F8FA] px-4 py-8 text-[#111827] [color-scheme:light]">
      <div className="mx-auto max-w-lg rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-4">
          <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold text-[#111827]">
            <ZoomLogo size={28} decorative className="h-7 w-7" />
            <span>Sabha Scheduler</span>
          </Link>
          <span className="rounded-full bg-[#E6F0FF] px-3 py-1 text-xs font-semibold text-[#0B5CFF]">
            Public Booking
          </span>
        </div>

        {loading ? (
          <div className="py-16">
            <LoadingSpinner label="Loading booking page..." light />
          </div>
        ) : loadError ? (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-red-600">{loadError}</p>
            <Link
              to="/login"
              state={{ fromIntro: true }}
              className="mt-4 inline-flex min-h-[42px] items-center rounded-lg bg-[#0B5CFF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#094ED4]"
            >
              Sign in to Sabha
            </Link>
          </div>
        ) : confirmed ? (
          <div className="space-y-4 py-8 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-[#16A34A]" />
            <h1 className="text-xl font-bold text-[#111827]">Booking Confirmed</h1>
            <p className="text-sm text-[#6B7280]">
              You are booked with <strong>{pageInfo?.hostName || 'the host'}</strong> for{' '}
              <strong>{pageInfo?.title}</strong> on{' '}
              <strong>{new Date(confirmed.startTime).toLocaleString()}</strong>.
            </p>
            <button
              type="button"
              onClick={() => setConfirmed(null)}
              className="min-h-[42px] rounded-lg border border-[#E5E7EB] px-4 py-2 text-xs font-semibold text-[#111827] hover:bg-[#F7F8FA]"
            >
              Book another slot
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <h1 className="text-xl font-bold text-[#111827]">{pageInfo?.title}</h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-[#6B7280]">
                {pageInfo?.hostName && <span>Hosted by {pageInfo.hostName}</span>}
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-[#0B5CFF]" />
                  {pageInfo?.durationMinutes} minutes
                </span>
              </div>
            </div>

            <div>
              <label htmlFor="pub-name" className="block text-sm font-medium text-[#111827]">
                Your Name *
              </label>
              <input
                id="pub-name"
                type="text"
                value={clientName}
                onChange={(e) => {
                  setClientName(e.target.value);
                  if (errors.clientName) {
                    setErrors((prev) => ({ ...prev, clientName: '' }));
                  }
                }}
                placeholder="Jane Doe"
                className="mt-1 h-11 w-full rounded-xl border border-[#E5E7EB] bg-white px-3 text-sm font-medium text-[#111827] placeholder:font-normal placeholder:text-[#9CA3AF] transition hover:border-[#2D8CFF] focus:border-[#0B5CFF] focus:outline-none focus:ring-2 focus:ring-[#0B5CFF]/15"
              />
              {errors.clientName && <p className="mt-1 text-xs text-red-600">{errors.clientName}</p>}
            </div>

            <div>
              <label htmlFor="pub-email" className="block text-sm font-medium text-[#111827]">
                Email Address *
              </label>
              <input
                id="pub-email"
                type="email"
                value={clientEmail}
                onChange={(e) => {
                  setClientEmail(e.target.value);
                  if (errors.clientEmail) {
                    setErrors((prev) => ({ ...prev, clientEmail: '' }));
                  }
                }}
                placeholder="jane@example.com"
                className="mt-1 h-11 w-full rounded-xl border border-[#E5E7EB] bg-white px-3 text-sm font-medium text-[#111827] placeholder:font-normal placeholder:text-[#9CA3AF] transition hover:border-[#2D8CFF] focus:border-[#0B5CFF] focus:outline-none focus:ring-2 focus:ring-[#0B5CFF]/15"
              />
              {errors.clientEmail && <p className="mt-1 text-xs text-red-600">{errors.clientEmail}</p>}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="pub-date" className="block text-sm font-medium text-[#111827]">
                  Date *
                </label>
                <DatePickerField
                  id="pub-date"
                  value={slotDate}
                  min={formatLocalDateInput(new Date())}
                  onChange={setSlotDate}
                  ariaLabel="Choose booking date"
                />
              </div>
              <div>
                <label htmlFor="pub-time" className="block text-sm font-medium text-[#111827]">
                  Time *
                </label>
                <TimePickerField
                  id="pub-time"
                  value={slotTime}
                  minTime={
                    slotDate === formatLocalDateInput(new Date())
                      ? new Date().toTimeString().slice(0, 5)
                      : undefined
                  }
                  onChange={setSlotTime}
                  ariaLabel="Choose booking time"
                />
              </div>
            </div>
            {errors.startTime && <p className="text-xs text-red-600">{errors.startTime}</p>}

            <button
              type="submit"
              disabled={submitting}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0B5CFF] px-4 text-sm font-semibold text-white transition hover:bg-[#094ED4] disabled:opacity-50"
            >
              <CalendarIcon className="h-4 w-4" />
              {submitting ? 'Confirming...' : 'Confirm Booking'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
