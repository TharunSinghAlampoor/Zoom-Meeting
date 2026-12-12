/**
 * Animate UI / Lucide-inspired rounded icon library for the Zoom Meeting call interface.
 * Icons pair crisp 1.9px rounded SVG paths with subtle GPU hover/active micro-animations
 * activated by wrapping buttons with the `.zm-icon-trigger` class.
 */

export function MicIcon({ muted = false, className = 'h-5 w-5', style }) {
  if (muted) {
    return (
      <svg
        className={`zm-anim-pop ${className}`}
        style={style}
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M15 9.5V6a3 3 0 00-5.12-2.12M9 9.5v2.5a3 3 0 005.12 2.12"
        />
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M19 10v2a7 7 0 01-11.2 5.6M5 10v2a7 7 0 001.1 3.77M12 19v3M8.5 22h7"
        />
        <path strokeLinecap="round" strokeLinejoin="round" d="M3.5 3.5l17 17" />
      </svg>
    );
  }
  return (
    <svg
      className={`zm-anim-pop ${className}`}
      style={style}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.9}
      aria-hidden="true"
    >
      <rect x="9" y="2.75" width="6" height="11.5" rx="3" fill="currentColor" fillOpacity="0.16" />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M19 10.5V12a7 7 0 01-14 0v-1.5M12 19v3M8.5 22h7"
      />
    </svg>
  );
}

export function VideoCameraIcon({ off = false, className = 'h-5 w-5', style }) {
  if (off) {
    return (
      <svg
        className={`zm-anim-pop ${className}`}
        style={style}
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M10.5 6H14a2 2 0 012 2v2.2l4.4-2.5a.8.8 0 011.1.7v7.2a.8.8 0 01-1.1.7L16 14M5.5 6H5a2 2 0 00-2 2v8a2 2 0 002 2h9a2 2 0 001.9-.9"
        />
        <path strokeLinecap="round" strokeLinejoin="round" d="M3.5 3.5l17 17" />
      </svg>
    );
  }
  return (
    <svg
      className={`zm-anim-pop ${className}`}
      style={style}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.9}
      aria-hidden="true"
    >
      <rect x="2.75" y="6" width="13.5" height="12" rx="2.5" fill="currentColor" fillOpacity="0.16" />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M16.25 10.25l4.2-2.45a.85.85 0 011.3.73v6.94a.85.85 0 01-1.3.73l-4.2-2.45"
      />
    </svg>
  );
}

export function ScreenShareIcon({ active = false, className = 'h-5 w-5', style }) {
  return (
    <svg
      className={`zm-anim-lift ${className}`}
      style={style}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.9}
      aria-hidden="true"
    >
      <rect
        x="2.75"
        y="3.75"
        width="18.5"
        height="13"
        rx="2.5"
        fill="currentColor"
        fillOpacity={active ? '0.26' : '0.12'}
      />
      <path strokeLinecap="round" strokeLinejoin="round" d="M8.5 20.5h7M12 16.75v3.75" />
      {active ? (
        <rect x="9.5" y="7.75" width="5" height="5" rx="1" fill="currentColor" stroke="none" />
      ) : (
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 13V7.5m0 0l-2.75 2.75M12 7.5l2.75 2.75" />
      )}
    </svg>
  );
}

