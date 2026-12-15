import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { extractApiError } from '../api/errors';
import {
  assignBreakoutParticipant,
  broadcastBreakoutMessage,
  buildMeetingInviteLink,
  closeBreakoutRooms,
  createBreakoutRooms,
  createPoll,
  endMeeting,
  endPoll,
  exportPollCsv,
  fetchLiveKitToken,
  getActiveRecording,
  getBreakoutRooms,
  getChatHistory,
  getMeetingByCode,
  getPollResults,
  getWaitingParticipants,
  joinBreakoutRoomAsHost,
  joinMeeting,
  launchPoll,
  listPolls,
  openBreakoutRooms,
  sharePollResults,
  startRecording,
  stopRecording,
  updateMeeting,
  votePoll,
} from '../api/meetings';
import { BottomToolbar } from '../components/meeting/BottomToolbar';
import { BreakoutPanel } from '../components/meeting/BreakoutPanel';
import { CloseXIcon } from '../components/meeting/CallIcons';
import { ChatPanel } from '../components/meeting/ChatPanel';
import { EndMeetingDialog } from '../components/meeting/EndMeetingDialog';
import { InviteModal } from '../components/InviteModal';
import { FloatingShareBar } from '../components/meeting/FloatingShareBar';
import { MeetingEndedScreen } from '../components/meeting/MeetingEndedScreen';
import { MeetingSettingsModal } from '../components/meeting/MeetingSettingsModal';
import { HostControlsModal, ParticipantsPanel } from '../components/meeting/ParticipantsPanel';
import {
  ActivePollBanner,
  isPollLive,
  PollsPanel,
  SharedPollResultsModal,
} from '../components/meeting/PollsPanel';
import { PreJoinScreen } from '../components/meeting/PreJoinScreen';
import { MeetingHeader } from '../components/meeting/MeetingHeader';
import { VideoGrid } from '../components/meeting/VideoGrid';
import { WaitingRoomScreen } from '../components/meeting/WaitingRoomScreen';
import { WorkplaceSettingsModal } from '../components/settings/WorkplaceSettingsModal';
import { ErrorAlert } from '../components/StatusAlerts';
import {
  computeMeetingSecurityCode,
  createIdentityKeyPair,
  decryptE2eeText,
  derivePeerSharedKey,
  encryptE2eeText,
  generateRoomAesKey,
  getEnvelopeScopeTag,
  importRoomAesKey,
  isE2eeEnvelope,
} from '../utils/e2ee';

function playNotificationTone(frequency = 660) {
  try {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) {
      return;
    }
    const ctx = new Ctor();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency, ctx.currentTime);
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.17);
    setTimeout(() => ctx.close().catch(() => {}), 250);
  } catch {
    // Ignore Web Audio errors when autoplay is blocked.
  }
}
import { useToast } from '../context/ToastContext';
import { useAuth } from '../hooks/useAuth';
import { useLiveCaptions } from '../hooks/useLiveCaptions';
import { useMediaDevices } from '../hooks/useMediaDevices';
import { useProcessedVideoStream } from '../hooks/useProcessedVideoStream';
import { cuesToWebVtt } from '../utils/vttSubtitles';
import { announceRecordingVoice, stopVoiceAnnouncements } from '../utils/voiceAnnouncements';
import { useMeetingRecorder } from '../hooks/useMeetingRecorder';
import { useMediaEngine } from '../hooks/useMediaEngine';
import { useSignaling } from '../hooks/useSignaling';

function computeBreakoutScope(participantList, breakoutState, myParticipantId) {
  const assignedMap = new Map();
  let myRoom = null;
  if (breakoutState?.open && Array.isArray(breakoutState.rooms)) {
    breakoutState.rooms.forEach((room) => {
      (room.participants || []).forEach((bp) => {
        assignedMap.set(Number(bp.participantId), room);
        if (myParticipantId != null && Number(bp.participantId) === Number(myParticipantId)) {
          myRoom = room;
        }
      });
    });
  }

  const visible = breakoutState?.open
    ? participantList.filter((p) => {
        const assigned = assignedMap.get(Number(p.id));
        return myRoom ? assigned?.id === myRoom.id : !assigned;
      })
    : participantList;

  return { visible, myRoom };
}

function AnnotationCanvasOverlay({ active, onClose }) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !active) {
      return undefined;
    }
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [active]);

  if (!active) {
    return null;
  }

  const drawPoint = (e, moveTo = false) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) {
      return;
    }
    ctx.strokeStyle = '#EB3941';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    if (moveTo) {
      ctx.beginPath();
      ctx.moveTo(e.clientX, e.clientY);
    } else {
      ctx.lineTo(e.clientX, e.clientY);
      ctx.stroke();
    }
  };

  return (
    <div className="fixed inset-0 z-35">
      <canvas
        ref={canvasRef}
        aria-label="Screen share annotation canvas"
        className="h-full w-full cursor-crosshair"
        onPointerDown={(e) => {
          drawingRef.current = true;
          drawPoint(e, true);
        }}
        onPointerMove={(e) => {
          if (drawingRef.current) {
            drawPoint(e, false);
          }
        }}
        onPointerUp={() => {
          drawingRef.current = false;
        }}
      />
      <div className="fixed bottom-20 left-1/2 z-40 flex -translate-x-1/2 gap-2">
        <button
          type="button"
          onClick={() => {
            const c = canvasRef.current;
            c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
          }}
          className="zm-btn-secondary px-3 py-1.5 text-xs"
        >
          Clear Ink
        </button>
        <button type="button" onClick={onClose} className="zm-btn-primary px-3 py-1.5 text-xs">
          Done Annotating
        </button>
      </div>
    </div>
  );
}

