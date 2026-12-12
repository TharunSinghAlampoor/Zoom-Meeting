import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  CalendarClock,
  FolderKanban,
  Home,
  MessageSquare,
  Settings,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';

const NAV_ITEMS = [
  { key: 'home', label: 'Home', to: '/home', Icon: Home },
  { key: 'meetings', label: 'Meetings', to: '/meetings', Icon: Video },
  { key: 'chat', label: 'Chat', to: '/chat', Icon: MessageSquare },
  { key: 'scheduler', label: 'Scheduler', to: '/scheduler', Icon: CalendarClock },
  { key: 'hub', label: 'Hub', to: '/hub', Icon: FolderKanban },
];

export function LeftRail({ onOpenSettings }) {
  const { user } = useAuth();
  const [hoverLabel, setHoverLabel] = useState(null);

  return (
    <>
      {/* Tablet & Desktop Left Rail (72px wide) */}
      <aside
        aria-label="Primary navigation"
        className="hidden w-[72px] shrink-0 flex-col items-center justify-between border-r border-[#E5E7EB] bg-[#ECEEF1] py-3 md:flex"
      >
        <div className="flex w-full flex-col items-center gap-1.5 px-1.5">
          {NAV_ITEMS.map(({ key, label, to, Icon }) => (
            <NavLink
              key={key}
              to={to}
              title={label}
              aria-label={label}
              onMouseEnter={() => setHoverLabel(key)}
              onMouseLeave={() => setHoverLabel(null)}
              className={({ isActive }) =>
                `group relative flex min-h-[44px] w-full flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-center transition ${
                  isActive
                    ? 'bg-white text-[#0B5CFF] shadow-sm'
                    : 'bg-transparent text-[#6B7280] hover:bg-white/60 hover:text-[#111827]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    className={`h-5 w-5 ${
                      isActive ? 'text-[#0B5CFF]' : 'text-[#6B7280] group-hover:text-[#111827]'
                    }`}
                  />
                  <span
                    className={`hidden text-[11px] leading-tight lg:block ${
                      isActive ? 'font-semibold text-[#111827]' : 'font-medium text-[#6B7280]'
                    }`}
                  >
                    {label}
                  </span>
                  {hoverLabel === key && (
                    <span
                      role="tooltip"
                      className="pointer-events-none absolute left-[76px] z-40 hidden whitespace-nowrap rounded-md bg-[#111827] px-2 py-1 text-xs font-medium text-white shadow-md md:block lg:hidden"
                    >
                      {label}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          ))}

          {user?.isAdmin && (
            <NavLink
              to="/admin"
              title="Admin Console"
              aria-label="Admin Console"
              className={({ isActive }) =>
                `group relative flex min-h-[44px] w-full flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-center transition ${
                  isActive
                    ? 'bg-white text-[#0B5CFF] shadow-sm'
                    : 'bg-transparent text-[#6B7280] hover:bg-white/60 hover:text-[#111827]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <ShieldCheck
                    className={`h-5 w-5 ${
                      isActive ? 'text-[#0B5CFF]' : 'text-[#6B7280] group-hover:text-[#111827]'
                    }`}
                  />
                  <span className="hidden text-[11px] leading-tight lg:block">Admin</span>
                </>
              )}
            </NavLink>
          )}
        </div>

        {/* Settings pinned at bottom */}
        <div className="w-full px-1.5">
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Settings"
            title="Settings"
            className="group flex min-h-[44px] w-full flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-[#6B7280] transition hover:bg-white/60 hover:text-[#111827]"
          >
            <Settings className="h-5 w-5" />
            <span className="hidden text-[11px] font-medium lg:block">Settings</span>
          </button>
        </div>
      </aside>

      {/* Mobile Bottom Navigation Bar (<768px) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[#E5E7EB] bg-white px-1 pt-1 shadow-[0_-2px_10px_rgba(0,0,0,0.05)] md:hidden"
        style={{ paddingBottom: 'max(0.25rem, env(safe-area-inset-bottom, 0px))' }}
      >
        {NAV_ITEMS.map(({ key, label, to, Icon }) => (
          <NavLink
            key={key}
            to={to}
            aria-label={label}
            className={({ isActive }) =>
              `flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[11px] transition ${
                isActive ? 'font-semibold text-[#0B5CFF]' : 'font-medium text-[#6B7280]'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon className={`h-5 w-5 ${isActive ? 'text-[#0B5CFF]' : 'text-[#6B7280]'}`} />
                <span className="truncate">{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </>
  );
}