export function RecordIcon({ active = false, busy = false, className = 'h-5 w-5', style }) {
  if (busy) {
    return (
      <svg className={`${className} animate-spin`} style={style} fill="none" viewBox="0 0 24 24" aria-hidden="true">
        <circle className="opacity-25" cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" />
        <path className="opacity-90" fill="currentColor" d="M12 3a9 9 0 019 9h-2.5A6.5 6.5 0 0012 5.5V3z" />
      </svg>
    );
  }
  if (active) {
    return (
      <svg className={`zm-anim-pop ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} aria-hidden="true">
        <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.16" />
        <rect x="8.5" y="8.5" width="7" height="7" rx="1.5" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  return (
    <svg className={`zm-anim-pop ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4.5" style={{ color: 'var(--danger)' }} fill="currentColor" stroke="none" />
    </svg>
  );
}

export function UsersGroupIcon({ className = 'h-5 w-5', style }) {
  return (
    <svg className={`zm-anim-pop ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M15.75 19.5v-1.25a3.75 3.75 0 00-3.75-3.75H6.75A3.75 3.75 0 003 18.25v1.25M21 19.5v-1.25a3.5 3.5 0 00-2.6-3.38"
      />
      <circle cx="9.375" cy="7.75" r="3.5" fill="currentColor" fillOpacity="0.15" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M16.25 4.6a3.5 3.5 0 010 6.3" />
    </svg>
  );
}

export function ChatBubbleIcon({ className = 'h-5 w-5', style }) {
  return (
    <svg className={`zm-anim-pop ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="currentColor"
        fillOpacity="0.14"
        d="M12 3.75c5.1 0 9 3.35 9 7.5s-3.9 7.5-9 7.5c-1.45 0-2.83-.28-4.05-.78L3.75 19.75l1.15-3.65A6.92 6.92 0 013 11.25c0-4.15 3.9-7.5 9-7.5z"
      />
      <circle className="zm-anim-dot-1" cx="8.75" cy="11.25" r="1" fill="currentColor" stroke="none" />
      <circle className="zm-anim-dot-2" cx="12" cy="11.25" r="1" fill="currentColor" stroke="none" />
      <circle className="zm-anim-dot-3" cx="15.25" cy="11.25" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function GridIcon({ className = 'h-4 w-4', style }) {
  return (
    <svg className={`zm-anim-pop ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} aria-hidden="true">
      <rect x="3.75" y="3.75" width="7" height="7" rx="1.75" fill="currentColor" fillOpacity="0.16" />
      <rect x="13.25" y="3.75" width="7" height="7" rx="1.75" fill="currentColor" fillOpacity="0.16" />
      <rect x="3.75" y="13.25" width="7" height="7" rx="1.75" fill="currentColor" fillOpacity="0.16" />
      <rect x="13.25" y="13.25" width="7" height="7" rx="1.75" fill="currentColor" fillOpacity="0.16" />
    </svg>
  );
}

export function SpeakerLayoutIcon({ className = 'h-4 w-4', style }) {
  return (
    <svg className={`zm-anim-pop ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} aria-hidden="true">
      <rect x="3.5" y="4" width="17" height="10.5" rx="2" fill="currentColor" fillOpacity="0.16" />
      <rect x="3.5" y="17" width="4.75" height="3" rx="0.9" />
      <rect x="9.6" y="17" width="4.75" height="3" rx="0.9" />
      <rect x="15.75" y="17" width="4.75" height="3" rx="0.9" />
    </svg>
  );
}

export function PollBarsIcon({ className = 'h-5 w-5', style }) {
  return (
    <svg className={`zm-anim-lift ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} aria-hidden="true">
      <rect x="4" y="12.5" width="3.5" height="6.5" rx="1" fill="currentColor" fillOpacity="0.22" />
      <rect x="10.25" y="5" width="3.5" height="14" rx="1" fill="currentColor" fillOpacity="0.22" />
      <rect x="16.5" y="9" width="3.5" height="10" rx="1" fill="currentColor" fillOpacity="0.22" />
      <path strokeLinecap="round" d="M3 20.5h18" />
    </svg>
  );
}

export function ReactionSmileIcon({ className = 'h-5 w-5', style }) {
  return (
    <svg className={`zm-anim-wave ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.14" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M8.5 14.5s1.25 2 3.5 2 3.5-2 3.5-2M9 9.5h.01M15 9.5h.01" />
    </svg>
  );
}

export function HandRaisedIcon({ className = 'h-5 w-5', style }) {
  return (
    <svg className={`zm-anim-wave ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="currentColor"
        fillOpacity="0.14"
        d="M7.5 11.5V6.75a1.25 1.25 0 112.5 0V11m0-4.25V4.75a1.25 1.25 0 112.5 0V11m0-5.25a1.25 1.25 0 112.5 0v6.25m0-3.25a1.25 1.25 0 112.5 0v5.75a6 6 0 01-6 6h-1.25A5.75 5.75 0 015 15.75v-3.5a1.25 1.25 0 112.5 0v.75"
      />
    </svg>
  );
}

export function SettingsGearIcon({ className = 'h-5 w-5', style }) {
  return (
    <svg className={`zm-anim-gear ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
      />
      <circle cx="12" cy="12" r="3" fill="currentColor" fillOpacity="0.16" />
    </svg>
  );
}

export function LeaveRoomIcon({ className = 'h-5 w-5', style }) {
  return (
    <svg className={`zm-anim-exit ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9" />
    </svg>
  );
}

export function EndCallIcon({ className = 'h-5 w-5', style }) {
  return (
    <svg className={`zm-anim-pop ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3.5 15.5c4.75-4 12.25-4 17 0M6.5 16.5l-1.75 1.75a1 1 0 01-1.414 0l-.586-.586a1 1 0 010-1.414C5.5 13 9 11.5 12 11.5s6.5 1.5 9.25 4.75a1 1 0 010 1.414l-.586.586a1 1 0 01-1.414 0L17.5 16.5" />
    </svg>
  );
}

export function SendPlaneIcon({ className = 'h-4 w-4', style }) {
  return (
    <svg className={`zm-anim-exit ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5" />
    </svg>
  );
}

export function LockIcon({ locked = false, className = 'h-4 w-4', style }) {
  if (locked) {
    return (
      <svg className={`zm-anim-pop ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
      </svg>
    );
  }
  return (
    <svg className={`zm-anim-pop ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 10.5V6.75a4.5 4.5 0 119 0v3.75M3.75 21.75h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H3.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
    </svg>
  );
}

export function ShieldIcon({ className = 'h-4 w-4', style }) {
  return (
    <svg className={`zm-anim-pop ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" fill="currentColor" fillOpacity="0.16" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
    </svg>
  );
}

export function CheckIcon({ className = 'h-4 w-4', style }) {
  return (
    <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
    </svg>
  );
}

export function CloseXIcon({ className = 'h-4 w-4', style }) {
  return (
    <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
    </svg>
  );
}

export function UserRemoveIcon({ className = 'h-4 w-4', style }) {
  return (
    <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M22 10.5h-6m-2.25-4.125a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zM4 19.235v-.11a6.375 6.375 0 0112.75 0v.109A12.318 12.318 0 0110.374 21c-2.331 0-4.512-.645-6.374-1.766z" />
    </svg>
  );
}

export function ReturnMainRoomIcon({ className = 'h-4 w-4', style }) {
  return (
    <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 15L3 9m0 0l6-6M3 9h12a6 6 0 010 12h-3" />
    </svg>
  );
}

export function CrownIcon({ className = 'h-3.5 w-3.5', style }) {
  return (
    <svg className={className} style={style} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4.5 18h15l1.2-9.2-4.7 3.3L12 5.5 8 12.1 3.3 8.8 4.5 18zm.5 2a1 1 0 100 2h14a1 1 0 100-2H5z" />
    </svg>
  );
}

export function MoreVerticalIcon({ className = 'h-5 w-5', style }) {
  return (
    <svg className={className} style={style} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="5.5" r="1.75" />
      <circle cx="12" cy="12" r="1.75" />
      <circle cx="12" cy="18.5" r="1.75" />
    </svg>
  );
}

export function MoreHorizontalIcon({ className = 'h-4 w-4', style }) {
  return (
    <svg className={className} style={style} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="5.5" cy="12" r="1.75" />
      <circle cx="12" cy="12" r="1.75" />
      <circle cx="18.5" cy="12" r="1.75" />
    </svg>
  );
}

export function FullscreenIcon({ exit = false, className = 'h-4 w-4', style }) {
  if (exit) {
    return (
      <svg className={`zm-anim-pop ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
      </svg>
    );
  }
  return (
    <svg className={`zm-anim-pop ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </svg>
  );
}

export function CopyIcon({ className = 'h-3.5 w-3.5', style }) {
  return (
    <svg className={`zm-anim-pop ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
    </svg>
  );
}

export function PinIcon({ className = 'h-3.5 w-3.5', style }) {
  return (
    <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M16 3l5 5-3.5 3.5L19 16l-5-1.5L9 19.5V15l-4.5-4.5 4.5-1.5L12.5 5 16 3z" />
    </svg>
  );
}

export function SearchIcon({ className = 'h-4 w-4', style }) {
  return (
    <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M20 20l-3.5-3.5" />
    </svg>
  );
}

export function VolumeIcon({ className = 'h-4 w-4', style }) {
  return (
    <svg className={`zm-anim-pop ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12" />
    </svg>
  );
}

export function PauseIcon({ paused = false, className = 'h-4 w-4', style }) {
  if (paused) {
    return (
      <svg className={className} style={style} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M8 5v14l11-7-11-7z" />
      </svg>
    );
  }
  return (
    <svg className={className} style={style} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 5h4v14H6V5zm8 0h4v14h-4V5z" />
    </svg>
  );
}

export function PencilIcon({ className = 'h-4 w-4', style }) {
  return (
    <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l2.651 2.651M7.5 20.5L3 21l.5-4.5L15.232 4.768a2 2 0 012.828 0l1.172 1.172a2 2 0 010 2.828L7.5 20.5z" />
    </svg>
  );
}

export function DragHandleIcon({ className = 'h-4 w-4', style }) {
  return (
    <svg className={className} style={style} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="9" cy="6" r="1.5" />
      <circle cx="15" cy="6" r="1.5" />
      <circle cx="9" cy="12" r="1.5" />
      <circle cx="15" cy="12" r="1.5" />
      <circle cx="9" cy="18" r="1.5" />
      <circle cx="15" cy="18" r="1.5" />
    </svg>
  );
}

export function InviteMailIcon({ className = 'h-5 w-5', style }) {
  return (
    <svg className={`zm-anim-lift ${className}`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" />
    </svg>
  );
}

export function CaptionsIcon({ active = false, className = 'h-5 w-5', style }) {
  return (
    <svg
      className={`zm-anim-pop ${className}`}
      style={style}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.9}
      aria-hidden="true"
    >
      <rect
        x="2.75"
        y="5"
        width="18.5"
        height="14"
        rx="2.5"
        fill={active ? 'currentColor' : 'none'}
        fillOpacity={active ? '0.16' : undefined}
      />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M10.5 10.2a2.1 2.1 0 100 3.6M16.75 10.2a2.1 2.1 0 100 3.6"
      />
    </svg>
  );
}
