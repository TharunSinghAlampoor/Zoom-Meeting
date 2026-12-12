import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  LogOut,
  Plus,
  Search,
  Settings,
  Sparkles,
  User as UserIcon,
  Video as VideoIcon,
  X,
} from 'lucide-react';
import { globalSearch } from '../../api/search';
import { openMeetingInNewTab } from '../../api/meetings';
import { useAuth } from '../../hooks/useAuth';
import { ZoomLogo } from '../common/ZoomLogo';

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function TopBar({
  aiOpen,
  onToggleAi,
  onOpenSettings,
  onQuickAction,
  searchQuery,
  onSearchChange,
}) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const desktopSearchRef = useRef(null);
  const mobileSearchRef = useRef(null);
  const searchDropdownRef = useRef(null);
  const quickMenuRef = useRef(null);
  const avatarMenuRef = useRef(null);

  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState(null);

  const displayName = user?.fullName || user?.name || user?.email || 'User';

  useEffect(() => {
    const handleKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'e') {
        event.preventDefault();
        if (window.innerWidth >= 480) {
          desktopSearchRef.current?.focus();
        } else {
          setMobileSearchOpen(true);
          requestAnimationFrame(() => mobileSearchRef.current?.focus());
        }
      } else if (event.key === 'Escape') {
        setQuickMenuOpen(false);
        setAvatarMenuOpen(false);
        setMobileSearchOpen(false);
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const handleOutside = (event) => {
      if (quickMenuRef.current && !quickMenuRef.current.contains(event.target)) {
        setQuickMenuOpen(false);
      }
      if (avatarMenuRef.current && !avatarMenuRef.current.contains(event.target)) {
        setAvatarMenuOpen(false);
      }
      if (searchDropdownRef.current && !searchDropdownRef.current.contains(event.target)) {
        setSearchOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, []);

  const runSearch = async (rawQuery) => {
    const q = (rawQuery || '').trim();
    if (!q) {
      setSearchResults(null);
      setSearchOpen(false);
      return;
    }
    setSearchOpen(true);
    setSearching(true);
    try {
      const data = await globalSearch(q);
      setSearchResults(data);
    } catch {
      setSearchResults({ query: q, meetings: [], events: [], channels: [], assets: [] });
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    const q = (searchQuery || '').trim();
    if (!q) {
      setSearchResults(null);
      setSearchOpen(false);
      return undefined;
    }
    const timer = setTimeout(() => {
      runSearch(q);
    }, 240);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    runSearch(searchQuery);
  };

  const totalMatches = searchResults
    ? (searchResults.meetings?.length || 0) +
      (searchResults.events?.length || 0) +
      (searchResults.channels?.length || 0) +
      (searchResults.assets?.length || 0)
    : 0;

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-2 border-b border-[#E5E7EB] bg-[#ECEEF1] px-3 sm:px-4">
      {/* Left: Brand Logo & History navigation */}
      <div className="flex shrink-0 items-center gap-0.5">
        <Link
          to="/home"
          aria-label="Sabha Home"
          className="mr-1 inline-flex min-h-[48px] shrink-0 items-center rounded-xl px-1 py-1 transition hover:opacity-90 sm:mr-2.5 sm:px-1.5"
        >
          <ZoomLogo
            variant="horizontal"
            decorative
            emblemClassName="h-11 w-auto sm:h-12"
            wordmarkSizeClass="text-[21px] sm:text-[23px]"
            taglineSizeClass="text-[8.5px]"
          />
        </Link>
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Navigate back"
          className="hidden h-11 w-9 items-center justify-center rounded-lg text-[#6B7280] transition hover:bg-white/70 hover:text-[#111827] sm:flex"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => navigate(1)}
          aria-label="Navigate forward"
          className="hidden h-11 w-9 items-center justify-center rounded-lg text-[#6B7280] transition hover:bg-white/70 hover:text-[#111827] sm:flex"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => navigate('/meetings')}
          aria-label="Recent meetings history"
          title="Recent meetings"
          className="hidden h-11 w-9 items-center justify-center rounded-lg text-[#6B7280] transition hover:bg-white/70 hover:text-[#111827] sm:flex"
        >
          <Clock className="h-4 w-4" />
        </button>
      </div>

      {/* Center: Search + Search Button + Live Results Dropdown */}
      <div ref={searchDropdownRef} className="relative flex flex-1 justify-end px-0.5 min-[480px]:justify-center sm:px-4">
        <form onSubmit={handleSearchSubmit} className="relative hidden w-full max-w-[460px] min-[480px]:flex items-center">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
          <input
            ref={desktopSearchRef}
            type="search"
            value={searchQuery}
            onFocus={() => {
              if ((searchQuery || '').trim()) {
                setSearchOpen(true);
              }
            }}
            onChange={(e) => onSearchChange?.(e.target.value)}
            placeholder="Search meetings, events, chats, hub (Ctrl+E)"
            aria-label="Global search"
            className="h-9 w-full rounded-l-lg border border-r-0 border-[#E5E7EB] bg-white pl-9 pr-3 text-sm text-[#111827] placeholder:text-[#6B7280] transition focus:border-[#0B5CFF] focus:outline-none"
          />
          <button
            type="submit"
            aria-label="Search dashboard"
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-r-lg border border-[#0B5CFF] bg-[#0B5CFF] px-3 text-xs font-semibold text-white transition hover:bg-[#094ED4]"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Search</span>
          </button>
        </form>

        {searchOpen && (searchQuery || '').trim() && (
          <div
            role="region"
            aria-label="Search results"
            className="absolute left-1/2 top-11 z-50 max-h-[70vh] w-[min(92vw,460px)] -translate-x-1/2 overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-3 shadow-2xl"
          >
            <div className="mb-2 flex items-center justify-between border-b border-[#E5E7EB] pb-2 text-xs">
              <span className="font-semibold text-[#6B7280]">
                {searching ? 'Searching...' : `Results for "${searchQuery.trim()}"`}
              </span>
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Close search results"
                className="rounded px-2 py-0.5 text-[#6B7280] hover:bg-[#F2F3F5]"
              >
                Close
              </button>
            </div>

            {!searching && totalMatches === 0 ? (
              <p className="py-6 text-center text-sm text-[#6B7280]">
                No matching meetings, events, channels, or hub items found.
              </p>
            ) : (
              <div className="space-y-3 text-sm">
                {(searchResults?.meetings || []).length > 0 && (
                  <div>
                    <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#6B7280]">
                      Meetings
                    </p>
                    <div className="space-y-1">
                      {searchResults.meetings.map((m) => (
                        <button
                          key={`m-${m.id}`}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            if (m.status === 'ENDED') {
                              navigate('/meetings');
                            } else {
                              openMeetingInNewTab(m.meetingCode, navigate);
                            }
                          }}
                          className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left hover:bg-[#F7F8FA]"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-[#111827]">{m.title}</p>
                            <p className="text-xs tabular-nums text-[#6B7280]">
                              {m.meetingCode} &middot; {m.status}
                            </p>
                          </div>
                          <VideoIcon className="h-4 w-4 shrink-0 text-[#0B5CFF]" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {(searchResults?.events || []).length > 0 && (
                  <div>
                    <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#6B7280]">
                      Calendar Events
                    </p>
                    <div className="space-y-1">
                      {searchResults.events.map((ev) => (
                        <button
                          key={`e-${ev.id}`}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            navigate('/meetings');
                          }}
                          className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left hover:bg-[#F7F8FA]"
                        >
                          <p className="truncate font-medium text-[#111827]">{ev.title}</p>
                          <Calendar className="h-4 w-4 shrink-0 text-[#6B7280]" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {(searchResults?.channels || []).length > 0 && (
                  <div>
                    <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#6B7280]">
                      Team Chat
                    </p>
                    <div className="space-y-1">
                      {searchResults.channels.map((ch) => (
                        <button
                          key={`c-${ch.id}`}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            navigate('/chat');
                          }}
                          className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left hover:bg-[#F7F8FA]"
                        >
                          <p className="truncate font-medium text-[#111827]">#{ch.name}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {(searchResults?.assets || []).length > 0 && (
                  <div>
                    <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#6B7280]">
                      Hub
                    </p>
                    <div className="space-y-1">
                      {searchResults.assets.map((asset) => (
                        <button
                          key={`a-${asset.id}`}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            navigate(`/hub?q=${encodeURIComponent(asset.title)}`);
                          }}
                          className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left hover:bg-[#F7F8FA]"
                        >
                          <p className="truncate font-medium text-[#111827]">{asset.title}</p>
                          <span className="text-xs text-[#6B7280]">{asset.type}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            setMobileSearchOpen(true);
            requestAnimationFrame(() => mobileSearchRef.current?.focus());
          }}
          aria-label="Open search"
          className="flex h-11 w-11 items-center justify-center rounded-lg text-[#6B7280] hover:bg-white/70 min-[480px]:hidden"
        >
          <Search className="h-4 w-4" />
        </button>
      </div>

      {/* Expandable Search overlay for <480px */}
      {mobileSearchOpen && (
        <div className="fixed inset-x-0 top-0 z-50 flex h-14 items-center gap-2 border-b border-[#E5E7EB] bg-white px-3 min-[480px]:hidden">
          <form onSubmit={handleSearchSubmit} className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
            <input
              ref={mobileSearchRef}
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange?.(e.target.value)}
              placeholder="Search Workplace..."
              aria-label="Mobile global search"
              autoFocus
              className="h-10 w-full rounded-lg border border-[#0B5CFF] bg-[#F7F8FA] pl-9 pr-3 text-sm text-[#111827] focus:outline-none"
            />
          </form>
          <button
            type="button"
            onClick={() => setMobileSearchOpen(false)}
            aria-label="Close search"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-[#6B7280]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      {/* Right actions */}
      <div className="flex items-center gap-1 sm:gap-1.5">
        {/* + Quick Create */}
        <div ref={quickMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setQuickMenuOpen((prev) => !prev)}
            aria-label="Quick create"
            aria-expanded={quickMenuOpen}
            className="flex h-11 w-11 items-center justify-center rounded-lg text-[#111827] transition hover:bg-white/80"
          >
            <Plus className="h-5 w-5" />
          </button>

          {quickMenuOpen && (
            <div
              role="menu"
              aria-label="Quick create menu"
              className="absolute right-0 top-12 z-50 w-56 rounded-xl border border-[#E5E7EB] bg-white p-1.5 shadow-xl"
            >
              <button
                type="button"
                onClick={() => {
                  setQuickMenuOpen(false);
                  onQuickAction?.('instant-meeting');
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-[#111827] hover:bg-[#F7F8FA]"
              >
                New instant meeting
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuickMenuOpen(false);
                  navigate('/meetings?create=1');
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-[#111827] hover:bg-[#F7F8FA]"
              >
                Schedule calendar event
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuickMenuOpen(false);
                  navigate('/hub?type=NOTES');
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-[#111827] hover:bg-[#F7F8FA]"
              >
                Open My Notes
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuickMenuOpen(false);
                  navigate('/chat');
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-[#111827] hover:bg-[#F7F8FA]"
              >
                New Team Chat channel
              </button>
            </div>
          )}
        </div>

        {/* Calendar quick link */}
        <button
          type="button"
          onClick={() => navigate('/meetings')}
          aria-label="Open Meetings & Calendar"
          className="hidden h-11 w-11 items-center justify-center rounded-lg text-[#6B7280] transition hover:bg-white/80 hover:text-[#111827] sm:flex"
        >
          <Calendar className="h-5 w-5" />
        </button>

        {/* Workspace Summary Panel Toggle */}
        <button
          type="button"
          onClick={onToggleAi}
          aria-label="Toggle Workspace Summary"
          aria-pressed={aiOpen}
          title="Workspace Summary"
          className={`flex h-11 w-11 items-center justify-center rounded-lg transition ${
            aiOpen
              ? 'bg-[#E6F0FF] text-[#0B5CFF]'
              : 'text-[#6B7280] hover:bg-white/80 hover:text-[#111827]'
          }`}
        >
          <Sparkles className="h-5 w-5" />
        </button>

        {/* User Avatar Dropdown */}
        <div ref={avatarMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setAvatarMenuOpen((prev) => !prev)}
            aria-label="User profile menu"
            aria-expanded={avatarMenuOpen}
            className="relative flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/60"
          >
            {user?.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={displayName}
                className="h-8 w-8 rounded-full object-cover ring-1 ring-[#E5E7EB]"
              />
            ) : (
              <span
                className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold text-white"
                style={{ backgroundColor: 'var(--zm-avatar-bg, #0B5CFF)' }}
              >
                {getInitials(displayName)}
              </span>
            )}
            <span
              title="Online"
              className="absolute bottom-1.5 right-1.5 h-2.5 w-2.5 rounded-full border-2 border-[#ECEEF1] bg-[#10B981]"
            />
          </button>

          {avatarMenuOpen && (
            <div
              role="menu"
              aria-label="Account menu"
              className="absolute right-0 top-12 z-50 w-64 rounded-xl border border-[#E5E7EB] bg-white p-2 shadow-xl"
            >
              <div className="border-b border-[#E5E7EB] px-3 py-2.5">
                <p className="truncate text-sm font-semibold text-[#111827]">{displayName}</p>
                {user?.email && <p className="truncate text-xs text-[#6B7280]">{user.email}</p>}
              </div>

              <div className="mt-1 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setAvatarMenuOpen(false);
                    onOpenSettings?.('profile');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-[#111827] hover:bg-[#F7F8FA]"
                >
                  <UserIcon className="h-4 w-4 text-[#6B7280]" />
                  Edit Profile &amp; Photo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAvatarMenuOpen(false);
                    onOpenSettings?.('general');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-[#111827] hover:bg-[#F7F8FA]"
                >
                  <Settings className="h-4 w-4 text-[#6B7280]" />
                  Settings
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAvatarMenuOpen(false);
                    navigate('/meetings');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-[#111827] hover:bg-[#F7F8FA]"
                >
                  <Calendar className="h-4 w-4 text-[#6B7280]" />
                  Meetings &amp; Calendar
                </button>
              </div>

              <div className="my-1.5 border-t border-[#E5E7EB]" />

              <button
                type="button"
                onClick={() => {
                  setAvatarMenuOpen(false);
                  logout();
                  navigate('/login', { replace: true });
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-[#DC2626] hover:bg-red-50"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
