import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarCheck,
  Copy,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { extractApiError } from '../api/errors';
import { formatLocalDateInput, getDefaultScheduleWindow } from '../api/meetings';
import { createPage, createPublicBooking, getBookings, getPages } from '../api/scheduler';
import { DatePickerField } from '../components/common/DatePickerField';
import { EmptyState } from '../components/common/EmptyState';
import { Modal } from '../components/common/Modal';
import { TimePickerField } from '../components/common/TimePickerField';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../hooks/useAuth';

const NAV_ITEMS = [
  { key: 'booking-pages', label: 'Booking pages', Icon: CalendarCheck },
  { key: 'scheduled-bookings', label: 'Client bookings', Icon: Calendar },
];

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function SchedulerPage() {
  const { user } = useAuth();
  const toast = useToast();

  const [activeNav, setActiveNav] = useState('booking-pages');
  const [pages, setPages] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedPageBookings, setSelectedPageBookings] = useState(null);
  const [pageBookingsList, setPageBookingsList] = useState([]);
  const [loadingPageBookings, setLoadingPageBookings] = useState(false);

  const [searchOpen, setSearchOpen] = useState(false);
  const [pageSearch, setPageSearch] = useState('');

  // Create Booking Page modal
  const [createOpen, setCreateOpen] = useState(false);
  const [pageTitle, setPageTitle] = useState('');
  const [pageDuration, setPageDuration] = useState('30');
  const [formErrors, setFormErrors] = useState({});
  const [submittingPage, setSubmittingPage] = useState(false);

  const defaultSlotWindow = useMemo(() => getDefaultScheduleWindow(new Date()), []);
  const [bookModalPage, setBookModalPage] = useState(null);
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [slotDate, setSlotDate] = useState(() => defaultSlotWindow.date);
  const [slotTime, setSlotTime] = useState(() => defaultSlotWindow.startTime);
  const [bookingErrors, setBookingErrors] = useState({});
  const [submittingBooking, setSubmittingBooking] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [pageList, bookingList] = await Promise.all([getPages(), getBookings()]);
      setPages(pageList);
      setBookings(bookingList);
    } catch (err) {
      const msg = extractApiError(err, 'Failed to load Scheduler data.');
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const bookingsCountByPage = useMemo(() => {
    const map = new Map();
    bookings.forEach((b) => {
      map.set(b.bookingPageId, (map.get(b.bookingPageId) || 0) + 1);
    });
    return map;
  }, [bookings]);

  const filteredPages = useMemo(() => {
    const q = pageSearch.trim().toLowerCase();
    if (!q) return pages;
    return pages.filter((p) => `${p.title} ${p.slug}`.toLowerCase().includes(q));
  }, [pages, pageSearch]);

  const handleCreatePage = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!pageTitle.trim()) {
      errs.title = 'Title is required';
    }
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmittingPage(true);
    try {
      const created = await createPage({
        title: pageTitle.trim(),
        durationMinutes: Number(pageDuration),
      });
      toast.success(`Booking page created: ${created.slug}`);
      setCreateOpen(false);
      setPageTitle('');
      setPageDuration('30');
      await loadData();
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to create booking page.'));
    } finally {
      setSubmittingPage(false);
    }
  };

  const handleViewBookings = async (page) => {
    setSelectedPageBookings(page);
    setLoadingPageBookings(true);
    try {
      const list = await getBookings(page.id);
      setPageBookingsList(list);
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to load bookings for this page.'));
    } finally {
      setLoadingPageBookings(false);
    }
  };

  const handlePublicBookingSubmit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!clientName.trim()) errs.clientName = 'Client name is required';
    if (!clientEmail.trim()) errs.clientEmail = 'Client email is required';
    const slotDateTime = slotDate && slotTime ? `${slotDate}T${slotTime}:00` : '';
    if (!slotDate || !slotTime) {
      errs.startTime = 'Date and time are required';
    } else {
      const parsedSlot = new Date(slotDateTime);
      if (Number.isNaN(parsedSlot.getTime())) {
        errs.startTime = 'Please choose a valid date and time';
      } else if (parsedSlot.getTime() < Date.now() - 30000) {
        errs.startTime = 'Cannot book a meeting time in the past';
      }
    }
    setBookingErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmittingBooking(true);
    try {
      await createPublicBooking({
        bookingPageId: bookModalPage.id,
        clientName: clientName.trim(),
        clientEmail: clientEmail.trim(),
        startTime: new Date(slotDateTime).toISOString(),
      });
      toast.success('Booking confirmed');
      const pageRef = bookModalPage;
      setBookModalPage(null);
      setClientName('');
      setClientEmail('');
      await loadData();
      if (selectedPageBookings?.id === pageRef.id) {
        await handleViewBookings(pageRef);
      }
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to confirm booking.'));
    } finally {
      setSubmittingBooking(false);
    }
  };

  const displayName = user?.fullName || user?.name || 'User';

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#F7F8FA]">
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Left Sidebar (only real backend-backed sections) */}
        <aside className="flex shrink-0 flex-col justify-between border-b border-[#E5E7EB] bg-[#F2F3F5] p-3 md:w-[260px] md:border-b-0 md:border-r lg:w-[280px]">
          <div>
            <div className="flex items-center justify-between gap-2 px-1 pb-2">
              <h1 className="text-lg font-bold text-[#111827]">Scheduler</h1>
              <button
                type="button"
                onClick={() => {
                  setFormErrors({});
                  setCreateOpen(true);
                }}
                aria-label="Create booking page"
                className="flex h-10 w-10 min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-[#0B5CFF] text-white shadow-sm hover:bg-[#094ED4]"
              >
                <Plus className="h-5 w-5" />
              </button>
            </div>

            <nav
              aria-label="Scheduler navigation"
              className="mt-1 flex gap-1.5 overflow-x-auto pb-1 md:flex-col md:overflow-visible no-scrollbar"
            >
              {NAV_ITEMS.map(({ key, label, Icon }) => {
                const isActive = activeNav === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveNav(key)}
                    className={`flex min-h-[40px] shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition ${
                      isActive
                        ? 'bg-[#E6F0FF] font-semibold text-[#0B5CFF]'
                        : 'text-[#374151] hover:bg-white/70'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{label}</span>
                    </span>
                    <span className="text-xs font-medium text-[#6B7280]">
                      {key === 'booking-pages' ? pages.length : bookings.length}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="hidden items-center gap-2.5 rounded-xl bg-white p-2.5 shadow-sm ring-1 ring-[#E5E7EB] md:flex">
            {user?.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={displayName}
                className="h-7 w-7 rounded-full object-cover"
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

        {/* Main Content */}
        <section className="relative min-w-0 flex-1 overflow-y-auto bg-white p-4 sm:p-6">
          {activeNav === 'booking-pages' ? (
            <div className="mx-auto max-w-[960px] space-y-5">
              {/* Header Row */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] pb-4">
                <div>
                  <h2 className="text-base font-semibold text-[#111827]">
                    Booking Pages ({filteredPages.length})
                  </h2>
                  <p className="text-xs text-[#6B7280]">
                    Create and share personal scheduling links so guests can pick a time that fits.
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  {searchOpen && (
                    <input
                      type="search"
                      value={pageSearch}
                      onChange={(e) => setPageSearch(e.target.value)}
                      placeholder="Search schedules..."
                      aria-label="Search booking pages"
                      className="h-9 w-40 rounded-lg border border-[#E5E7EB] bg-[#F7F8FA] px-2.5 text-xs focus:border-[#0B5CFF] focus:outline-none"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setSearchOpen((prev) => !prev)}
                    aria-label="Search booking pages"
                    className="flex h-10 w-10 items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#F7F8FA]"
                  >
                    <Search className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={loadData}
                    aria-label="Refresh booking pages"
                    className="flex h-10 w-10 items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#F7F8FA]"
                  >
                    <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {/* List / Empty State */}
              {loading ? (
                <div className="space-y-3 py-4">
                  <div className="h-24 animate-pulse rounded-xl bg-[#F2F3F5]" />
                  <div className="h-24 animate-pulse rounded-xl bg-[#F2F3F5]" />
                </div>
              ) : error ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                  {error}
                </div>
              ) : filteredPages.length === 0 ? (
                <EmptyState
                  className="py-16"
                  illustration={
                    <svg viewBox="0 0 120 100" className="h-24 w-28" aria-hidden="true">
                      <path d="M22 44 L60 28 L98 44 L60 60 Z" fill="#DBEAFE" stroke="#0B5CFF" strokeWidth="2" />
                      <path d="M22 44 V76 L60 92 V60 Z" fill="#BFDBFE" stroke="#0B5CFF" strokeWidth="2" />
                      <path d="M98 44 V76 L60 92 V60 Z" fill="#93C5FD" stroke="#0B5CFF" strokeWidth="2" />
                      <path d="M22 44 L10 34 L48 18 L60 28 Z" fill="#EFF6FF" stroke="#0B5CFF" strokeWidth="2" />
                      <path d="M98 44 L110 34 L72 18 L60 28 Z" fill="#EFF6FF" stroke="#0B5CFF" strokeWidth="2" />
                    </svg>
                  }
                  title="No bookable schedules yet"
                  subtitle="There are no bookable schedules. Create your first schedule here!"
                  actionLabel="Create booking pages"
                  onAction={() => {
                    setFormErrors({});
                    setCreateOpen(true);
                  }}
                />
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {filteredPages.map((page) => {
                    const bookingCount = bookingsCountByPage.get(page.id) || 0;
                    const publicPath = `/book/${page.slug}`;
                    return (
                      <div
                        key={page.id}
                        className="flex flex-col justify-between rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-sm"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-base font-semibold text-[#111827]">{page.title}</h3>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                page.isActive
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-gray-100 text-gray-600'
                              }`}
                            >
                              {page.isActive ? 'Active' : 'Inactive'}
                            </span>
                          </div>
                          <p className="mt-1 text-xs font-medium text-[#0B5CFF]">
                            Shareable scheduling page
                          </p>
                          <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-[#6B7280]">
                            <span>{page.durationMinutes} min</span>
                            <span>&middot;</span>
                            <span>
                              {bookingCount} {bookingCount === 1 ? 'booking' : 'bookings'}
                            </span>
                          </div>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#E5E7EB] pt-3">
                          <button
                            type="button"
                            onClick={async () => {
                              await navigator.clipboard.writeText(
                                `${window.location.origin}${publicPath}`
                              );
                              toast.success('Copied booking link');
                            }}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F7F8FA]"
                          >
                            <Copy className="h-3.5 w-3.5" /> Copy link
                          </button>
                          <a
                            href={publicPath}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F7F8FA]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" /> Open page
                          </a>
                          <button
                            type="button"
                            onClick={() => handleViewBookings(page)}
                            className="min-h-[38px] rounded-lg bg-[#E6F0FF] px-3 py-1.5 text-xs font-semibold text-[#0B5CFF] hover:bg-[#DBEAFE]"
                          >
                            View Bookings ({bookingCount})
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const win = getDefaultScheduleWindow(new Date());
                              setSlotDate(win.date);
                              setSlotTime(win.startTime);
                              setBookingErrors({});
                              setBookModalPage(page);
                            }}
                            className="min-h-[38px] rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F7F8FA]"
                          >
                            Book Slot
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Filtered Page Bookings Panel */}
              {selectedPageBookings && (
                <div className="rounded-2xl border border-[#E5E7EB] bg-[#F7F8FA] p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#111827]">
                      Bookings for &ldquo;{selectedPageBookings.title}&rdquo;
                    </h3>
                    <button
                      type="button"
                      onClick={() => setSelectedPageBookings(null)}
                      className="text-xs font-medium text-[#0B5CFF] hover:underline"
                    >
                      Close list
                    </button>
                  </div>
                  {loadingPageBookings ? (
                    <div className="h-12 animate-pulse rounded-lg bg-white" />
                  ) : pageBookingsList.length === 0 ? (
                    <p className="text-xs text-[#6B7280]">No client bookings confirmed on this page yet.</p>
                  ) : (
                    <ul className="space-y-2">
                      {pageBookingsList.map((b) => (
                        <li
                          key={b.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5 text-xs"
                        >
                          <div>
                            <span className="font-semibold text-[#111827]">{b.clientName}</span>{' '}
                            <span className="text-[#6B7280]">({b.clientEmail})</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[#374151]">
                              {new Date(b.startTime).toLocaleString()}
                            </span>
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                              {b.status}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Global Client Bookings List */
            <div className="mx-auto max-w-[960px] space-y-5">
              <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-4">
                <div>
                  <h2 className="text-base font-semibold text-[#111827]">
                    Client Bookings ({bookings.length})
                  </h2>
                  <p className="text-xs text-[#6B7280]">
                    Confirmed reservations across all your booking pages
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadData}
                  aria-label="Refresh client bookings"
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#F7F8FA]"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {bookings.length === 0 ? (
                <EmptyState
                  className="py-16"
                  title="No bookings yet"
                  subtitle="Share a booking page link or click Book Slot on a booking page to create one."
                  actionLabel="View Booking pages"
                  onAction={() => setActiveNav('booking-pages')}
                />
              ) : (
                <ul className="space-y-2.5">
                  {bookings.map((b) => (
                    <li
                      key={b.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-4 text-xs"
                    >
                      <div>
                        <p className="text-sm font-semibold text-[#111827]">{b.bookingPageTitle}</p>
                        <p className="mt-0.5 text-[#6B7280]">
                          {b.clientName} ({b.clientEmail})
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[#374151]">
                          {new Date(b.startTime).toLocaleString()}
                        </span>
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700">
                          {b.status}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Create Booking Page Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Booking Page"
        subtitle="Generates a shareable public booking link."
        size="sm"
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
              form="scheduler-create-form"
              disabled={submittingPage}
              className="min-h-[44px] rounded-lg bg-[#0B5CFF] px-4 py-2 text-sm font-semibold text-white hover:bg-[#094ED4] disabled:opacity-50"
            >
              {submittingPage ? 'Creating...' : 'Create Page'}
            </button>
          </>
        }
      >
        <form id="scheduler-create-form" onSubmit={handleCreatePage} className="space-y-4">
          <div>
            <label htmlFor="sched-title" className="block text-sm font-medium text-[#111827]">
              Title *
            </label>
            <input
              id="sched-title"
              type="text"
              value={pageTitle}
              onChange={(e) => setPageTitle(e.target.value)}
              placeholder="30 Min Product Demo"
              className="mt-1 h-11 w-full rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
              autoFocus
            />
            {formErrors.title && <p className="mt-1 text-xs text-red-600">{formErrors.title}</p>}
          </div>

          <div>
            <label htmlFor="sched-duration" className="block text-sm font-medium text-[#111827]">
              Duration Minutes *
            </label>
            <select
              id="sched-duration"
              value={pageDuration}
              onChange={(e) => setPageDuration(e.target.value)}
              className="mt-1 h-11 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
            >
              <option value="15">15 minutes</option>
              <option value="30">30 minutes</option>
              <option value="45">45 minutes</option>
              <option value="60">60 minutes</option>
            </select>
          </div>
        </form>
      </Modal>

      {/* Public Booking Form Modal */}
      <Modal
        open={Boolean(bookModalPage)}
        onClose={() => setBookModalPage(null)}
        title={`Book "${bookModalPage?.title || ''}"`}
        subtitle="Enter guest details to reserve an upcoming meeting time slot."
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setBookModalPage(null)}
              className="min-h-[44px] rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-sm font-medium text-[#374151] hover:bg-[#F7F8FA]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="public-booking-form"
              disabled={submittingBooking}
              className="min-h-[44px] rounded-lg bg-[#0B5CFF] px-4 py-2 text-sm font-semibold text-white hover:bg-[#094ED4] disabled:opacity-50"
            >
              {submittingBooking ? 'Confirming...' : 'Confirm Booking'}
            </button>
          </>
        }
      >
        <form id="public-booking-form" onSubmit={handlePublicBookingSubmit} className="space-y-4">
          <div>
            <label htmlFor="bk-name" className="block text-sm font-medium text-[#111827]">
              Client Name *
            </label>
            <input
              id="bk-name"
              type="text"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Jane Client"
              className="mt-1 h-11 w-full rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
            />
            {bookingErrors.clientName && (
              <p className="mt-1 text-xs text-red-600">{bookingErrors.clientName}</p>
            )}
          </div>
          <div>
            <label htmlFor="bk-email" className="block text-sm font-medium text-[#111827]">
              Client Email *
            </label>
            <input
              id="bk-email"
              type="email"
              value={clientEmail}
              onChange={(e) => setClientEmail(e.target.value)}
              placeholder="jane@example.com"
              className="mt-1 h-11 w-full rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
            />
            {bookingErrors.clientEmail && (
              <p className="mt-1 text-xs text-red-600">{bookingErrors.clientEmail}</p>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="bk-date" className="block text-sm font-medium text-[#111827]">
                Slot Date *
              </label>
              <DatePickerField
                id="bk-date"
                value={slotDate}
                min={formatLocalDateInput(new Date())}
                onChange={setSlotDate}
                ariaLabel="Choose slot date"
              />
            </div>
            <div>
              <label htmlFor="bk-time" className="block text-sm font-medium text-[#111827]">
                Slot Time *
              </label>
              <TimePickerField
                id="bk-time"
                value={slotTime}
                minTime={
                  slotDate === formatLocalDateInput(new Date())
                    ? new Date().toTimeString().slice(0, 5)
                    : undefined
                }
                onChange={setSlotTime}
                ariaLabel="Choose slot time"
              />
            </div>
          </div>
          {bookingErrors.startTime && (
            <p className="-mt-2 text-xs text-red-600">{bookingErrors.startTime}</p>
          )}
        </form>
      </Modal>
    </div>
  );
}
