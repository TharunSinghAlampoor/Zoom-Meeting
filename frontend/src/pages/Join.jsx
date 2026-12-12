import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, SlidersHorizontal, Video } from 'lucide-react';
import { extractApiError } from '../api/errors';
import { extractMeetingCode, getMeetingByCode } from '../api/meetings';
import { ZoomLogo } from '../components/common/ZoomLogo';
import { ErrorAlert, LoadingSpinner, MeetingStatusBadge } from '../components/StatusAlerts';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../hooks/useAuth';

export function Join() {
  const { user, isAuthenticated } = useAuth();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialCode = searchParams.get('code') || '';

  const [codeInput, setCodeInput] = useState(initialCode);
  const [meetingInfo, setMeetingInfo] = useState(null);
  const [lookupLoading, setLookupLoading] = useState(false);

  const [displayName, setDisplayName] = useState('');
  const [passcode, setPasscode] = useState('');
  const [needPasscodePrompt, setNeedPasscodePrompt] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');

  const lookupMeeting = useCallback(async (rawCode) => {
    const code = extractMeetingCode(rawCode);
    if (!code) {
      setError('Please enter a meeting code or paste a meeting link.');
      return null;
    }

    setError('');
    setLookupLoading(true);
    try {
      const info = await getMeetingByCode(code);
      setMeetingInfo(info);
      const isHostLookup = Boolean(
        isAuthenticated && user?.id != null && info?.hostId != null && Number(user.id) === Number(info.hostId)
      );
      setNeedPasscodePrompt(Boolean(info.passcodeRequired && !isHostLookup));
      return info;
    } catch (err) {
      setMeetingInfo(null);
      const message = extractApiError(err, 'Could not find a meeting with that code.');
      setError(message);
      toast.error(message);
      return null;
    } finally {
      setLookupLoading(false);
    }
  }, [isAuthenticated, toast, user?.id]);

  useEffect(() => {
    if (initialCode) {
      lookupMeeting(initialCode);
    }
  }, [initialCode, lookupMeeting]);

  const handleCodeChange = (value) => {
    setCodeInput(value);
    setError('');
    const extracted = extractMeetingCode(value);
    if (meetingInfo && extracted !== meetingInfo.meetingCode) {
      setMeetingInfo(null);
      setNeedPasscodePrompt(false);
      setPasscode('');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const code = extractMeetingCode(codeInput);
    if (!code) {
      setError('Please enter a meeting code or paste a meeting link.');
      return;
    }

    // Fetch meeting metadata first so we know whether passcode/lock/ended apply.
    let info = meetingInfo;
    if (!info || info.meetingCode !== code) {
      info = await lookupMeeting(code);
      if (!info) {
        return;
      }
      const isHostLookup = Boolean(
        isAuthenticated && user?.id != null && info?.hostId != null && Number(user.id) === Number(info.hostId)
      );
      if (info.passcodeRequired && !isHostLookup && !passcode.trim()) {
        return;
      }
      if (!isAuthenticated && !displayName.trim()) {
        return;
      }
    }

    if (info.status === 'ENDED') {
      setError('This meeting has already ended.');
      return;
    }
    if (info.locked) {
      setError('This meeting is currently locked by the host.');
      return;
    }
    const isHostUser = Boolean(
      isAuthenticated &&
        user?.id != null &&
        info?.hostId != null &&
        Number(user.id) === Number(info.hostId)
    );
    if (info.passcodeRequired && !isHostUser && !passcode.trim()) {
      setNeedPasscodePrompt(true);
      setError('This meeting requires a passcode.');
      return;
    }
    if (!isAuthenticated && !displayName.trim()) {
      setError('Please enter your display name to join as a guest.');
      return;
    }

    setJoining(true);
    try {
      navigate(`/meeting/${encodeURIComponent(info.meetingCode)}`, {
        state: {
          prefillDisplayName: !isAuthenticated ? displayName.trim() : '',
          prefillPasscode: passcode.trim(),
        },
      });
    } finally {
      setJoining(false);
    }
  };

  const resolvedCode = extractMeetingCode(codeInput);
  const canSubmitJoin = Boolean(meetingInfo && meetingInfo.meetingCode === resolvedCode);
  const userName = user?.fullName || user?.name || '';

  return (
    <div
      className={`zm-workplace-theme w-full bg-[#F7F8FA] text-[#111827] ${
        isAuthenticated ? 'min-h-full' : 'flex min-h-screen flex-col'
      }`}
    >
      {/* Sabha Workplace Public Header Bar for Guests */}
      {!isAuthenticated && (
        <header className="sticky top-0 z-30 border-b border-[#E5E7EB] bg-[#ECEEF1]/95 px-4 backdrop-blur-md sm:px-6 lg:px-10">
          <div className="mx-auto flex h-16 w-full max-w-[1440px] items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Link
                to="/"
                aria-label="Sabha Intro"
                className="inline-flex min-h-[44px] items-center px-1 py-0.5 transition hover:opacity-85"
              >
                <ZoomLogo
                  variant="horizontal"
                  decorative
                  emblemClassName="h-11 w-auto"
                  wordmarkSizeClass="text-[22px]"
                  taglineSizeClass="text-[8.5px]"
                />
              </Link>
              <span className="hidden rounded-full border border-[#E5E7EB] bg-white px-2.5 py-0.5 text-xs font-medium text-[#6B7280] sm:inline-flex">
                Workplace
              </span>
            </div>

            <div className="flex items-center gap-2 sm:gap-3">
              <Link
                to="/"
                className="hidden min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-[#6B7280] transition hover:bg-white/70 hover:text-[#111827] sm:inline-flex"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Intro</span>
              </Link>
              <Link
                to="/login"
                state={{ fromIntro: true }}
                className="inline-flex min-h-[38px] items-center rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-1.5 text-sm font-medium text-[#111827] shadow-xs transition hover:bg-[#F7F8FA]"
              >
                Sign in
              </Link>
              <Link
                to="/register"
                className="inline-flex min-h-[38px] items-center rounded-lg bg-[#0B5CFF] px-4 py-1.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#094ED4]"
              >
                Sign up
              </Link>
            </div>
          </div>
        </header>
      )}

      {/* Main Sabha Workplace Content Grid */}
      <main className="mx-auto flex w-full max-w-[1440px] flex-1 items-center px-4 py-8 sm:px-6 lg:px-10 lg:py-12">
        <div className="grid w-full grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
          {/* Left Column: Sabha Workplace Join Card */}
          <section
            aria-label="Join a meeting"
            className="mx-auto w-full max-w-xl rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-sm sm:p-8 lg:col-span-6 lg:max-w-none"
          >
            <div className="mb-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-1 text-xs font-semibold text-[#111827]">
                <ZoomLogo size={18} decorative className="h-[18px] w-[18px]" />
                <span>Sabha Workplace</span>
              </div>
              <h1 className="mt-3 text-2xl font-bold tracking-tight text-[#111827] sm:text-3xl">
                Join a Meeting
              </h1>
              <p className="mt-1.5 text-sm text-[#6B7280]">
                Enter a meeting ID (e.g. <span className="font-semibold tabular-nums text-[#111827]">123-456-7890</span>) or paste an invite link.
              </p>
            </div>

            <ErrorAlert message={error} light />

            <form onSubmit={handleSubmit} className="mt-5 space-y-5">
              <div>
                <label htmlFor="join-code" className="block text-sm font-medium text-[#111827]">
                  Meeting code or link
                </label>
                <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                  <input
                    id="join-code"
                    type="text"
                    value={codeInput}
                    onChange={(e) => handleCodeChange(e.target.value)}
                    placeholder="123-456-7890 or http://localhost:3000/join?code=..."
                    className="min-h-[44px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#0B5CFF] focus:outline-none focus:ring-2 focus:ring-[#0B5CFF]/20"
                  />
                  <button
                    type="button"
                    onClick={() => lookupMeeting(codeInput)}
                    disabled={lookupLoading || !codeInput.trim()}
                    className="min-h-[44px] shrink-0 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-5 py-2.5 text-sm font-semibold text-[#111827] transition hover:bg-[#ECEEF1] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {lookupLoading ? 'Checking...' : 'Check'}
                  </button>
                </div>
              </div>

              {lookupLoading && <LoadingSpinner size="sm" label="Looking up meeting details..." light />}

              {meetingInfo && (
                <div className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-[#111827]">{meetingInfo.title}</p>
                    <MeetingStatusBadge status={meetingInfo.status} light />
                  </div>
                  <p className="mt-1 text-xs text-[#6B7280]">
                    Host: {meetingInfo.hostName} &middot; Code:{' '}
                    <span className="font-semibold tabular-nums text-[#111827]">{meetingInfo.meetingCode}</span>
                  </p>
                  {meetingInfo.waitingRoomEnabled && (
                    <p className="mt-1.5 text-xs font-medium text-[#0B5CFF]">
                      Waiting room is enabled — the host will admit you.
                    </p>
                  )}
                </div>
              )}

              {isAuthenticated ? (
                <div className="rounded-xl border border-blue-200 bg-[#E6F0FF] px-4 py-3 text-xs text-[#0B5CFF]">
                  Joining as signed-in user <strong className="font-semibold text-[#111827]">{userName}</strong> ({user?.email})
                </div>
              ) : (
                <div>
                  <label htmlFor="join-name" className="block text-sm font-medium text-[#111827]">
                    Your display name <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="join-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Guest name shown in the meeting"
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#0B5CFF] focus:outline-none focus:ring-2 focus:ring-[#0B5CFF]/20"
                  />
                </div>
              )}

              {needPasscodePrompt && (
                <div>
                  <label htmlFor="join-passcode" className="block text-sm font-medium text-[#111827]">
                    Meeting passcode <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="join-passcode"
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter meeting passcode"
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#0B5CFF] focus:outline-none focus:ring-2 focus:ring-[#0B5CFF]/20"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={lookupLoading || joining}
                className="flex min-h-[46px] w-full items-center justify-center rounded-xl bg-[#0B5CFF] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#094ED4] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {joining ? (
                  <LoadingSpinner size="sm" label="Joining meeting..." light />
                ) : canSubmitJoin ? (
                  'Join Meeting'
                ) : (
                  'Continue'
                )}
              </button>
            </form>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] pt-4 text-sm text-[#6B7280]">
              {isAuthenticated ? (
                <Link to="/home" className="font-medium text-[#0B5CFF] hover:underline">
                  &larr; Back to Workplace Home
                </Link>
              ) : (
                <>
                  <Link to="/login" className="font-medium text-[#0B5CFF] hover:underline">
                    Sign in to host meetings
                  </Link>
                  <Link to="/register" className="font-medium text-[#111827] hover:text-[#0B5CFF]">
                    Create free account &rarr;
                  </Link>
                </>
              )}
            </div>
          </section>

          {/* Right Column: Sabha Workplace Readiness & Preview Card (desktop / laptop neat fill) */}
          <aside
            aria-label="Meeting readiness information"
            className="mx-auto w-full max-w-xl rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-sm sm:p-8 lg:col-span-6 lg:max-w-none"
          >
            <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#F5F5F7]">
              <img
                src="/images/landing/pillar-calling.webp"
                alt="Clean laptop display illustrating joining a Sabha Workplace meeting"
                width={960}
                height={540}
                loading="eager"
                className="aspect-video w-full bg-[#F5F5F7] object-cover"
              />
            </div>

            <div className="mt-6">
              <h2 className="text-base font-semibold text-[#111827]">
                Ready before you enter the room
              </h2>
              <p className="mt-1 text-sm text-[#6B7280]">
                Joining opens a clean audio and camera check first so you step in confident.
              </p>

              <ul className="mt-4 space-y-3">
                <li className="flex items-start gap-3 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-3.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E6F0FF] text-[#0B5CFF]">
                    <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-medium text-[#111827]">Device preview</p>
                    <p className="text-xs text-[#6B7280]">
                      Choose your camera, microphone, and speakers before turning on video.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-3.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E6F0FF] text-[#0B5CFF]">
                    <Video className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-medium text-[#111827]">No downloads required</p>
                    <p className="text-xs text-[#6B7280]">
                      Join right from your desktop or phone browser in one step.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-3.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E6F0FF] text-[#0B5CFF]">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-medium text-[#111827]">Protected entry</p>
                    <p className="text-xs text-[#6B7280]">
                      Supports waiting rooms and passcodes set by your meeting host.
                    </p>
                  </div>
                </li>
              </ul>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