export function MeetingPage() {
  const { code } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isAuthenticated, preferences, updatePreferences } = useAuth();
  const toast = useToast();

  // Keep joinToken strictly in React memory (never localStorage or sessionStorage).
  const [joinSession, setJoinSession] = useState(null);
  const [admittedSession, setAdmittedSession] = useState(null);
  const [hostPasscode, setHostPasscode] = useState('');
  const [passcodeBusy, setPasscodeBusy] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState('');

  const [meetingInfo, setMeetingInfo] = useState(null);
  const [meetingLoading, setMeetingLoading] = useState(true);
  const [meetingError, setMeetingError] = useState('');

  const [participants, setParticipants] = useState([]);
  const [waitingUsers, setWaitingUsers] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [systemMessages, setSystemMessages] = useState([]);
  const [loadingChatHistory, setLoadingChatHistory] = useState(false);
  const [reactionsByParticipant, setReactionsByParticipant] = useState({});

  const [activeRecording, setActiveRecording] = useState(null);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [recordingPaused, setRecordingPaused] = useState(false);
  const [recordingSaving, setRecordingSaving] = useState(false);
  const [recordingStatus, setRecordingStatus] = useState('idle'); // 'idle' | 'recording' | 'paused' | 'saving' | 'saved'
  const recordingStatusRef = useRef(recordingStatus);
  recordingStatusRef.current = recordingStatus;
  const savedResetTimerRef = useRef(null);
  const pauseStartedAtRef = useRef(null);
  const pausedMsRef = useRef(0);
  const recordingUploadPromiseRef = useRef(null);
  const activeRecordingRef = useRef(activeRecording);
  activeRecordingRef.current = activeRecording;
  const recordingPausedRef = useRef(recordingPaused);
  recordingPausedRef.current = recordingPaused;
  const recordedCueChunksRef = useRef([]);
  const [captionsEnabled, setCaptionsEnabled] = useState(
    () => preferences?.video?.liveCaptionsEnabled !== false
  );
  const [subtitleSize, setSubtitleSize] = useState(
    () => preferences?.video?.subtitleSize || 'small'
  );
  const [liveCaptionBanner, setLiveCaptionBanner] = useState(null);
  const liveCaptionTimerRef = useRef(null);
  const [breakoutState, setBreakoutState] = useState({ meetingCode: code, open: false, rooms: [] });
  const [activeBreakoutSession, setActiveBreakoutSession] = useState(null);
  const [breakoutBusy, setBreakoutBusy] = useState(false);
  const [breakoutBroadcastBanner, setBreakoutBroadcastBanner] = useState('');
  const [polls, setPolls] = useState([]);
  const [pollsBusy, setPollsBusy] = useState(false);
  const [detailedResultsByPoll, setDetailedResultsByPoll] = useState({});
  const [sharedPollResults, setSharedPollResults] = useState(null);
  const [dismissedPollBannerIds, setDismissedPollBannerIds] = useState([]);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const [viewMode, setViewMode] = useState('gallery'); // 'gallery' | 'speaker'
  const [spotlightId, setSpotlightId] = useState(null);
  const [pinnedParticipantId, setPinnedParticipantId] = useState(null);
  const [activePanel, setActivePanel] = useState(null); // null | 'participants' | 'chat' | 'breakout' | 'polls'
  const [privateChatTarget, setPrivateChatTarget] = useState(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [unreadPrivateCount, setUnreadPrivateCount] = useState(0);

  const [meetingLocked, setMeetingLocked] = useState(false);
  const [waitingRoomEnabled, setWaitingRoomEnabled] = useState(false);
  const [mutedByHost, setMutedByHost] = useState(false);
  const [togglingSettings, setTogglingSettings] = useState(false);
  const [endingMeeting, setEndingMeeting] = useState(false);
  const [endDialogOpen, setEndDialogOpen] = useState(false);
  const [hostControlsOpen, setHostControlsOpen] = useState(false);
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fullPrefsOpen, setFullPrefsOpen] = useState(false);
  const [e2eeSecurityCode, setE2eeSecurityCode] = useState('');
  const [e2eeVerifiedPeersCount, setE2eeVerifiedPeersCount] = useState(0);
  const e2eeIdentityRef = useRef(null);
  const e2eePeerPublicJwksRef = useRef(new Map());
  const e2eePeerSharedKeysRef = useRef(new Map());
  const e2eeRoomKeyRef = useRef(null);
  const e2eeHostRoomRawRef = useRef(null);
  const e2eeSentToPeersRef = useRef(new Set());
  const autoJoinedBreakoutRef = useRef(false);
  const rosterCacheRef = useRef(new Map());
  const prefsRef = useRef(preferences);
  prefsRef.current = preferences;
  const waitingUsersRef = useRef(waitingUsers);
  waitingUsersRef.current = waitingUsers;

  const [noticeBanner, setNoticeBanner] = useState('');
  const [endedReason, setEndedReason] = useState('');
  const [recordingElapsedSeconds, setRecordingElapsedSeconds] = useState(0);
  const pendingHostRollbacksRef = useRef([]);

  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isSharePaused, setIsSharePaused] = useState(false);
  const [isAnnotating, setIsAnnotating] = useState(false);

  const shellRef = useRef(null);
  const hideTimerRef = useRef(null);
  const media = useMediaDevices();
  const recorder = useMeetingRecorder();
  const activePanelRef = useRef(activePanel);
  activePanelRef.current = activePanel;
  const activeBreakoutSessionRef = useRef(activeBreakoutSession);
  activeBreakoutSessionRef.current = activeBreakoutSession;
  const prevParticipantsMapRef = useRef(new Map());
  const localStopPendingRef = useRef(false);
  const lastBreakoutRoomIdRef = useRef(null);
  const lastBroadcastRef = useRef({ text: '', ts: 0 });
  const lastPollNoticeRef = useRef({ key: '', ts: 0 });
  const pendingLocalReactionsRef = useRef([]);
  const reactionTimersRef = useRef(new Set());
  const lastReactionDisconnectNoticeRef = useRef(0);

  const appendSystemMessage = useCallback((content) => {
    if (!content) {
      return;
    }
    setSystemMessages((prev) => [
      ...prev.slice(-49),
      {
        id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        content,
        sentAt: new Date().toISOString(),
        isSystem: true,
      },
    ]);
  }, []);

  const markUserActivity = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
    }
    hideTimerRef.current = setTimeout(() => {
      setControlsVisible(false);
    }, 3000);
  }, []);

  useEffect(() => {
    if (joinSession?.status === 'ADMITTED') {
      markUserActivity();
    }
    return () => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }
    };
  }, [joinSession?.status, markUserActivity]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (shellRef.current?.requestFullscreen) {
        await shellRef.current.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial on restricted environments.
    }
  }, []);

  useEffect(() => () => stopVoiceAnnouncements(), []);

  useEffect(() => {
    const audioTracks = media.localStream?.getAudioTracks?.() || [];
    audioTracks.forEach((track) => {
      track.applyConstraints?.({
        noiseSuppression: Boolean(preferences?.audio?.noiseSuppression ?? true),
        echoCancellation: Boolean(preferences?.audio?.echoCancellation ?? true),
      }).catch(() => {});
    });
  }, [media.localStream, preferences?.audio?.noiseSuppression, preferences?.audio?.echoCancellation]);

  useEffect(() => {
    if (!activeRecording) {
      setRecordingElapsedSeconds(0);
      pauseStartedAtRef.current = null;
      pausedMsRef.current = 0;
      return undefined;
    }
    if (recordingPaused) {
      if (pauseStartedAtRef.current == null) {
        pauseStartedAtRef.current = Date.now();
      }
      return undefined;
    }
    if (pauseStartedAtRef.current != null) {
      pausedMsRef.current += Math.max(0, Date.now() - pauseStartedAtRef.current);
      pauseStartedAtRef.current = null;
    }
    const startMs = activeRecording.startedAt
      ? new Date(activeRecording.startedAt).getTime()
      : Date.now();
    const baseStart = Number.isNaN(startMs) ? Date.now() : startMs;
    const computeElapsed = () =>
      Math.max(0, Math.floor((Date.now() - baseStart - pausedMsRef.current) / 1000));
    setRecordingElapsedSeconds(computeElapsed());
    const id = setInterval(() => setRecordingElapsedSeconds(computeElapsed()), 1000);
    return () => clearInterval(id);
  }, [activeRecording, recordingPaused]);

  const announce = useCallback((text) => {
    if (!text) {
      return;
    }
    setLiveAnnouncement('');
    requestAnimationFrame(() => setLiveAnnouncement(text));
  }, []);

  const lookupMeeting = useCallback(async () => {
    setMeetingLoading(true);
    setMeetingError('');
    try {
      const data = await getMeetingByCode(code);
      setMeetingInfo(data);
      setMeetingLocked(Boolean(data.locked));
      setWaitingRoomEnabled(Boolean(data.waitingRoomEnabled));
    } catch (err) {
      const message = extractApiError(err, 'Unable to load meeting information.');
      setMeetingError(message);
      toast.error(message);
    } finally {
      setMeetingLoading(false);
    }
  }, [code, toast]);

  useEffect(() => {
    return () => {
      if (savedResetTimerRef.current) {
        clearTimeout(savedResetTimerRef.current);
      }
    };
  }, []);

  const markRecordingSaved = useCallback(
    (showActionToast = true) => {
      if (recordingStatusRef.current === 'saved') {
        return;
      }
      recordingStatusRef.current = 'saved';
      setActiveRecording(null);
      setRecordingBusy(false);
      setRecordingPaused(false);
      setRecordingSaving(false);
      pauseStartedAtRef.current = null;
      pausedMsRef.current = 0;
      setRecordingStatus('saved');
      if (showActionToast) {
        if (prefsRef.current?.notifications?.permissionRecording !== false) {
          toast.success('Recording saved', {
            actionLabel: 'View',
            actionTo: '/home?recordings=1',
            duration: 8000,
          });
        }
      } else if (prefsRef.current?.notifications?.permissionRecording !== false) {
        toast.info('Meeting recording stopped');
      }
      if (savedResetTimerRef.current) {
        clearTimeout(savedResetTimerRef.current);
      }
      savedResetTimerRef.current = setTimeout(() => {
        setRecordingStatus((curr) => (curr === 'saved' ? 'idle' : curr));
      }, 3000);
    },
    [toast]
  );

  useEffect(() => {
    setJoinSession(null);
    setAdmittedSession(null);
    setEndedReason('');
    setParticipants([]);
    setWaitingUsers([]);
    setChatMessages([]);
    setSystemMessages([]);
    setActiveRecording(null);
    setRecordingPaused(false);
    setRecordingSaving(false);
    pauseStartedAtRef.current = null;
    pausedMsRef.current = 0;
    recordingStatusRef.current = 'idle';
    setRecordingStatus('idle');
    setBreakoutState({ meetingCode: code, open: false, rooms: [] });
    setActiveBreakoutSession(null);
    setBreakoutBroadcastBanner('');
    setPolls([]);
    setDetailedResultsByPoll({});
    setSharedPollResults(null);
    setDismissedPollBannerIds([]);
    setReactionsByParticipant({});
    pendingLocalReactionsRef.current = [];
    reactionTimersRef.current.forEach((timerId) => clearTimeout(timerId));
    reactionTimersRef.current.clear();
    prevParticipantsMapRef.current = new Map();
    rosterCacheRef.current = new Map();
    autoJoinedBreakoutRef.current = false;
    lastBreakoutRoomIdRef.current = null;
    lookupMeeting();
  }, [code, lookupMeeting]);

  const showNotice = useCallback((text) => {
    setNoticeBanner(text);
    setTimeout(() => {
      setNoticeBanner((curr) => (curr === text ? '' : curr));
    }, 4000);
  }, []);

  const applyMyBreakoutAssignment = useCallback(
    (assignment) => {
      if (!assignment || !assignment.roomId) {
        setActiveBreakoutSession(null);
        lastBreakoutRoomIdRef.current = null;
        return;
      }
      setActiveBreakoutSession(assignment);
      if (Number(lastBreakoutRoomIdRef.current) !== Number(assignment.roomId)) {
        lastBreakoutRoomIdRef.current = assignment.roomId;
        toast.info(`You're being moved to ${assignment.roomName}`);
        announce(`Moving to ${assignment.roomName}`);
      }
    },
    [announce, toast]
  );

  const showBreakoutBroadcast = useCallback(
    (rawText) => {
      const trimmed = (rawText || '').trim();
      if (!trimmed) {
        return;
      }
      const now = Date.now();
      if (lastBroadcastRef.current.text === trimmed && now - lastBroadcastRef.current.ts < 3000) {
        return;
      }
      lastBroadcastRef.current = { text: trimmed, ts: now };
      setBreakoutBroadcastBanner(trimmed);
      toast.info(`Host broadcast: ${trimmed}`);
      announce(`Host broadcast: ${trimmed}`);
    },
    [announce, toast]
  );

  useEffect(
    () => () => {
      reactionTimersRef.current.forEach((timerId) => clearTimeout(timerId));
      reactionTimersRef.current.clear();
    },
    []
  );

  const addReactionBubble = useCallback((participantId, emoji) => {
    const key = String(participantId);
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const offsetX = Math.round((Math.random() - 0.5) * 84);
    setReactionsByParticipant((prev) => ({
      ...prev,
      [key]: [...(prev[key] || []).slice(-19), { id, emoji, offsetX }],
    }));
    const timerId = setTimeout(() => {
      reactionTimersRef.current.delete(timerId);
      setReactionsByParticipant((prev) => {
        const list = (prev[key] || []).filter((r) => r.id !== id);
        if (list.length === 0) {
          const next = { ...prev };
          delete next[key];
          return next;
        }
        return { ...prev, [key]: list };
      });
    }, 2450);
    reactionTimersRef.current.add(timerId);
  }, []);

  const webrtcSendSignalRef = useRef(null);
  const signalingSendMediaRef = useRef(null);
  const signalingSendCaptionRef = useRef(null);
  const closePeersRef = useRef(null);
  const resetMeshPeersRef = useRef(null);
  const syncPeersRef = useRef(null);
  const recreatePeerRef = useRef(null);
  const handleWebRtcSignalRef = useRef(null);
  const handleE2eeKeyExchangeRef = useRef(null);
  const shareE2eeWithPeersRef = useRef(null);

  const pushLiveCaptionBanner = useCallback((speaker, text, isFinal = true) => {
    const cleanText = String(text || '').trim();
    if (!cleanText) {
      return;
    }
    setLiveCaptionBanner({
      speaker: speaker || 'Speaker',
      text: cleanText,
      isFinal,
      updatedAt: Date.now(),
    });
    if (liveCaptionTimerRef.current) {
      window.clearTimeout(liveCaptionTimerRef.current);
    }
    liveCaptionTimerRef.current = window.setTimeout(() => {
      setLiveCaptionBanner(null);
    }, 5500);
  }, []);

  const recordCaptionCue = useCallback((speaker, text) => {
    const rec = activeRecordingRef.current;
    const cleanText = String(text || '').trim();
    if (!rec || recordingPausedRef.current || !cleanText) {
      return;
    }
    const recStartedMs = rec.startedAt ? new Date(rec.startedAt).getTime() : Date.now();
    const rawElapsedSec = Math.max(0, (Date.now() - recStartedMs - pausedMsRef.current) / 1000);
    const cues = recordedCueChunksRef.current;
    const prevEnd = cues.length > 0 ? cues[cues.length - 1].endSec : 0;
    const wordCount = cleanText.split(/\s+/).filter(Boolean).length;
    const durationSec = Math.max(2.0, Math.min(6.5, wordCount * 0.45));
    const startSec = Math.max(0, rawElapsedSec > prevEnd ? rawElapsedSec : prevEnd + 0.05);
    cues.push({
      startSec,
      endSec: startSec + durationSec,
      speaker: speaker || 'Speaker',
      text: cleanText,
    });
    if (cues.length > 2000) {
      cues.shift();
    }
  }, []);

  const handleSubtitleSizeChange = useCallback(
    (nextSize) => {
      setSubtitleSize(nextSize);
      if (isAuthenticated && updatePreferences) {
        updatePreferences({ video: { subtitleSize: nextSize } }).catch(() => {});
      }
    },
    [isAuthenticated, updatePreferences]
  );

  const handleToggleCaptions = useCallback(() => {
    setCaptionsEnabled((curr) => {
      const next = !curr;
      if (!next) {
        setLiveCaptionBanner(null);
      }
      if (isAuthenticated && updatePreferences) {
        updatePreferences({ video: { liveCaptionsEnabled: next } }).catch(() => {});
      }
      return next;
    });
  }, [isAuthenticated, updatePreferences]);

  useEffect(() => {
    if (preferences?.video?.subtitleSize) {
      setSubtitleSize(preferences.video.subtitleSize);
    }
  }, [preferences?.video?.subtitleSize]);

  useEffect(
    () => () => {
      if (liveCaptionTimerRef.current) {
        window.clearTimeout(liveCaptionTimerRef.current);
      }
    },
    []
  );

  const onForceCameraDisabled = useCallback(() => {
    media.setCameraState(false);
    signalingSendMediaRef.current?.({
      micEnabled: media.micEnabled,
      cameraEnabled: false,
    });
  }, [media]);

  const handleLiveKitParticipantJoin = useCallback((lkParticipant) => {
    if (!lkParticipant?.id) {
      return;
    }
    setParticipants((prev) => {
      if (prev.some((p) => Number(p.id) === Number(lkParticipant.id))) {
        return prev;
      }
      return [...prev, lkParticipant];
    });
  }, []);

  const handleLiveKitParticipantLeave = useCallback((lkParticipant) => {
    if (!lkParticipant?.id || breakoutRef.current?.open) {
      return;
    }
    setParticipants((prev) =>
      prev.filter((p) => Number(p.id) !== Number(lkParticipant.id))
    );
  }, []);

  const myParticipantRecord = useMemo(() => {
    const fromRoom = participants.find(
      (p) => Number(p.id) === Number(joinSession?.participantId)
    );
    if (fromRoom) {
      return fromRoom;
    }
    if (!joinSession) {
      return null;
    }
    return {
      id: joinSession.participantId,
      displayName: joinSession.displayName,
      role: joinSession.role,
      micEnabled: media.micEnabled,
      cameraEnabled: media.cameraEnabled,
      handRaised: false,
    };
  }, [participants, joinSession, media.micEnabled, media.cameraEnabled]);

  const allRoomParticipants = useMemo(() => {
    const base = participants.length > 0 ? participants : myParticipantRecord ? [myParticipantRecord] : [];
    base.forEach((p) => {
      if (p?.id != null) {
        rosterCacheRef.current.set(Number(p.id), p);
      }
    });
    return base;
  }, [participants, myParticipantRecord]);

  const breakoutModalParticipants = useMemo(() => {
    if (!breakoutState?.open) {
      return allRoomParticipants;
    }
    const merged = new Map();
    rosterCacheRef.current.forEach((p, id) => merged.set(id, p));
    allRoomParticipants.forEach((p) => merged.set(Number(p.id), p));
    (breakoutState.rooms || []).forEach((room) => {
      (room.participants || []).forEach((bp) => {
        const id = Number(bp.participantId);
        if (!merged.has(id)) {
          merged.set(id, { id, displayName: bp.displayName, role: 'PARTICIPANT' });
        }
      });
    });
    return Array.from(merged.values());
  }, [allRoomParticipants, breakoutState]);

  const { visible: displayParticipants, myRoom: myBreakoutRoom } = useMemo(
    () => computeBreakoutScope(allRoomParticipants, breakoutState, joinSession?.participantId),
    [allRoomParticipants, breakoutState, joinSession?.participantId]
  );

  const breakoutRef = useRef(breakoutState);
  breakoutRef.current = breakoutState;

  const { effectiveStream: processedLocalStream } = useProcessedVideoStream({
    rawStream: media.localStream,
    cameraEnabled: media.cameraEnabled,
    preferences,
    enabled: joinSession?.status === 'ADMITTED',
    mirror: false,
  });

  useEffect(() => {
    if (media.localStream) {
      media.applyCameraResolution(preferences?.video?.hdVideo !== false);
    }
  }, [media.localStream, media.applyCameraResolution, preferences?.video?.hdVideo]);

  const webrtc = useMediaEngine({
    mediaMode: joinSession?.mediaMode || 'mesh',
    livekitToken: activeBreakoutSession?.breakoutToken || joinSession?.livekitToken || null,
    livekitUrl: activeBreakoutSession?.livekitUrl || joinSession?.livekitUrl || null,
    myParticipantId: joinSession?.participantId,
    localStream: processedLocalStream,
    micEnabled: media.micEnabled,
    cameraEnabled: media.cameraEnabled,
    participants: displayParticipants,
    sendSignal: (...args) => webrtcSendSignalRef.current?.(...args),
    onForceCameraDisabled,
    onLiveKitParticipantJoin: handleLiveKitParticipantJoin,
    onLiveKitParticipantLeave: handleLiveKitParticipantLeave,
    onLiveKitDataReceived: (packet) => {
      if (packet?.type === 'BREAKOUT_BROADCAST' && packet?.message) {
        showBreakoutBroadcast(packet.message);
      }
    },
  });

  const prevScreenSharingRef = useRef(false);
  const latestMediaFlagsRef = useRef({
    micEnabled: media.micEnabled,
    cameraEnabled: media.cameraEnabled && !webrtc.isCameraForceDisabled,
  });
  latestMediaFlagsRef.current = {
    micEnabled: media.micEnabled,
    cameraEnabled: media.cameraEnabled && !webrtc.isCameraForceDisabled,
  };

  useEffect(() => {
    if (!webrtc.isScreenSharing) {
      setIsSharePaused(false);
      setIsAnnotating(false);
    }
    if (prevScreenSharingRef.current !== webrtc.isScreenSharing) {
      prevScreenSharingRef.current = webrtc.isScreenSharing;
      if (joinSession?.status === 'ADMITTED') {
        signalingSendMediaRef.current?.({
          micEnabled: latestMediaFlagsRef.current.micEnabled,
          cameraEnabled: latestMediaFlagsRef.current.cameraEnabled,
          screenSharing: webrtc.isScreenSharing,
        });
      }
    }
  }, [webrtc.isScreenSharing, joinSession?.status]);

  const preShareViewModeRef = useRef(null);
  const hasActiveScreenShare = Boolean(
    (webrtc.activeMode === 'sfu' && webrtc.isScreenSharing && webrtc.screenStream) ||
      Object.values(webrtc.remoteScreenStreams || {}).some((s) =>
        s?.getVideoTracks?.().some((t) => t.readyState === 'live')
      )
  );

  useEffect(() => {
    if (hasActiveScreenShare) {
      setViewMode((curr) => {
        if (preShareViewModeRef.current == null) {
          preShareViewModeRef.current = curr;
        }
        return 'speaker';
      });
    } else if (preShareViewModeRef.current != null) {
      const prevMode = preShareViewModeRef.current;
      preShareViewModeRef.current = null;
      setViewMode(prevMode);
    }
  }, [hasActiveScreenShare]);

  closePeersRef.current = webrtc.closeAllPeers;
  resetMeshPeersRef.current = webrtc.resetMeshPeers;
  syncPeersRef.current = webrtc.syncPeers;
  recreatePeerRef.current = webrtc.recreatePeer;
  handleWebRtcSignalRef.current = webrtc.handleSignal;

  useEffect(() => {
    if (joinSession?.status === 'ADMITTED') {
      syncPeersRef.current?.(displayParticipants);
    }
  }, [joinSession?.status, myBreakoutRoom?.id, breakoutState?.open, displayParticipants]);

  const myRole = myParticipantRecord?.role || joinSession?.role;
  const myRoleRef = useRef(myRole);
  myRoleRef.current = myRole;
  const isHost = myRole === 'HOST';
  const isModerator = myRole === 'HOST' || myRole === 'CO_HOST';

  const handleIncomingPollEvent = useCallback(
    (event) => {
      const normalized = (event?.type || '').toLowerCase();
      const payload = event?.payload;

      const shouldNotify = (dedupKey) => {
        const now = Date.now();
        if (lastPollNoticeRef.current.key === dedupKey && now - lastPollNoticeRef.current.ts < 2000) {
          return false;
        }
        lastPollNoticeRef.current = { key: dedupKey, ts: now };
        return true;
      };

      if (normalized === 'poll_results_shared' && payload) {
        if (isHost && payload.pollId) {
          getPollResults(code, payload.pollId, joinSession?.joinToken)
            .then((detailed) => {
              setDetailedResultsByPoll((prev) => ({ ...prev, [payload.pollId]: detailed }));
              setSharedPollResults(detailed);
            })
            .catch(() => setSharedPollResults(payload));
        } else {
          setSharedPollResults(payload);
        }
        if (shouldNotify(`shared-${payload.pollId}`)) {
          toast.info(`Poll results shared: ${payload.question || ''}`);
          announce(`Poll results shared: ${payload.question || 'Poll results'}`);
        }
        return;
      }

      if (payload?.id) {
        setPolls((prev) => {
          const exists = prev.some((p) => Number(p.id) === Number(payload.id));
          return exists
            ? prev.map((p) =>
                Number(p.id) === Number(payload.id)
                  ? {
                      ...payload,
                      mySelectedOptionIds:
                        p.mySelectedOptionIds?.length > 0
                          ? p.mySelectedOptionIds
                          : payload.mySelectedOptionIds || [],
                    }
                  : p
              )
            : [payload, ...prev];
        });
      }

      if (normalized === 'poll_launched' && payload?.id) {
        setDismissedPollBannerIds((prev) => prev.filter((id) => Number(id) !== Number(payload.id)));
        if (shouldNotify(`launched-${payload.id}`)) {
          toast.info(`Poll launched: ${payload.question || ''}`);
          announce(`Poll launched: ${payload.question || 'New poll'}`);
          appendSystemMessage(`Poll launched: ${payload.question || 'New poll'}`);
        }
      } else if (normalized === 'poll_ended' && payload?.id) {
        if (isHost) {
          getPollResults(code, payload.id, joinSession?.joinToken)
            .then((detailed) =>
              setDetailedResultsByPoll((prev) => ({ ...prev, [payload.id]: detailed }))
            )
            .catch(() => {});
        }
        if (shouldNotify(`ended-${payload.id}`)) {
          toast.info('Host ended the poll');
          announce('Poll ended');
          appendSystemMessage(`Poll ended: ${payload.question || ''}`);
        }
      }
    },
    [announce, appendSystemMessage, code, isHost, joinSession?.joinToken, toast]
  );

  const handleRoomEvent = useCallback(
    (event) => {
      switch (event.type) {
        case 'REACTION':
          if (event.participantId != null && event.emoji) {
            const isSelf = Number(event.participantId) === Number(joinSession?.participantId);
            if (isSelf) {
              const now = Date.now();
              pendingLocalReactionsRef.current = pendingLocalReactionsRef.current.filter(
                (item) => item.expiresAt > now
              );
              const matchIdx = pendingLocalReactionsRef.current.findIndex(
                (item) => item.emoji === event.emoji
              );
              if (matchIdx !== -1) {
                pendingLocalReactionsRef.current.splice(matchIdx, 1);
                break;
              }
            }
            addReactionBubble(event.participantId, event.emoji);
          }
          break;
        case 'CAPTION': {
          if (
            event.captionText &&
            Number(event.participantId) !== Number(joinSession?.participantId)
          ) {
            const actor = rosterCacheRef.current.get(Number(event.participantId));
            const speakerName = actor?.displayName || event.displayName || 'Participant';
            pushLiveCaptionBanner(speakerName, event.captionText, event.captionFinal !== false);
            if (event.captionFinal !== false) {
              recordCaptionCue(speakerName, event.captionText);
            }
          }
          break;
        }
        case 'RAISE_HAND': {
          const prevActor = rosterCacheRef.current.get(Number(event.participantId));
          const isModNow = myRoleRef.current === 'HOST' || myRoleRef.current === 'CO_HOST';
          if (
            isModNow &&
            prefsRef.current?.notifications?.inMeetingHandRaiseLower !== false &&
            Number(event.participantId) !== Number(joinSession?.participantId)
          ) {
            const actorName = prevActor?.displayName || event.displayName || 'Participant';
            toast.info(`${actorName} ${event.handRaised ? 'raised' : 'lowered'} hand`);
          }
          setParticipants((prev) =>
            prev.map((p) =>
              Number(p.id) === Number(event.participantId)
                ? { ...p, handRaised: Boolean(event.handRaised) }
                : p
            )
          );
          break;
        }
        case 'PEER_JOINED':
          if (
            event.participantId &&
            Number(event.participantId) !== Number(joinSession?.participantId)
          ) {
            recreatePeerRef.current?.(event.participantId);
            shareE2eeWithPeersRef.current?.([event.participantId], true);
          }
          break;
        case 'MEDIA_STATE': {
          const prevActor = rosterCacheRef.current.get(Number(event.participantId));
          const actorName = prevActor?.displayName || event.displayName || 'Participant';
          if (
            typeof event.screenSharing === 'boolean' &&
            prevActor &&
            Boolean(prevActor.screenSharing) !== Boolean(event.screenSharing) &&
            Number(event.participantId) !== Number(joinSession?.participantId) &&
            prefsRef.current?.notifications?.inMeetingScreenSharing !== false
          ) {
            toast.info(
              `${actorName} ${event.screenSharing ? 'started' : 'stopped'} screen sharing`
            );
          }
          if (
            Number(event.participantId) === Number(joinSession?.participantId) &&
            event.cameraEnabled === false &&
            event.mutedByHost &&
            prefsRef.current?.notifications?.inMeetingVideoStoppedByHost !== false
          ) {
            showNotice('The host stopped your video');
          }
          setParticipants((prev) =>
            prev.map((p) =>
              Number(p.id) === Number(event.participantId)
                ? {
                    ...p,
                    micEnabled:
                      typeof event.micEnabled === 'boolean' ? event.micEnabled : p.micEnabled,
                    cameraEnabled:
                      typeof event.cameraEnabled === 'boolean'
                        ? event.cameraEnabled
                        : p.cameraEnabled,
                    mutedByHost:
                      typeof event.mutedByHost === 'boolean' ? event.mutedByHost : p.mutedByHost,
                    screenSharing:
                      typeof event.screenSharing === 'boolean'
                        ? event.screenSharing
                        : p.screenSharing,
                  }
                : p
            )
          );
          break;
        }
        case 'LOWER_ALL_HANDS':
          setParticipants((prev) => prev.map((p) => ({ ...p, handRaised: false })));
          break;
        case 'MUTE_ALL':
          setParticipants((prev) =>
            prev.map((p) =>
              Number(p.id) === Number(event.participantId)
                ? p
                : { ...p, micEnabled: false, mutedByHost: true }
            )
          );
          if (Number(event.participantId) !== Number(joinSession?.participantId) && myRole !== 'HOST') {
            media.localStream?.getAudioTracks().forEach((t) => {
              t.enabled = false;
            });
            media.setMicState(false);
            setMutedByHost(true);
            if (prefsRef.current?.notifications?.inMeetingAudioMutedByHost !== false) {
              showNotice('The host muted all participants');
            }
          }
          break;
        case 'MUTE':
          setParticipants((prev) =>
            prev.map((p) =>
              Number(p.id) === Number(event.targetParticipantId)
                ? { ...p, micEnabled: false, mutedByHost: true }
                : p
            )
          );
          if (Number(event.targetParticipantId) === Number(joinSession?.participantId)) {
            media.localStream?.getAudioTracks().forEach((t) => {
              t.enabled = false;
            });
            media.setMicState(false);
            setMutedByHost(true);
            if (prefsRef.current?.notifications?.inMeetingAudioMutedByHost !== false) {
              showNotice('The host muted your microphone');
            }
          }
          break;
        case 'UNMUTE':
          setParticipants((prev) =>
            prev.map((p) =>
              Number(event.targetParticipantId) === Number(event.participantId)
                ? { ...p, micEnabled: true, mutedByHost: false }
                : Number(p.id) === Number(event.targetParticipantId)
                ? { ...p, micEnabled: true, mutedByHost: false }
                : p
            )
          );
          if (Number(event.targetParticipantId) === Number(joinSession?.participantId)) {
            setMutedByHost(false);
            media.setMicState(true);
            media.localStream?.getAudioTracks().forEach((t) => {
              t.enabled = true;
            });
            showNotice('The host allowed you to unmute');
          }
          break;
        case 'RECORDING_STARTED':
          recordedCueChunksRef.current = [];
          if (event.payload) {
            setActiveRecording(event.payload);
          }
          setRecordingPaused(false);
          setRecordingSaving(false);
          pauseStartedAtRef.current = null;
          pausedMsRef.current = 0;
          recordingStatusRef.current = 'recording';
          setRecordingStatus('recording');
          if (prefsRef.current?.notifications?.permissionRecording !== false) {
            toast.info('Meeting recording started');
          }
          announce('Recording in progress');
          announceRecordingVoice('IN_PROGRESS');
          appendSystemMessage('Meeting recording started');
          break;
        case 'RECORDING_STOPPED':
          appendSystemMessage('Meeting recording stopped');
          markRecordingSaved(joinSession?.role === 'HOST');
          announce('Recording stopped');
          if (!localStopPendingRef.current) {
            announceRecordingVoice('STOP');
          }
          localStopPendingRef.current = false;
          break;
        case 'RECORDING_FAILED':
          setActiveRecording(null);
          setRecordingBusy(false);
          setRecordingPaused(false);
          setRecordingSaving(false);
          pauseStartedAtRef.current = null;
          pausedMsRef.current = 0;
          recordingStatusRef.current = 'idle';
          setRecordingStatus('idle');
          localStopPendingRef.current = false;
          toast.error(event.payload?.errorMessage || 'Cloud recording failed.');
          announce('Recording failed');
          break;
        case 'BREAKOUT_UPDATED':
        case 'BREAKOUT_OPENED': {
          const payload = event.payload;
          if (payload) {
            setBreakoutState(payload);
            if (!payload.open) {
              applyMyBreakoutAssignment(null);
            } else {
              const assignedRoom = (payload.rooms || []).find((room) =>
                (room.participants || []).some(
                  (bp) => Number(bp.participantId) === Number(joinSession?.participantId)
                )
              );
              if (assignedRoom) {
                if (Number(activeBreakoutSessionRef.current?.roomId) !== Number(assignedRoom.id)) {
                  getBreakoutRooms(code, joinSession?.joinToken)
                    .then((st) => {
                      if (st?.myAssignment) {
                        applyMyBreakoutAssignment(st.myAssignment);
                      }
                    })
                    .catch(() => {});
                }
              } else {
                applyMyBreakoutAssignment(null);
                if (event.type === 'BREAKOUT_OPENED') {
                  toast.info('Host opened breakout rooms');
                  announce('Breakout rooms opened');
                }
              }
            }
          }
          break;
        }
        case 'BREAKOUT_CLOSED':
          if (event.payload) {
            setBreakoutState(event.payload);
          }
          setBreakoutBroadcastBanner('');
          applyMyBreakoutAssignment(null);
          toast.info('Breakout rooms closed — returning to Main Session');
          announce('Breakout rooms closed');
          break;
        case 'BREAKOUT_BROADCAST':
          if (event.payload?.message) {
            showBreakoutBroadcast(event.payload.message);
          }
          break;
        case 'POLL_LAUNCHED':
        case 'POLL_UPDATED':
        case 'POLL_ENDED':
        case 'POLL_RESULTS_SHARED':
          handleIncomingPollEvent(event);
          break;
        case 'PROMOTE_CO_HOST':
          setParticipants((prev) =>
            prev.map((p) =>
              Number(p.id) === Number(event.targetParticipantId)
                ? { ...p, role: 'CO_HOST' }
                : p
            )
          );
          if (Number(event.targetParticipantId) === Number(joinSession?.participantId)) {
            setJoinSession((prev) => (prev ? { ...prev, role: 'CO_HOST' } : prev));
            if (prefsRef.current?.notifications?.permissionModeration !== false) {
              showNotice('You were made a co-host');
            }
          }
          break;
        case 'DEMOTE_CO_HOST':
          setParticipants((prev) =>
            prev.map((p) =>
              Number(p.id) === Number(event.targetParticipantId)
                ? { ...p, role: 'PARTICIPANT' }
                : p
            )
          );
          if (Number(event.targetParticipantId) === Number(joinSession?.participantId)) {
            setJoinSession((prev) => (prev ? { ...prev, role: 'PARTICIPANT' } : prev));
            if (prefsRef.current?.notifications?.permissionModeration !== false) {
              showNotice('Co-host permissions were removed');
            }
          }
          break;
        case 'LOCK':
          setMeetingLocked(Boolean(event.locked));
          if (prefsRef.current?.notifications?.permissionMeetingSecurity !== false) {
            showNotice(event.locked ? 'Meeting locked by host' : 'Meeting unlocked by host');
          }
          break;
        case 'MEETING_UPDATED':
          if (typeof event.locked === 'boolean') {
            setMeetingLocked(event.locked);
          }
          if (typeof event.waitingRoomEnabled === 'boolean') {
            setWaitingRoomEnabled(event.waitingRoomEnabled);
          }
          if (typeof event.passcodeRequired === 'boolean') {
            setMeetingInfo((prev) =>
              prev ? { ...prev, passcodeRequired: event.passcodeRequired } : prev
            );
          }
          break;
        case 'MEDIA_MODE_SWITCH':
          if (event.mediaMode === 'sfu' && joinSession?.joinToken && !joinSession?.livekitToken) {
            fetchLiveKitToken(code, joinSession.joinToken)
              .then((lkData) => {
                if (lkData?.livekitToken) {
                  setJoinSession((prev) =>
                    prev
                      ? {
                          ...prev,
                          mediaMode: lkData.mediaMode || 'sfu',
                          livekitToken: lkData.livekitToken,
                          livekitUrl: lkData.livekitUrl || prev.livekitUrl,
                        }
                      : prev
                  );
                  showNotice('Upgraded group video mode for 5+ participants');
                }
              })
              .catch(() => {});
          }
          break;
        case 'WAITING_JOIN': {
          const isModNow = myRoleRef.current === 'HOST' || myRoleRef.current === 'CO_HOST';
          const alreadyWaiting = waitingUsersRef.current.some(
            (w) => Number(w.id) === Number(event.participantId)
          );
          if (!alreadyWaiting && isModNow) {
            if (prefsRef.current?.notifications?.inMeetingWaitingRoomJoinLeave !== false) {
              toast.info(`${event.displayName || 'Participant'} entered the waiting room`);
            }
            if (prefsRef.current?.audio?.playJoinLeaveChime) {
              playNotificationTone(784);
            }
          }
          setWaitingUsers((prev) => {
            if (prev.some((w) => Number(w.id) === Number(event.participantId))) {
              return prev;
            }
            return [
              ...prev,
              {
                id: event.participantId,
                displayName: event.displayName,
              },
            ];
          });
          break;
        }
        case 'ADMIT':
        case 'DENY':
          setWaitingUsers((prev) =>
            prev.filter((w) => Number(w.id) !== Number(event.targetParticipantId))
          );
          break;
        case 'END':
        case 'MEETING_ENDED':
          closePeersRef.current?.();
          media.stopAllMedia();
          setEndedReason('The host has ended the meeting');
          break;
        default:
          break;
      }
    },
    [
      addReactionBubble,
      announce,
      appendSystemMessage,
      applyMyBreakoutAssignment,
      code,
      handleIncomingPollEvent,
      joinSession?.joinToken,
      joinSession?.livekitToken,
      joinSession?.participantId,
      joinSession?.role,
      media,
      showBreakoutBroadcast,
      showNotice,
      toast,
    ]
  );

  const handleDirectHostAction = useCallback(
    (event) => {
      if (event.type === 'MUTE' || event.type === 'MUTE_ALL') {
        media.localStream?.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
        media.setMicState(false);
        setMutedByHost(true);
        if (prefsRef.current?.notifications?.inMeetingAudioMutedByHost !== false) {
          showNotice(
            event.type === 'MUTE_ALL'
              ? 'The host muted all participants'
              : 'The host muted your microphone'
          );
        }
      } else if (event.type === 'UNMUTE') {
        setMutedByHost(false);
        media.setMicState(true);
        media.localStream?.getAudioTracks().forEach((t) => {
          t.enabled = true;
        });
        showNotice('The host unmuted your microphone');
      } else if (event.type === 'REMOVE') {
        closePeersRef.current?.();
        media.stopAllMedia();
        setEndedReason('You were removed from the meeting by the host.');
      } else if (event.type === 'BREAKOUT_ASSIGNED') {
        applyMyBreakoutAssignment(event.payload || null);
      }
    },
    [applyMyBreakoutAssignment, media, showNotice]
  );

  const activeSignalingCode =
    activeBreakoutSession?.livekitRoomName || joinSession?.meetingCode || code;
  const activeSignalingToken = endedReason
    ? null
    : activeBreakoutSession?.signalingToken || joinSession?.joinToken;

  const signaling = useSignaling({
    code: activeSignalingCode,
    mainCode: code,
    joinToken: activeSignalingToken,
    participantId: joinSession?.participantId,
    displayName: joinSession?.displayName,
    role: joinSession?.role,
    admitted: joinSession?.status === 'ADMITTED',
    onConnectedAndJoined: () => {
      resetMeshPeersRef.current?.();
    },
    onPeers: (peerList) => {
      syncPeersRef.current?.(peerList);
      shareE2eeWithPeersRef.current?.(
        (peerList || []).map((p) => (typeof p === 'object' ? p.id : p))
      );
      signalingSendMediaRef.current?.({
        micEnabled: media.micEnabled,
        cameraEnabled: media.cameraEnabled && !webrtc.isCameraForceDisabled,
        screenSharing: Boolean(webrtc.isScreenSharing),
      });
    },
    onParticipants: (list) => {
      const prevMap = prevParticipantsMapRef.current;
      const nextMap = new Map();
      const isModNow = myRoleRef.current === 'HOST' || myRoleRef.current === 'CO_HOST';
      list.forEach((p) => {
        nextMap.set(Number(p.id), p.displayName);
        if (prevMap.size > 0 && !prevMap.has(Number(p.id)) && Number(p.id) !== Number(joinSession?.participantId)) {
          announce(`${p.displayName} joined`);
          appendSystemMessage(`${p.displayName} joined`);
          if (isModNow && prefsRef.current?.notifications?.inMeetingParticipantJoinLeave !== false) {
            toast.info(`${p.displayName} joined the meeting`);
          }
          if (prefsRef.current?.audio?.playJoinLeaveChime) {
            playNotificationTone(660);
          }
        }
      });
      prevMap.forEach((name, id) => {
        if (!nextMap.has(id) && Number(id) !== Number(joinSession?.participantId)) {
          announce(`${name} left`);
          appendSystemMessage(`${name} left`);
          if (isModNow && prefsRef.current?.notifications?.inMeetingParticipantJoinLeave !== false) {
            toast.info(`${name} left the meeting`);
          }
          if (prefsRef.current?.audio?.playJoinLeaveChime) {
            playNotificationTone(494);
          }
        }
      });
      prevParticipantsMapRef.current = nextMap;
      setParticipants(list);
      const { visible } = computeBreakoutScope(list, breakoutRef.current, joinSession?.participantId);
      syncPeersRef.current?.(visible);
      shareE2eeWithPeersRef.current?.(visible.map((p) => p.id));
    },
    onSignal: (signal) => {
      if (signal?.type === 'e2ee-key') {
        handleE2eeKeyExchangeRef.current?.(signal);
        return;
      }
      handleWebRtcSignalRef.current?.(signal);
    },
    onChatMessage: async (rawMsg, isPrivate) => {
      let msg = rawMsg;
      if (rawMsg?.content && isE2eeEnvelope(rawMsg.content)) {
        try {
          const scope = getEnvelopeScopeTag(rawMsg.content);
          let decrypted = null;
          if (scope === 'dm') {
            const peerId =
              Number(rawMsg.senderParticipantId) === Number(joinSession?.participantId)
                ? Number(rawMsg.recipientId)
                : Number(rawMsg.senderParticipantId);
            const peerKey = e2eePeerSharedKeysRef.current.get(peerId);
            if (peerKey) {
              decrypted = await decryptE2eeText(peerKey, rawMsg.content);
            }
          } else if (scope === 'room' && e2eeRoomKeyRef.current) {
            decrypted = await decryptE2eeText(e2eeRoomKeyRef.current, rawMsg.content);
          }
          if (decrypted != null) {
            msg = { ...rawMsg, content: decrypted, e2eeEncrypted: true };
          }
        } catch {
          msg = { ...rawMsg, e2eeEncrypted: false };
        }
      }
      setChatMessages((prev) => {
        if (msg.id && prev.some((m) => m.id === msg.id)) {
          return prev;
        }
        return [...prev, msg];
      });
      if (activePanelRef.current !== 'chat') {
        setUnreadChatCount((c) => c + 1);
        if (isPrivate) {
          setUnreadPrivateCount((c) => c + 1);
        }
        if (Number(msg.senderId) !== Number(joinSession?.participantId)) {
          const notifKey = isPrivate ? 'chatPrivateMeetingReceived' : 'chatPublicMeetingReceived';
          if (prefsRef.current?.notifications?.[notifKey] !== false) {
            const sender = msg.senderName || 'Participant';
            const preview =
              prefsRef.current?.chat?.showPreviewInAlert !== false
                ? `: ${(msg.content || '').slice(0, 70)}`
                : '';
            toast.info(`${isPrivate ? 'Private message' : 'Chat'} from ${sender}${preview}`);
          }
          if (prefsRef.current?.chat?.chatSound !== false) {
            playNotificationTone(880);
          }
        }
      }
    },
    onRoomEvent: handleRoomEvent,
    onPollEvent: handleIncomingPollEvent,
    onHostAction: handleDirectHostAction,
    onAdmitted: (event) => {
      const nextJoinToken = event?.joinToken;
      const baseSession = joinSession
        ? {
            ...joinSession,
            status: 'ADMITTED',
            joinToken: nextJoinToken || joinSession.joinToken,
            mediaMode: event?.mediaMode || joinSession.mediaMode,
            livekitToken: event?.livekitToken || joinSession.livekitToken,
            livekitUrl: event?.livekitUrl || joinSession.livekitUrl,
          }
        : null;
      if (joinSession?.status === 'WAITING' && baseSession) {
        setAdmittedSession(baseSession);
        toast.success('Host admitted you — click Join to enter the meeting.');
      } else if (baseSession) {
        setJoinSession(baseSession);
      }

      const effectiveToken = nextJoinToken || joinSession?.joinToken;
      if (effectiveToken && !event?.livekitToken && !joinSession?.livekitToken) {
        fetchLiveKitToken(code, effectiveToken)
          .then((lkData) => {
            if (lkData?.livekitToken) {
              const applyLk = (prev) =>
                prev
                  ? {
                      ...prev,
                      status: 'ADMITTED',
                      mediaMode: lkData.mediaMode || prev.mediaMode,
                      livekitToken: lkData.livekitToken,
                      livekitUrl: lkData.livekitUrl || prev.livekitUrl,
                    }
                  : prev;
              setAdmittedSession((curr) => (curr ? applyLk(curr) : curr));
              setJoinSession((curr) =>
                curr?.status === 'ADMITTED' ? applyLk(curr) : curr
              );
            }
          })
          .catch(() => {});
      }
    },
    onDenied: () => {
      closePeersRef.current?.();
      media.stopAllMedia();
      setEndedReason('The host denied your request to join this meeting.');
    },
    onError: (msg) => {
      const rollback = pendingHostRollbacksRef.current.pop();
      if (rollback) {
        clearTimeout(rollback.timerId);
        setParticipants(rollback.snapshot.participants);
        setWaitingUsers(rollback.snapshot.waitingUsers);
        setMeetingLocked(rollback.snapshot.meetingLocked);
      }
      showNotice(msg);
      toast.error(msg);
    },
  });

  webrtcSendSignalRef.current = signaling.sendSignal;
  signalingSendMediaRef.current = signaling.sendMediaState;
  signalingSendCaptionRef.current = signaling.sendCaption;

  const handleSendReaction = useCallback(
    (emoji) => {
      const cleanEmoji = typeof emoji === 'string' ? emoji.trim() : '';
      if (!cleanEmoji || joinSession?.participantId == null) {
        return false;
      }
      addReactionBubble(joinSession.participantId, cleanEmoji);
      const sent = signaling.sendReaction(cleanEmoji);
      if (sent) {
        const now = Date.now();
        pendingLocalReactionsRef.current = pendingLocalReactionsRef.current
          .filter((item) => item.expiresAt > now)
          .concat({ emoji: cleanEmoji, expiresAt: now + 5000 });
      } else {
        const now = Date.now();
        if (now - lastReactionDisconnectNoticeRef.current > 4000) {
          lastReactionDisconnectNoticeRef.current = now;
          toast.info('Connection is syncing — others may not see this reaction yet.');
        }
      }
      return sent;
    },
    [addReactionBubble, joinSession?.participantId, signaling, toast]
  );

  const liveCaptions = useLiveCaptions({
    enabled: captionsEnabled && joinSession?.status === 'ADMITTED',
    micActive: media.micEnabled && !mutedByHost,
    onFinalPhrase: (phrase) => {
      const myName =
        myParticipantRecord?.displayName || joinSession?.displayName || 'You';
      pushLiveCaptionBanner(myName, phrase, true);
      recordCaptionCue(myName, phrase);
      signalingSendCaptionRef.current?.(phrase, true);
    },
  });

  const refreshE2eeVerification = useCallback(async () => {
    const entries = [];
    if (joinSession?.participantId != null && e2eeIdentityRef.current?.publicJwk) {
      entries.push({
        participantId: joinSession.participantId,
        jwk: e2eeIdentityRef.current.publicJwk,
      });
    }
    e2eePeerPublicJwksRef.current.forEach((jwk, pid) => {
      entries.push({ participantId: pid, jwk });
    });
    const codeStr = await computeMeetingSecurityCode(code, entries);
    setE2eeSecurityCode(codeStr);
    setE2eeVerifiedPeersCount(e2eePeerSharedKeysRef.current.size);
  }, [code, joinSession?.participantId]);

  const sendE2eeEnvelopeToPeer = useCallback(
    async (targetId, force = false) => {
      const pid = Number(targetId);
      if (!pid || pid === Number(joinSession?.participantId)) return;
      const identity = e2eeIdentityRef.current;
      if (!identity?.publicJwk) return;
      if (!force && e2eeSentToPeersRef.current.has(pid) && !(isHost && e2eeHostRoomRawRef.current)) {
        return;
      }
      let wrappedRoomKey = null;
      const sharedKey = e2eePeerSharedKeysRef.current.get(pid);
      if (isHost && e2eeHostRoomRawRef.current && sharedKey) {
        wrappedRoomKey = await encryptE2eeText(sharedKey, e2eeHostRoomRawRef.current, 'key');
      }
      e2eeSentToPeersRef.current.add(pid);
      signaling.sendSignal({
        type: 'e2ee-key',
        targetId: pid,
        data: {
          publicJwk: identity.publicJwk,
          ...(wrappedRoomKey ? { wrappedRoomKey } : {}),
        },
      });
    },
    [isHost, joinSession?.participantId, signaling]
  );

  shareE2eeWithPeersRef.current = (peerIds = [], force = false) => {
    peerIds.forEach((id) => {
      sendE2eeEnvelopeToPeer(id, force);
    });
  };

  handleE2eeKeyExchangeRef.current = async (signal) => {
    const fromId = Number(signal?.fromId);
    const publicJwk = signal?.data?.publicJwk;
    const identity = e2eeIdentityRef.current;
    if (!fromId || !publicJwk || !identity?.privateKey) {
      return;
    }
    e2eePeerPublicJwksRef.current.set(fromId, publicJwk);
    try {
      const sharedKey = await derivePeerSharedKey(identity.privateKey, publicJwk);
      if (sharedKey) {
        e2eePeerSharedKeysRef.current.set(fromId, sharedKey);
        if (signal.data?.wrappedRoomKey && isE2eeEnvelope(signal.data.wrappedRoomKey)) {
          const rawRoomB64 = await decryptE2eeText(sharedKey, signal.data.wrappedRoomKey);
          if (rawRoomB64) {
            e2eeRoomKeyRef.current = await importRoomAesKey(rawRoomB64);
          }
        }
      }
    } catch {
      // Ignore malformed peer key exchange packets cleanly.
    }
    await refreshE2eeVerification();
    await sendE2eeEnvelopeToPeer(fromId, true);
  };

  const handleSendEncryptedChat = useCallback(
    async ({ content, recipientId = null }) => {
      let outgoingContent = content;
      try {
        if (recipientId != null) {
          const peerKey = e2eePeerSharedKeysRef.current.get(Number(recipientId));
          if (peerKey) {
            const encrypted = await encryptE2eeText(peerKey, content, 'dm');
            if (encrypted) outgoingContent = encrypted;
          }
        } else if (e2eeRoomKeyRef.current) {
          const remotePeers = participants.filter(
            (p) => Number(p.id) !== Number(joinSession?.participantId)
          );
          const allPeersReady = remotePeers.every((p) =>
            e2eePeerSharedKeysRef.current.has(Number(p.id))
          );
          if (remotePeers.length === 0 || allPeersReady) {
            const encrypted = await encryptE2eeText(e2eeRoomKeyRef.current, content, 'room');
            if (encrypted) outgoingContent = encrypted;
          }
        }
      } catch {
        // Fallback to standard transport encryption if Web Crypto fails.
      }
      return signaling.sendChat({ content: outgoingContent, recipientId });
    },
    [joinSession?.participantId, participants, signaling]
  );

  useEffect(() => {
    if (joinSession?.status !== 'ADMITTED') {
      e2eeIdentityRef.current = null;
      e2eePeerPublicJwksRef.current.clear();
      e2eePeerSharedKeysRef.current.clear();
      e2eeRoomKeyRef.current = null;
      e2eeHostRoomRawRef.current = null;
      e2eeSentToPeersRef.current.clear();
      setE2eeSecurityCode('');
      setE2eeVerifiedPeersCount(0);
      return undefined;
    }

    let cancelled = false;
    (async () => {
      try {
        const identity = await createIdentityKeyPair();
        if (cancelled) return;
        e2eeIdentityRef.current = identity;
        if (joinSession?.role === 'HOST' && !e2eeHostRoomRawRef.current) {
          const roomRes = await generateRoomAesKey();
          if (cancelled) return;
          if (roomRes) {
            e2eeRoomKeyRef.current = roomRes.key;
            e2eeHostRoomRawRef.current = roomRes.rawBase64;
          }
        }
        await refreshE2eeVerification();
        shareE2eeWithPeersRef.current?.(
          participants.map((p) => p.id),
          true
        );
      } catch {
        const fallbackCode = await computeMeetingSecurityCode(code, []);
        if (!cancelled) {
          setE2eeSecurityCode(fallbackCode);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joinSession?.status, joinSession?.participantId, code]);

  useEffect(() => {
    if (joinSession?.status !== 'ADMITTED') {
      return;
    }

    setLoadingChatHistory(true);
    getChatHistory(code, { limit: 50, joinToken: joinSession.joinToken })
      .then((history) => {
        if (Array.isArray(history)) {
          setChatMessages((prev) => {
            const seenIds = new Set(history.map((m) => m.id).filter(Boolean));
            const extraLive = prev.filter((m) => !m.id || !seenIds.has(m.id));
            return [...history, ...extraLive];
          });
        }
      })
      .catch((err) => {
        toast.error(extractApiError(err, 'Unable to load prior chat history.'));
      })
      .finally(() => setLoadingChatHistory(false));

    getBreakoutRooms(code, joinSession.joinToken)
      .then((state) => {
        if (state) {
          setBreakoutState(state);
          if (state.open && state.myAssignment) {
            applyMyBreakoutAssignment(state.myAssignment);
          }
        }
      })
      .catch(() => {});

    listPolls(code, joinSession.joinToken)
      .then((data) => Array.isArray(data) && setPolls(data))
      .catch(() => {});

    getActiveRecording(code, joinSession.joinToken)
      .then((rec) => {
        setActiveRecording(rec || null);
        setRecordingStatus(rec ? 'recording' : 'idle');
        if (rec && joinSession?.role === 'HOST' && rec.mode !== 'LIVEKIT_EGRESS' && !recorder.capturing) {
          const videoSource = webrtc.screenStream || processedLocalStream;
          const vTracks = videoSource?.getVideoTracks() || [];
          const aTracks = media.localStream?.getAudioTracks() || [];
          const combined = new MediaStream([...vTracks, ...aTracks]);
          recorder.beginCapture(combined.getTracks().length > 0 ? combined : processedLocalStream);
        }
      })
      .catch(() => {});

    if (isAuthenticated && isModerator) {
      getWaitingParticipants(code)
        .then((list) => {
          if (Array.isArray(list)) {
            setWaitingUsers(list);
          }
        })
        .catch(() => {});
    }

    const queryBreakoutId = new URLSearchParams(location.search).get('breakoutRoomId');
    if (queryBreakoutId && !autoJoinedBreakoutRef.current && joinSession?.role === 'HOST') {
      autoJoinedBreakoutRef.current = true;
      joinBreakoutRoomAsHost(code, Number(queryBreakoutId))
        .then((st) => {
          if (st) {
            setBreakoutState(st);
            if ('myAssignment' in st) {
              applyMyBreakoutAssignment(st.myAssignment || null);
            }
          }
        })
        .catch(() => {});
    }
  }, [applyMyBreakoutAssignment, code, isAuthenticated, isModerator, joinSession?.joinToken, joinSession?.role, joinSession?.status, location.search, toast]);

  const handleToggleMic = useCallback(() => {
    if (!media.micEnabled && mutedByHost && !isHost) {
      toast.warning('You were muted by the host and cannot unmute.');
      announce('Microphone is muted by host');
      return;
    }
    const next = media.toggleMic();
    signaling.sendMediaState({
      micEnabled: next,
      cameraEnabled: media.cameraEnabled && !webrtc.isCameraForceDisabled,
    });
    announce(next ? 'Microphone unmuted' : 'Microphone muted');
  }, [announce, isHost, media, mutedByHost, signaling, toast, webrtc.isCameraForceDisabled]);

  const runOptimisticHostAction = useCallback(
    (actionPayload, applyOptimistic) => {
      const snapshot = {
        participants,
        waitingUsers,
        meetingLocked,
      };
      const entry = { snapshot, timerId: null };
      entry.timerId = setTimeout(() => {
        pendingHostRollbacksRef.current = pendingHostRollbacksRef.current.filter((x) => x !== entry);
      }, 4000);
      pendingHostRollbacksRef.current.push(entry);
      applyOptimistic?.();
      signaling.sendHostAction(actionPayload);
    },
    [meetingLocked, participants, signaling, waitingUsers]
  );

  const handleMuteParticipantAction = useCallback(
    (targetId) =>
      runOptimisticHostAction({ type: 'MUTE', targetParticipantId: targetId }, () => {
        setParticipants((prev) =>
          prev.map((p) =>
            Number(p.id) === Number(targetId) ? { ...p, micEnabled: false, mutedByHost: true } : p
          )
        );
      }),
    [runOptimisticHostAction]
  );

  const handleUnmuteParticipantAction = useCallback(
    (targetId) =>
      runOptimisticHostAction({ type: 'UNMUTE', targetParticipantId: targetId }, () => {
        setParticipants((prev) =>
          prev.map((p) =>
            Number(p.id) === Number(targetId) ? { ...p, micEnabled: true, mutedByHost: false } : p
          )
        );
      }),
    [runOptimisticHostAction]
  );

  const handleMuteAllAction = useCallback(
    () =>
      runOptimisticHostAction({ type: 'MUTE_ALL' }, () => {
        setParticipants((prev) =>
          prev.map((p) =>
            Number(p.id) === Number(joinSession?.participantId)
              ? p
              : { ...p, micEnabled: false, mutedByHost: true }
          )
        );
      }),
    [joinSession?.participantId, runOptimisticHostAction]
  );

  const handleLowerAllHandsAction = useCallback(
    () =>
      runOptimisticHostAction({ type: 'LOWER_ALL_HANDS' }, () => {
        setParticipants((prev) => prev.map((p) => ({ ...p, handRaised: false })));
      }),
    [runOptimisticHostAction]
  );

  const handleRemoveParticipantAction = useCallback(
    (targetId) =>
      runOptimisticHostAction({ type: 'REMOVE', targetParticipantId: targetId }, () => {
        setParticipants((prev) => prev.filter((p) => Number(p.id) !== Number(targetId)));
      }),
    [runOptimisticHostAction]
  );

  const handlePromoteCoHostAction = useCallback(
    (targetId) =>
      runOptimisticHostAction({ type: 'PROMOTE_CO_HOST', targetParticipantId: targetId }, () => {
        setParticipants((prev) =>
          prev.map((p) => (Number(p.id) === Number(targetId) ? { ...p, role: 'CO_HOST' } : p))
        );
      }),
    [runOptimisticHostAction]
  );

  const handleDemoteCoHostAction = useCallback(
    (targetId) =>
      runOptimisticHostAction({ type: 'DEMOTE_CO_HOST', targetParticipantId: targetId }, () => {
        setParticipants((prev) =>
          prev.map((p) =>
            Number(p.id) === Number(targetId) ? { ...p, role: 'PARTICIPANT' } : p
          )
        );
      }),
    [runOptimisticHostAction]
  );

  const handleAdmitUserAction = useCallback(
    (targetId) =>
      runOptimisticHostAction({ type: 'ADMIT', targetParticipantId: targetId }, () => {
        setWaitingUsers((prev) => prev.filter((w) => Number(w.id) !== Number(targetId)));
      }),
    [runOptimisticHostAction]
  );

  const handleDenyUserAction = useCallback(
    (targetId) =>
      runOptimisticHostAction({ type: 'DENY', targetParticipantId: targetId }, () => {
        setWaitingUsers((prev) => prev.filter((w) => Number(w.id) !== Number(targetId)));
      }),
    [runOptimisticHostAction]
  );

  const handleToggleLockAction = useCallback(() => {
    const nextLocked = !meetingLocked;
    runOptimisticHostAction(
      { type: nextLocked ? 'LOCK' : 'UNLOCK', locked: nextLocked },
      () => setMeetingLocked(nextLocked)
    );
  }, [meetingLocked, runOptimisticHostAction]);

  // Spacebar toggles microphone mute outside inputs; Escape closes active side drawers.
  useEffect(() => {
    if (!joinSession || joinSession.status !== 'ADMITTED' || endedReason) {
      return undefined;
    }
    const onKeyDown = (e) => {
      markUserActivity();
      if (e.code === 'Space') {
        const tag = e.target?.tagName?.toUpperCase();
        const isEditable =
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          tag === 'BUTTON' ||
          tag === 'A' ||
          e.target?.isContentEditable;
        if (!isEditable) {
          e.preventDefault();
          handleToggleMic();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [endedReason, handleToggleMic, joinSession, markUserActivity]);

  const handlePreJoinSubmit = async (payload) => {
    setJoining(true);
    setJoinError('');
    if (typeof payload?.captionsEnabled === 'boolean') {
      setCaptionsEnabled(payload.captionsEnabled);
    }
    if (payload?.subtitleSize) {
      setSubtitleSize(payload.subtitleSize);
    }
    if (isAuthenticated && updatePreferences && (typeof payload?.captionsEnabled === 'boolean' || payload?.subtitleSize)) {
      const videoPatch = {};
      if (typeof payload?.captionsEnabled === 'boolean') {
        videoPatch.liveCaptionsEnabled = payload.captionsEnabled;
      }
      if (payload?.subtitleSize) {
        videoPatch.subtitleSize = payload.subtitleSize;
      }
      updatePreferences({ video: videoPatch }).catch(() => {});
    }
    try {
      const response = await joinMeeting(code, {
        displayName: payload?.displayName,
        passcode: payload?.passcode,
      });
      setJoinSession(response);
      if (response?.hostPasscode != null) {
        setHostPasscode(response.hostPasscode);
      }
      if (response.meetingStatus === 'ENDED') {
        setEndedReason('The host has ended the meeting');
      }
    } catch (err) {
      const message = extractApiError(err, 'Failed to join meeting.');
      setJoinError(message);
      toast.error(message);
    } finally {
      setJoining(false);
    }
  };

  const handleToggleCamera = () => {
    if (webrtc.isCameraForceDisabled) {
      return;
    }
    const next = media.toggleCamera();
    signaling.sendMediaState({
      micEnabled: media.micEnabled,
      cameraEnabled: next,
    });
    announce(next ? 'Camera started' : 'Camera stopped');
  };

  const handleToggleScreenShare = async () => {
    const wasSharing = webrtc.isScreenSharing;
    try {
      if (wasSharing) {
        await webrtc.stopScreenShare();
        setIsSharePaused(false);
        setIsAnnotating(false);
        signaling.sendMediaState({
          micEnabled: media.micEnabled,
          cameraEnabled: media.cameraEnabled && !webrtc.isCameraForceDisabled,
          screenSharing: false,
        });
      } else {
        await webrtc.startScreenShare();
        signaling.sendMediaState({
          micEnabled: media.micEnabled,
          cameraEnabled: media.cameraEnabled && !webrtc.isCameraForceDisabled,
          screenSharing: true,
        });
      }
    } catch (err) {
      if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') {
        toast.info('Screen share cancelled');
        return;
      }
      const msg = err?.message || 'Unable to toggle screen sharing.';
      showNotice(msg);
      toast.error(msg);
    }
  };

  const handleToggleSharePause = () => {
    const nextPaused = !isSharePaused;
    setIsSharePaused(nextPaused);
    webrtc.screenStream?.getVideoTracks().forEach((t) => {
      t.enabled = !nextPaused;
    });
    toast.info(nextPaused ? 'Screen share paused' : 'Screen share resumed');
  };

  const handleTogglePauseRecording = () => {
    if (!activeRecording || recordingBusy) {
      return;
    }
    if (activeRecording.mode === 'LIVEKIT_EGRESS') {
      toast.info('Pause is only available for browser recordings; server egress records continuously.');
      return;
    }
    if (recordingPaused) {
      recorder.resumeCapture();
      setRecordingPaused(false);
      recordingStatusRef.current = 'recording';
      setRecordingStatus('recording');
      announce('Recording resumed');
      toast.info('Recording resumed');
    } else {
      recorder.pauseCapture();
      setRecordingPaused(true);
      recordingStatusRef.current = 'paused';
      setRecordingStatus('paused');
      announce('Recording paused');
      toast.info('Recording paused');
    }
  };

  const handleToggleRecording = async () => {
    if (recordingBusy) {
      return;
    }
    setRecordingBusy(true);
    try {
      if (activeRecording) {
        localStopPendingRef.current = true;
        const subtitleVtt = cuesToWebVtt(recordedCueChunksRef.current);
        recordedCueChunksRef.current = [];
        const capturedBlob = await recorder.finishCapture();

        // Release live recording controls immediately so stop feels instantaneous;
        // cloud/local upload continues cleanly in the background.
        setActiveRecording(null);
        setRecordingPaused(false);
        pauseStartedAtRef.current = null;
        pausedMsRef.current = 0;
        recordingStatusRef.current = 'saving';
        setRecordingStatus('saving');
        setRecordingSaving(true);
        setRecordingBusy(false);
        announceRecordingVoice('STOP');
        announce('Recording stopped');

        const uploadPromise = stopRecording(code, capturedBlob, subtitleVtt)
          .then((stopped) => {
            setRecordingSaving(false);
            const hasSavedMedia = Boolean(
              stopped?.fileUrl ||
                (stopped?.fileSizeBytes && Number(stopped.fileSizeBytes) > 0) ||
                (stopped?.sizeBytes && Number(stopped.sizeBytes) > 0)
            );
            if (stopped?.status === 'PROCESSING') {
              recordingStatusRef.current = 'idle';
              setRecordingStatus('idle');
              toast.info('Finalizing cloud recording...');
            } else if (hasSavedMedia) {
              markRecordingSaved(true);
            } else {
              recordingStatusRef.current = 'idle';
              setRecordingStatus('idle');
              toast.warning('Recording stopped without media file (session was interrupted or empty).');
            }
          })
          .catch((err) => {
            setRecordingSaving(false);
            localStopPendingRef.current = false;
            const httpStatus = err?.response?.status;
            recordingStatusRef.current = 'idle';
            setRecordingStatus('idle');
            if (httpStatus === 404) {
              toast.info('Meeting recording was already stopped.');
            } else {
              toast.error(extractApiError(err, 'Failed to save recording.'));
            }
          })
          .finally(() => {
            if (recordingUploadPromiseRef.current === uploadPromise) {
              recordingUploadPromiseRef.current = null;
            }
          });
        recordingUploadPromiseRef.current = uploadPromise;
      } else {
        if (recordingUploadPromiseRef.current) {
          toast.info('Finishing previous recording upload...');
          await recordingUploadPromiseRef.current.catch(() => {});
        }
        if (savedResetTimerRef.current) {
          clearTimeout(savedResetTimerRef.current);
          savedResetTimerRef.current = null;
        }
        localStopPendingRef.current = false;
        recordedCueChunksRef.current = [];
        const started = await startRecording(code);
        setActiveRecording(started);
        setRecordingPaused(false);
        setRecordingSaving(false);
        pauseStartedAtRef.current = null;
        pausedMsRef.current = 0;
        recordingStatusRef.current = 'recording';
        setRecordingStatus('recording');
        announceRecordingVoice('IN_PROGRESS');
        if (started.mode !== 'LIVEKIT_EGRESS') {
          const videoSource = webrtc.screenStream || processedLocalStream;
          const vTracks = videoSource?.getVideoTracks() || [];
          const aTracks = media.localStream?.getAudioTracks() || [];
          const combined = new MediaStream([...vTracks, ...aTracks]);
          recorder.beginCapture(combined.getTracks().length > 0 ? combined : processedLocalStream);
        }
      }
    } catch (err) {
      const httpStatus = err?.response?.status;
      if (activeRecording && httpStatus === 404) {
        setActiveRecording(null);
        setRecordingPaused(false);
        setRecordingSaving(false);
        recordingStatusRef.current = 'idle';
        setRecordingStatus('idle');
        localStopPendingRef.current = false;
        toast.info('Meeting recording was already stopped.');
      } else if (!activeRecording && httpStatus === 409) {
        const current = await getActiveRecording(code, joinSession?.joinToken).catch(() => null);
        if (current) {
          setActiveRecording(current);
          setRecordingPaused(false);
          recordingStatusRef.current = 'recording';
          setRecordingStatus('recording');
          toast.info('Synced in-progress recording.');
        } else {
          toast.error(extractApiError(err, 'Recording is already active.'));
        }
      } else {
        recordingStatusRef.current = activeRecording
          ? recordingPaused
            ? 'paused'
            : 'recording'
          : 'idle';
        setRecordingStatus(recordingStatusRef.current);
        localStopPendingRef.current = false;
        toast.error(extractApiError(err, 'Recording action failed.'));
      }
    } finally {
      setRecordingBusy(false);
    }
  };

  const runBreakoutAction = async (fn, fallbackError) => {
    setBreakoutBusy(true);
    try {
      const updated = await fn();
      if (updated) {
        setBreakoutState(updated);
        if ('myAssignment' in updated) {
          applyMyBreakoutAssignment(updated.myAssignment || null);
        }
      }
      return true;
    } catch (err) {
      toast.error(extractApiError(err, fallbackError));
      return false;
    } finally {
      setBreakoutBusy(false);
    }
  };

  const runPollAction = async (fn, fallbackError) => {
    setPollsBusy(true);
    try {
      const updatedPoll = await fn();
      if (updatedPoll?.id) {
        setPolls((prev) => {
          const exists = prev.some((p) => Number(p.id) === Number(updatedPoll.id));
          return exists
            ? prev.map((p) => (Number(p.id) === Number(updatedPoll.id) ? updatedPoll : p))
            : [updatedPoll, ...prev];
        });
      }
      return true;
    } catch (err) {
      toast.error(extractApiError(err, fallbackError));
      return false;
    } finally {
      setPollsBusy(false);
    }
  };

  const handleFetchPollResults = async (pollId) => {
    setPollsBusy(true);
    try {
      const results = await getPollResults(code, pollId, joinSession?.joinToken);
      setDetailedResultsByPoll((prev) => ({ ...prev, [pollId]: results }));
      return results;
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to load poll results.'));
      return null;
    } finally {
      setPollsBusy(false);
    }
  };

  const handleSharePollResults = async (pollId) => {
    setPollsBusy(true);
    try {
      const results = await sharePollResults(code, pollId);
      setDetailedResultsByPoll((prev) => ({ ...prev, [pollId]: results }));
      setSharedPollResults(results);
      return true;
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to share poll results.'));
      return false;
    } finally {
      setPollsBusy(false);
    }
  };

  const handleExportPoll = async (pollId) => {
    try {
      const blob = await exportPollCsv(code, pollId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `poll-${pollId}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Poll results exported to CSV');
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to export poll results.'));
    }
  };

  const handleLeaveOnly = () => {
    setEndDialogOpen(false);
    signaling.leaveRoom();
    webrtc.closeAllPeers();
    media.stopAllMedia();
    if (typeof window !== 'undefined' && typeof window.close === 'function') {
      window.close();
    }
    navigate(isAuthenticated ? '/home' : '/join', { replace: true });
  };

  const handleEndForAll = async () => {
    setEndingMeeting(true);
    try {
      if (activeRecording) {
        const subtitleVtt = cuesToWebVtt(recordedCueChunksRef.current);
        recordedCueChunksRef.current = [];
        const blob = await recorder.finishCapture().catch(() => null);
        await stopRecording(code, blob, subtitleVtt).catch(() => {});
      } else if (recordingUploadPromiseRef.current) {
        await recordingUploadPromiseRef.current.catch(() => {});
      }
      await endMeeting(code);
      signaling.sendHostAction({ type: 'END' });
      setEndDialogOpen(false);
      signaling.leaveRoom();
      webrtc.closeAllPeers();
      media.stopAllMedia();
      setEndedReason('The host has ended the meeting');
    } catch (err) {
      const message = extractApiError(err, 'Unable to end meeting.');
      showNotice(message);
      toast.error(message);
    } finally {
      setEndingMeeting(false);
    }
  };

  const handleToggleWaitingRoom = async () => {
    setTogglingSettings(true);
    try {
      const next = !waitingRoomEnabled;
      await updateMeeting(code, { waitingRoomEnabled: next });
      setWaitingRoomEnabled(next);
      showNotice(next ? 'Waiting room enabled' : 'Waiting room disabled');
    } catch (err) {
      const msg = extractApiError(err, 'Unable to update waiting room setting.');
      showNotice(msg);
      toast.error(msg);
    } finally {
      setTogglingSettings(false);
    }
  };

  const handleUpdatePasscode = async (payload) => {
    setPasscodeBusy(true);
    try {
      const updated = await updateMeeting(code, payload);
      const nextHostPasscode = updated?.hostPasscode || '';
      setHostPasscode(nextHostPasscode);
      setMeetingInfo((prev) =>
        prev ? { ...prev, passcodeRequired: Boolean(updated?.passcodeRequired) } : prev
      );
      if (payload.clearPasscode) {
        toast.info('Meeting passcode removed');
      } else {
        toast.success(
          nextHostPasscode
            ? `Meeting passcode updated: ${nextHostPasscode}`
            : 'Meeting passcode updated'
        );
      }
    } catch (err) {
      const msg = extractApiError(err, 'Unable to update meeting passcode.');
      showNotice(msg);
      toast.error(msg);
    } finally {
      setPasscodeBusy(false);
    }
  };

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard?.writeText(buildMeetingInviteLink(code));
      toast.success('Meeting link copied');
    } catch {
      toast.info(`Meeting ID: ${code}`);
    }
  };

  if (endedReason) {
    return (
      <MeetingEndedScreen
        message={endedReason}
        isAuthenticated={isAuthenticated}
        onLeave={() => {
          if (typeof window !== 'undefined' && typeof window.close === 'function') {
            window.close();
          }
          navigate(isAuthenticated ? '/home' : '/join', { replace: true });
        }}
      />
    );
  }

  if (!joinSession) {
    return (
      <PreJoinScreen
        meetingCode={code}
        meetingInfo={meetingInfo}
        meetingLoading={meetingLoading}
        meetingError={meetingError}
        isAuthenticated={isAuthenticated}
        user={user}
        preferences={preferences}
        initialDisplayName={location.state?.prefillDisplayName || ''}
        initialPasscode={location.state?.prefillPasscode || ''}
        media={media}
        joining={joining}
        joinError={joinError}
        onRetryLookup={lookupMeeting}
        onJoinSubmit={handlePreJoinSubmit}
      />
    );
  }

  if (joinSession.status === 'WAITING') {
    return (
      <WaitingRoomScreen
        meetingTitle={meetingInfo?.title || code}
        hostName={meetingInfo?.hostName || ''}
        displayName={joinSession.displayName}
        connectionStatus={signaling.connectionStatus}
        isAdmitted={Boolean(admittedSession)}
        onEnterMeeting={() => {
          if (!admittedSession) {
            return;
          }
          setJoinSession(admittedSession);
          setAdmittedSession(null);
        }}
        onLeave={handleLeaveOnly}
      />
    );
  }

  const sortedDisplayParticipants = [...displayParticipants].sort((a, b) => {
    const aPinned = Number(a.id) === Number(pinnedParticipantId);
    const bPinned = Number(b.id) === Number(pinnedParticipantId);
    if (aPinned !== bPinned) {
      return aPinned ? -1 : 1;
    }
    const aSelf = Number(a.id) === Number(joinSession.participantId);
    const bSelf = Number(b.id) === Number(joinSession.participantId);
    if (aSelf !== bSelf) {
      return aSelf ? -1 : 1;
    }
    return Number(a.id) - Number(b.id);
  });

  const activePinOrSpotlightId = spotlightId ?? pinnedParticipantId;
  const spotlightParticipant =
    sortedDisplayParticipants.find((p) => Number(p.id) === Number(activePinOrSpotlightId)) ||
    sortedDisplayParticipants.find((p) => Number(p.id) !== Number(joinSession.participantId)) ||
    sortedDisplayParticipants[0];

  const getParticipantTileStream = (participant) => {
    const isLocal = Number(participant.id) === Number(joinSession.participantId);
    if (!isLocal) {
      return webrtc.remoteStreams[String(participant.id)] || null;
    }
    if (webrtc.activeMode !== 'sfu' && webrtc.isScreenSharing && webrtc.screenStream) {
      return webrtc.screenStream;
    }
    return processedLocalStream;
  };

  const screenShareTiles = [
    ...(webrtc.activeMode === 'sfu' && webrtc.isScreenSharing && webrtc.screenStream
      ? [
          {
            key: `screen-${joinSession.participantId}`,
            participant: {
              ...(myParticipantRecord || {
                id: joinSession.participantId,
                displayName: joinSession.displayName,
              }),
              displayName: `${myParticipantRecord?.displayName || joinSession.displayName || 'You'} (Screen)`,
              cameraEnabled: true,
            },
            stream: webrtc.screenStream,
            isLocal: true,
            quality: null,
          },
        ]
      : []),
    ...Object.entries(webrtc.remoteScreenStreams || {})
      .filter(([, screenMedia]) =>
        Boolean(screenMedia?.getVideoTracks?.().some((t) => t.readyState === 'live'))
      )
      .map(([sharerId, screenMedia]) => {
      const sharer = sortedDisplayParticipants.find((p) => String(p.id) === String(sharerId));
      return {
        key: `screen-${sharerId}`,
        participant: {
          ...(sharer || { id: sharerId, displayName: `Peer ${sharerId}` }),
          displayName: `${sharer?.displayName || 'Participant'} (Screen)`,
          cameraEnabled: true,
        },
        stream: screenMedia,
        isLocal: false,
        quality: webrtc.peerQualities[String(sharerId)],
      };
    }),
  ];

  const totalGalleryTiles = screenShareTiles.length + sortedDisplayParticipants.length;
  const galleryCols =
    totalGalleryTiles <= 1
      ? 1
      : totalGalleryTiles <= 2
      ? 2
      : totalGalleryTiles <= 6
      ? 3
      : totalGalleryTiles <= 12
      ? 4
      : 5;

  const activeScreenSpotlight = !spotlightId ? screenShareTiles[0] : null;
  const livePollsCount = polls.filter((p) => isPollLive(p)).length;
  const activeBannerPoll =
    polls.find((p) => isPollLive(p) && !dismissedPollBannerIds.includes(p.id)) || null;
  const effectiveControlsVisible =
    controlsVisible ||
    Boolean(activePanel) ||
    endDialogOpen ||
    hostControlsOpen ||
    inviteModalOpen ||
    Boolean(sharedPollResults);

  const thumbnailPeers = activeScreenSpotlight
    ? sortedDisplayParticipants
    : sortedDisplayParticipants.filter((p) => Number(p.id) !== Number(spotlightParticipant?.id));

  const hostRecord = allRoomParticipants.find((p) => p.role === 'HOST');
  const resolvedHostName = meetingInfo?.hostName || hostRecord?.displayName || 'Host';

  const canOpenBreakout =
    isHost || Boolean(breakoutState?.rooms?.length > 0);

  return (
    <div
      ref={shellRef}
      onMouseMove={markUserActivity}
      onTouchStart={markUserActivity}
      onClick={markUserActivity}
      className="zm-meeting-shell"
    >
      {/* Screen Reader Live Announcements */}
      <div role="status" aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      {/* Pitch-Black Top Bar (6.png) */}
      <MeetingHeader
        visible={effectiveControlsVisible}
        meetingCode={code}
        meetingTitle={meetingInfo?.title}
        hostName={resolvedHostName}
        passcodeRequired={Boolean(meetingInfo?.passcodeRequired)}
        providedPasscode={location.state?.prefillPasscode || ''}
        hostPasscode={hostPasscode}
        onOpenPasscodeSettings={() => setSettingsOpen(true)}
        connectionStatus={signaling.connectionStatus}
        mediaMode={webrtc.activeMode}
        viewMode={viewMode}
        onToggleViewMode={() => setViewMode((v) => (v === 'gallery' ? 'speaker' : 'gallery'))}
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggleFullscreen}
        activeRecording={activeRecording}
        recordingElapsedSeconds={recordingElapsedSeconds}
        recordingPaused={recordingPaused}
        recordingBusy={recordingBusy}
        recordingSaving={recordingSaving}
        breakoutRoomName={activeBreakoutSession?.roomName || myBreakoutRoom?.name || ''}
        breakoutClosesAt={activeBreakoutSession?.closesAt || breakoutState?.closesAt || null}
        isHost={isHost}
        onReturnToMainSession={() =>
          runBreakoutAction(() => joinBreakoutRoomAsHost(code, 0), 'Failed to return to main session.')
        }
        meetingLocked={meetingLocked}
        waitingRoomEnabled={waitingRoomEnabled}
        participantCount={sortedDisplayParticipants.length}
        e2eeSecurityCode={e2eeSecurityCode}
        e2eeVerifiedPeersCount={e2eeVerifiedPeersCount}
        onToggleLock={handleToggleLockAction}
        onToggleRecording={handleToggleRecording}
        onTogglePauseRecording={handleTogglePauseRecording}
        onRecordingNotice={() =>
          toast.info(
            recordingPaused
              ? 'Recording is paused by the meeting host.'
              : 'Recording is in progress. Only the meeting host can pause or stop recording.'
          )
        }
        onCopyMeetingId={handleCopyInvite}
        onUserActivity={markUserActivity}
      />

      {/* Draggable Floating Screen Share Bar */}
      {webrtc.isScreenSharing && (
        <FloatingShareBar
          isPaused={isSharePaused}
          isAnnotating={isAnnotating}
          onStopShare={handleToggleScreenShare}
          onTogglePause={handleToggleSharePause}
          onToggleAnnotate={() => setIsAnnotating((a) => !a)}
        />
      )}

      <AnnotationCanvasOverlay active={isAnnotating && webrtc.isScreenSharing} onClose={() => setIsAnnotating(false)} />

      {/* Banners & Active Poll Prompt (Centered Top-Middle Overlay, avoids video stage CLS) */}
      <section
        aria-label="Meeting notices"
        className="pointer-events-none fixed left-1/2 top-[56px] z-[35] flex w-[min(92vw,560px)] -translate-x-1/2 flex-col items-center gap-2"
      >
        {breakoutBroadcastBanner && (
          <div
            className="pointer-events-auto flex w-full items-center justify-between gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-lg sm:text-sm"
            style={{ backgroundColor: 'var(--accent-hover)' }}
          >
            <span>Host Broadcast: {breakoutBroadcastBanner}</span>
            <button
              type="button"
              onClick={() => setBreakoutBroadcastBanner('')}
              aria-label="Dismiss host broadcast message"
              className="flex h-6 w-6 items-center justify-center rounded hover:bg-black/20"
            >
              <CloseXIcon className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {activeBannerPoll && (
          <div className="pointer-events-auto w-full">
            <ActivePollBanner
              key={activeBannerPoll.id}
              poll={activeBannerPoll}
              isHost={isHost}
              busy={pollsBusy}
              onVotePoll={(pollId, optionIds) =>
                runPollAction(
                  () => votePoll(code, pollId, optionIds, joinSession.joinToken),
                  'Failed to submit vote.'
                )
              }
              onEndPoll={(pollId) =>
                runPollAction(() => endPoll(code, pollId), 'Failed to end poll.')
              }
              onDismiss={(id) =>
                setDismissedPollBannerIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
              }
            />
          </div>
        )}

        {webrtc.meshWarning && (
          <div
            role="status"
            className="pointer-events-auto w-full rounded-lg border px-4 py-2 text-center text-xs font-medium shadow-lg"
            style={{
              backgroundColor: 'rgba(255, 180, 0, 0.16)',
              borderColor: 'rgba(255, 180, 0, 0.45)',
              color: 'var(--warning)',
            }}
          >
            Large group capacity mode enabled to keep call quality stable.
            {webrtc.isCameraForceDisabled && ' (Camera paused in receive-only mode.)'}
          </div>
        )}

        {noticeBanner && (
          <div className="pointer-events-auto w-full px-2">
            <ErrorAlert message={noticeBanner} />
          </div>
        )}
      </section>

      {/* Main Video Stage + Right Side Panel */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <VideoGrid
          viewMode={viewMode}
          galleryCols={galleryCols}
          screenShareTiles={screenShareTiles}
          sortedDisplayParticipants={sortedDisplayParticipants}
          spotlightParticipant={spotlightParticipant}
          activeScreenSpotlight={activeScreenSpotlight}
          thumbnailPeers={thumbnailPeers}
          myParticipantId={joinSession.participantId}
          pinnedParticipantId={pinnedParticipantId}
          spotlightId={spotlightId}
          mediaMode={webrtc.activeMode}
          webrtc={webrtc}
          selectedSpeakerId={media.selectedSpeakerId}
          reactionsByParticipant={reactionsByParticipant}
          isHost={isHost}
          isModerator={isModerator}
          getParticipantTileStream={getParticipantTileStream}
          onTogglePin={(id) =>
            setPinnedParticipantId((curr) => (Number(curr) === Number(id) ? null : id))
          }
          onSpotlight={(id) => {
            setSpotlightId(id);
            setViewMode('speaker');
          }}
          onSelectSpotlight={(id) => setSpotlightId(id)}
          onPromoteCoHost={handlePromoteCoHostAction}
          onRemoveParticipant={handleRemoveParticipantAction}
        />

        {activePanel === 'participants' && (
          <ParticipantsPanel
            participants={displayParticipants}
            waitingUsers={waitingUsers}
            myParticipantId={joinSession.participantId}
            isHost={isHost}
            isModerator={isModerator}
            meetingLocked={meetingLocked}
            waitingRoomEnabled={waitingRoomEnabled}
            togglingSettings={togglingSettings}
            onInviteCopy={handleCopyInvite}
            onMuteParticipant={handleMuteParticipantAction}
            onUnmuteParticipant={handleUnmuteParticipantAction}
            onAskToUnmute={(peer) => {
              signaling.sendChat({
                recipientId: Number(peer.id),
                content: 'Host is asking you to unmute your microphone.',
              });
              toast.info(`Asked ${peer.displayName} to unmute`);
            }}
            onMuteAll={handleMuteAllAction}
            onLowerAllHands={handleLowerAllHandsAction}
            onRemoveParticipant={handleRemoveParticipantAction}
            onPromoteCoHost={handlePromoteCoHostAction}
            onDemoteCoHost={handleDemoteCoHostAction}
            onAdmitUser={handleAdmitUserAction}
            onDenyUser={handleDenyUserAction}
            onToggleLock={handleToggleLockAction}
            onToggleWaitingRoom={handleToggleWaitingRoom}
            onOpenPrivateChat={(peer) => {
              setPrivateChatTarget(peer);
              setActivePanel('chat');
              setUnreadChatCount(0);
              setUnreadPrivateCount(0);
            }}
            onOpenHostControls={() => setHostControlsOpen(true)}
            onClose={() => setActivePanel(null)}
          />
        )}

        {activePanel === 'chat' && (
          <ChatPanel
            messages={chatMessages}
            systemMessages={systemMessages}
            participants={allRoomParticipants}
            myParticipantId={joinSession.participantId}
            activeTarget={privateChatTarget}
            unreadPrivateCount={unreadPrivateCount}
            loadingHistory={loadingChatHistory}
            onSelectTarget={setPrivateChatTarget}
            onSendMessage={handleSendEncryptedChat}
            onClose={() => setActivePanel(null)}
          />
        )}

        {activePanel === 'breakout' && (
          <BreakoutPanel
            meetingCode={code}
            breakoutState={breakoutState}
            participants={breakoutModalParticipants}
            myParticipantId={joinSession.participantId}
            isHost={isHost}
            busy={breakoutBusy}
            onCreateRooms={(payload) =>
              runBreakoutAction(() => createBreakoutRooms(code, payload), 'Failed to create breakout rooms.')
            }
            onAssignParticipant={(payload) =>
              runBreakoutAction(() => assignBreakoutParticipant(code, payload), 'Failed to assign participant.')
            }
            onOpenRooms={() =>
              runBreakoutAction(() => openBreakoutRooms(code), 'Failed to open breakout rooms.')
            }
            onCloseRooms={() =>
              runBreakoutAction(() => closeBreakoutRooms(code), 'Failed to close breakout rooms.')
            }
            onBroadcast={(msg) =>
              runBreakoutAction(async () => {
                await broadcastBreakoutMessage(code, msg);
                return null;
              }, 'Failed to send broadcast message.')
            }
            onJoinRoom={(roomId) =>
              runBreakoutAction(() => joinBreakoutRoomAsHost(code, roomId), 'Failed to join breakout room.')
            }
            onClose={() => setActivePanel(null)}
          />
        )}

        {activePanel === 'polls' && (
          <PollsPanel
            polls={polls}
            detailedResultsByPoll={detailedResultsByPoll}
            isHost={isHost}
            busy={pollsBusy}
            onCreatePoll={(payload) =>
              runPollAction(() => createPoll(code, payload), 'Failed to create poll.')
            }
            onLaunchPoll={(pollId) =>
              runPollAction(() => launchPoll(code, pollId), 'Failed to launch poll.')
            }
            onVotePoll={(pollId, optionIds) =>
              runPollAction(
                () => votePoll(code, pollId, optionIds, joinSession.joinToken),
                'Failed to submit vote.'
              )
            }
            onEndPoll={(pollId) =>
              runPollAction(() => endPoll(code, pollId), 'Failed to end poll.')
            }
            onFetchResults={handleFetchPollResults}
            onShareResults={handleSharePollResults}
            onExportPoll={handleExportPoll}
            onClose={() => setActivePanel(null)}
          />
        )}

        {sharedPollResults && (
          <SharedPollResultsModal
            results={sharedPollResults}
            isHost={isHost}
            onClose={() => setSharedPollResults(null)}
          />
        )}

        <HostControlsModal
          open={hostControlsOpen}
          participants={displayParticipants}
          waitingUsers={waitingUsers}
          myParticipantId={joinSession.participantId}
          isHost={isHost}
          meetingLocked={meetingLocked}
          waitingRoomEnabled={waitingRoomEnabled}
          togglingSettings={togglingSettings}
          onInviteCopy={handleCopyInvite}
          onMuteParticipant={handleMuteParticipantAction}
          onUnmuteParticipant={handleUnmuteParticipantAction}
          onMuteAll={handleMuteAllAction}
          onLowerAllHands={handleLowerAllHandsAction}
          onRemoveParticipant={handleRemoveParticipantAction}
          onPromoteCoHost={handlePromoteCoHostAction}
          onDemoteCoHost={handleDemoteCoHostAction}
          onAdmitUser={handleAdmitUserAction}
          onDenyUser={handleDenyUserAction}
          onToggleLock={handleToggleLockAction}
          onToggleWaitingRoom={handleToggleWaitingRoom}
          onClose={() => setHostControlsOpen(false)}
        />

        <EndMeetingDialog
          open={endDialogOpen}
          isHost={isHost}
          endingMeeting={endingMeeting}
          onEndForAll={handleEndForAll}
          onLeaveOnly={handleLeaveOnly}
          onCancel={() => setEndDialogOpen(false)}
        />

        <InviteModal
          open={inviteModalOpen}
          meeting={{
            meetingCode: code,
            title: meetingInfo?.title || `Meeting ${code}`,
          }}
          variant="meeting"
          onClose={() => setInviteModalOpen(false)}
        />

        <MeetingSettingsModal
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          micEnabled={media.micEnabled}
          cameraEnabled={media.cameraEnabled}
          isCameraForceDisabled={webrtc.isCameraForceDisabled}
          isScreenSharing={webrtc.isScreenSharing}
          viewMode={viewMode}
          isHost={isHost}
          isModerator={isModerator}
          hostPasscode={hostPasscode}
          passcodeRequired={Boolean(meetingInfo?.passcodeRequired)}
          passcodeBusy={passcodeBusy}
          onUpdatePasscode={handleUpdatePasscode}
          isRecording={Boolean(activeRecording)}
          isRecordingPaused={recordingPaused}
          recordingBusy={recordingBusy}
          participantCount={sortedDisplayParticipants.length}
          livePollsCount={livePollsCount}
          canOpenBreakout={canOpenBreakout}
          hasBreakoutFeature={Boolean(breakoutState?.rooms?.length > 0)}
          devices={media.devices}
          selectedMicId={media.selectedMicId}
          selectedCameraId={media.selectedCameraId}
          selectedSpeakerId={media.selectedSpeakerId}
          onSelectMic={media.selectMic}
          onSelectCamera={media.selectCamera}
          onSelectSpeaker={media.selectSpeaker}
          onToggleMic={handleToggleMic}
          onToggleCamera={handleToggleCamera}
          onToggleScreenShare={handleToggleScreenShare}
          onToggleViewMode={() => setViewMode((v) => (v === 'gallery' ? 'speaker' : 'gallery'))}
          onCopyInvite={handleCopyInvite}
          onToggleParticipants={() =>
            setActivePanel((curr) => (curr === 'participants' ? null : 'participants'))
          }
          onTogglePolls={() =>
            setActivePanel((curr) => (curr === 'polls' ? null : 'polls'))
          }
          onToggleBreakout={() =>
            setActivePanel((curr) => (curr === 'breakout' ? null : 'breakout'))
          }
          onToggleRecording={handleToggleRecording}
          onTogglePauseRecording={handleTogglePauseRecording}
          onOpenHostControls={() => setHostControlsOpen(true)}
          onOpenInvite={() => setInviteModalOpen(true)}
          onSendReaction={handleSendReaction}
          onOpenFullPreferences={() => setFullPrefsOpen(true)}
          captionsEnabled={captionsEnabled}
          onToggleCaptions={handleToggleCaptions}
          subtitleSize={subtitleSize}
          onChangeSubtitleSize={handleSubtitleSizeChange}
        />

        <WorkplaceSettingsModal
          open={fullPrefsOpen}
          initialTab="video"
          onClose={() => setFullPrefsOpen(false)}
        />
      </div>

      {/* Live Meeting Captions / Subtitles Overlay (Small default, adjustable S/M/L) */}
      {captionsEnabled && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-[76px] left-1/2 z-[28] flex max-w-[min(92vw,680px)] -translate-x-1/2 justify-center px-2"
        >
          <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-white/10 bg-[#0F1115]/80 px-2.5 py-1 text-white shadow-lg backdrop-blur-md">
            <span
              className={`min-w-0 leading-snug ${
                subtitleSize === 'large'
                  ? 'text-[15.5px]'
                  : subtitleSize === 'medium'
                    ? 'text-[13px]'
                    : 'text-[11px]'
              }`}
            >
              {liveCaptions.interimText ? (
                <>
                  <strong className="font-semibold text-[#60A5FA]">
                    {myParticipantRecord?.displayName || joinSession?.displayName || 'You'}:
                  </strong>{' '}
                  <span className="text-white/90">{liveCaptions.interimText}</span>
                </>
              ) : liveCaptionBanner?.text ? (
                <>
                  <strong className="font-semibold text-[#60A5FA]">
                    {liveCaptionBanner.speaker}:
                  </strong>{' '}
                  <span className="text-white">{liveCaptionBanner.text}</span>
                </>
              ) : (
                <span className="text-white/75">
                  {media.micEnabled && !mutedByHost && liveCaptions.supported
                    ? 'CC On · Listening for speech...'
                    : media.micEnabled && !mutedByHost
                      ? 'CC On · Waiting for captions'
                      : 'CC On · Mic muted'}
                </span>
              )}
            </span>

            <div className="flex shrink-0 items-center gap-0.5 rounded bg-white/10 p-0.5">
              {[
                { id: 'small', short: 'S', label: 'Small' },
                { id: 'medium', short: 'M', label: 'Medium' },
                { id: 'large', short: 'L', label: 'Large' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSubtitleSizeChange(opt.id)}
                  aria-pressed={subtitleSize === opt.id}
                  title={`${opt.label} subtitle size`}
                  className={`rounded px-1 py-0.5 text-[9.5px] font-semibold leading-none transition ${
                    subtitleSize === opt.id
                      ? 'bg-white text-black'
                      : 'text-white/75 hover:bg-white/15 hover:text-white'
                  }`}
                >
                  {opt.short}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Pitch-Black Bottom Toolbar */}
      <BottomToolbar
        micEnabled={media.micEnabled}
        cameraEnabled={media.cameraEnabled}
        isCameraForceDisabled={webrtc.isCameraForceDisabled}
        isScreenSharing={webrtc.isScreenSharing}
        handRaised={Boolean(myParticipantRecord?.handRaised)}
        captionsEnabled={captionsEnabled}
        participantCount={sortedDisplayParticipants.length}
        waitingCount={waitingUsers.length}
        unreadChatCount={unreadChatCount}
        livePollsCount={livePollsCount}
        pollsCount={polls.length}
        isHost={isHost}
        isRecording={Boolean(activeRecording)}
        isRecordingPaused={recordingPaused}
        recordingBusy={recordingBusy}
        recordingSaving={recordingSaving}
        hasBreakoutFeature={Boolean(breakoutState?.rooms?.length > 0)}
        activePanel={activePanel}
        devices={media.devices}
        selectedMicId={media.selectedMicId}
        selectedSpeakerId={media.selectedSpeakerId}
        onSelectMic={media.selectMic}
        onSelectSpeaker={media.selectSpeaker}
        onToggleMic={handleToggleMic}
        onToggleCamera={handleToggleCamera}
        onToggleScreenShare={handleToggleScreenShare}
        onToggleParticipants={() =>
          setActivePanel((curr) => (curr === 'participants' ? null : 'participants'))
        }
        onToggleChat={() => {
          setUnreadChatCount(0);
          setUnreadPrivateCount(0);
          setActivePanel((curr) => (curr === 'chat' ? null : 'chat'));
        }}
        onSendReaction={handleSendReaction}
        onToggleRaiseHand={() =>
          signaling.sendRaiseHand(!myParticipantRecord?.handRaised)
        }
        onToggleCaptions={handleToggleCaptions}
        onToggleRecording={handleToggleRecording}
        onTogglePauseRecording={handleTogglePauseRecording}
        onTogglePolls={() =>
          setActivePanel((curr) => (curr === 'polls' ? null : 'polls'))
        }
        onToggleBreakout={() =>
          setActivePanel((curr) => (curr === 'breakout' ? null : 'breakout'))
        }
        onOpenSettings={() => setSettingsOpen(true)}
        onRequestLeaveOrEnd={() => {
          if (isHost || preferences?.general?.confirmLeave !== false) {
            setEndDialogOpen(true);
          } else {
            handleLeaveOnly();
          }
        }}
        onUserActivity={markUserActivity}
      />
    </div>
  );
}
