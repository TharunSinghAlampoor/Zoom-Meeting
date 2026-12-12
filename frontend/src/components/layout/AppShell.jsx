import { createContext, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { extractApiError } from '../../api/errors';
import { createMeeting, openMeetingInNewTab } from '../../api/meetings';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../context/ToastContext';
import { InviteModal } from '../InviteModal';
import { ShareMeetingModal } from '../ShareMeetingModal';
import { WorkplaceSettingsModal } from '../settings/WorkplaceSettingsModal';
import { AiCompanionPanel } from './AiCompanionPanel';
import { LeftRail } from './LeftRail';
import { TopBar } from './TopBar';

const WorkplaceLayoutContext = createContext(null);

export function useWorkplaceLayout() {
  return useContext(WorkplaceLayoutContext);
}

export function AppShell({ children, searchQuery = '', onSearchChange }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [aiOpen, setAiOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState('profile');
  const [quickShareMeeting, setQuickShareMeeting] = useState(null);
  const [quickInviteMeeting, setQuickInviteMeeting] = useState(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) {
      return undefined;
    }
    const mq = window.matchMedia('(min-width: 1280px)');
    const handleViewportThreshold = (event) => {
      setAiOpen(event.matches);
    };
    mq.addEventListener('change', handleViewportThreshold);
    return () => mq.removeEventListener('change', handleViewportThreshold);
  }, []);

  const handleQuickAction = async (action) => {
    if (action === 'instant-meeting') {
      try {
        const displayName = user?.fullName || user?.name || 'Instant Meeting';
        const created = await createMeeting({
          title: `${displayName}'s Instant Meeting`,
          waitingRoomEnabled: false,
          durationMinutes: 60,
          autoGeneratePasscode: true,
        });
        if (created?.hostPasscode) {
          toast.success(`Meeting ready · Passcode: ${created.hostPasscode}`, { duration: 7000 });
        }
        setQuickShareMeeting(created);
        openMeetingInNewTab(created.meetingCode, navigate);
      } catch (err) {
        toast.error(extractApiError(err, 'Unable to start instant meeting.'));
      }
    }
  };

  const [globalSearch, setGlobalSearch] = useState(searchQuery);
  const activeSearch = onSearchChange ? searchQuery : globalSearch;
  const handleSearch = onSearchChange || setGlobalSearch;

  const toggleAi = () => setAiOpen((prev) => !prev);

  const openSettings = (tab = 'profile') => {
    setSettingsTab(typeof tab === 'string' ? tab : 'profile');
    setSettingsOpen(true);
  };

  return (
    <WorkplaceLayoutContext.Provider value={{ aiOpen, setAiOpen, toggleAi, openSettings, searchQuery: activeSearch }}>
      <div className="zm-workplace-theme flex h-screen min-h-screen w-full flex-col overflow-hidden bg-[#F7F8FA] text-[#111827]">
        <TopBar
          aiOpen={aiOpen}
          onToggleAi={toggleAi}
          onOpenSettings={openSettings}
          onQuickAction={handleQuickAction}
          searchQuery={activeSearch}
          onSearchChange={handleSearch}
        />

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <LeftRail onOpenSettings={() => openSettings('profile')} />

          <main className="min-w-0 flex-1 overflow-y-auto pb-20 md:pb-0">{children}</main>

          <AiCompanionPanel open={aiOpen} onClose={() => setAiOpen(false)} />
        </div>

        <WorkplaceSettingsModal
          open={settingsOpen}
          initialTab={settingsTab}
          onClose={() => setSettingsOpen(false)}
        />

        <ShareMeetingModal
          open={Boolean(quickShareMeeting)}
          meeting={quickShareMeeting}
          onClose={() => setQuickShareMeeting(null)}
          onOpenEmailInvite={(m) => setQuickInviteMeeting(m)}
          onNavigate={navigate}
        />

        <InviteModal
          open={Boolean(quickInviteMeeting)}
          meeting={quickInviteMeeting}
          variant="dashboard"
          onClose={() => setQuickInviteMeeting(null)}
        />
      </div>
    </WorkplaceLayoutContext.Provider>
  );
}
