import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveCaptions } from '../../hooks/useLiveCaptions';
import { useProcessedVideoStream } from '../../hooks/useProcessedVideoStream';
import {
  VIRTUAL_AVATARS,
  buildVideoCssFilter,
  getVideoEffectOverlayStyle,
  normalizeUserPreferences,
  resolveVirtualBackgroundDef,
} from '../../utils/userPreferences';
import { ErrorAlert, LoadingSpinner, MeetingStatusBadge } from '../StatusAlerts';
import { ZoomLogo } from '../common/ZoomLogo';
import { CaptionsIcon, MicIcon, VideoCameraIcon, VolumeIcon } from './CallIcons';

export function PreJoinScreen({
  meetingCode,
  meetingInfo,
  meetingLoading,
  meetingError,
  isAuthenticated,
  user,
  preferences,
  initialDisplayName,
  initialPasscode,
  media,
  joining,
  joinError,
  onRetryLookup,
  onJoinSubmit,
}) {
  const videoRef = useRef(null);
  const playbackUrlRef = useRef(null);
  const micRecorderRef = useRef(null);

  const normalizedPrefs = normalizeUserPreferences(preferences || user?.preferences);
  const generalPrefs = normalizedPrefs.general;
  const videoPrefs = normalizedPrefs.video;
  const audioPrefs = normalizedPrefs.audio;

  const authFullName = user?.fullName || user?.name || '';
  const [displayName, setDisplayName] = useState(
    initialDisplayName || authFullName || ''
  );
  const [nameEdited, setNameEdited] = useState(false);
  const [passcode, setPasscode] = useState(initialPasscode || '');
  const [audioLevel, setAudioLevel] = useState(0);
  const [validationError, setValidationError] = useState('');
  const [mirrorOverride, setMirrorOverride] = useState(null);
  const mirrored = mirrorOverride ?? (videoPrefs.mirrorVideo !== false);

  const [joinWithoutVideo, setJoinWithoutVideo] = useState(false);
  const [joinWithoutAudio, setJoinWithoutAudio] = useState(() => Boolean(audioPrefs.muteMicOnJoin));
  const [captionsEnabled, setCaptionsEnabled] = useState(
    () => videoPrefs.liveCaptionsEnabled !== false
  );
  const [subtitleSize, setSubtitleSize] = useState(() => videoPrefs.subtitleSize || 'small');

  const [speakerTestState, setSpeakerTestState] = useState('idle'); // 'idle' | 'playing' | 'ok' | 'fail'
  const [micTestState, setMicTestState] = useState('idle'); // 'idle' | 'recording' | 'ready' | 'playing'
  const [cameraTestState, setCameraTestState] = useState('idle'); // 'idle' | 'testing' | 'ok' | 'unavailable'

  const {
    devices,
    selectedCameraId,
    selectedMicId,
    selectedSpeakerId,
    selectCamera,
    selectMic,
    selectSpeaker,
    localStream,
    micEnabled,
    cameraEnabled,
    setMicState,
    setCameraState,
    toggleMic,
    toggleCamera,
    acquireMedia,
    mediaError,
    mediaLoading,
  } = media;

  // Keep pre-filled Display Name synchronized if AuthContext resolves user profile after mount
  useEffect(() => {
    if (!nameEdited && !initialDisplayName && authFullName && !displayName) {
      setDisplayName(authFullName);
    }
  }, [authFullName, displayName, initialDisplayName, nameEdited]);

  const {
    effectiveStream,
    isProcessed,
  } = useProcessedVideoStream({
    rawStream: localStream,
    cameraEnabled: cameraEnabled && !joinWithoutVideo,
    preferences: normalizedPrefs,
    enabled: cameraEnabled && !joinWithoutVideo,
    mirror: false,
  });

  const liveCaptions = useLiveCaptions({
    enabled: captionsEnabled,
    micActive: micEnabled && !joinWithoutAudio,
  });

  useEffect(() => {
    let active = true;
    acquireMedia(selectedCameraId, selectedMicId, {
      hdVideo: videoPrefs.hdVideo !== false,
    }).then(() => {
      if (active && audioPrefs.muteMicOnJoin) {
        setMicState(false);
      }
    });
    return () => {
      active = false;
      if (playbackUrlRef.current) {
        URL.revokeObjectURL(playbackUrlRef.current);
      }
      if (micRecorderRef.current?.state === 'recording') {
        micRecorderRef.current.stop();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = effectiveStream || null;
      if (effectiveStream) {
        videoRef.current.play?.().catch(() => {});
      }
    }
  }, [effectiveStream]);

  // Live microphone volume meter via Web Audio AnalyserNode.
  useEffect(() => {
    if (!localStream || !micEnabled || localStream.getAudioTracks().length === 0) {
      setAudioLevel(0);
      return undefined;
    }

    let rafId = null;
    let audioCtx = null;
    try {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioContextCtor();
      const source = audioCtx.createMediaStreamSource(localStream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const buffer = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(buffer);
        const avg = buffer.reduce((sum, v) => sum + v, 0) / buffer.length;
        setAudioLevel(Math.min(100, Math.round((avg / 128) * 100)));
        rafId = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Ignore Web Audio errors on unsupported environments.
    }

    return () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
      }
      audioCtx?.close?.().catch(() => {});
    };
  }, [localStream, micEnabled]);

  const handleTestCamera = async () => {
    setCameraTestState('testing');
    try {
      if (!cameraEnabled) {
        setCameraState(true);
        setJoinWithoutVideo(false);
      }
      const stream = localStream || (await acquireMedia());
      const videoTrack = stream?.getVideoTracks?.()[0];
      if (videoTrack && videoTrack.readyState === 'live') {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play?.().catch(() => {});
        }
        setCameraTestState('ok');
      } else {
        setCameraTestState('unavailable');
      }
    } catch {
      setCameraTestState('unavailable');
    }
  };

  const handleTestSpeaker = async () => {
    setSpeakerTestState('playing');
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) {
        return;
      }
      const ctx = new Ctor();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.25);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.9);
      osc.connect(gain);

      if (selectedSpeakerId && typeof Audio !== 'undefined' && ctx.createMediaStreamDestination) {
        const dest = ctx.createMediaStreamDestination();
        gain.connect(dest);
        const audio = new Audio();
        audio.srcObject = dest.stream;
        if (typeof audio.setSinkId === 'function') {
          await audio.setSinkId(selectedSpeakerId).catch(() => {});
        }
        await audio.play().catch(() => {});
      } else {
        gain.connect(ctx.destination);
      }

      osc.start();
      osc.stop(ctx.currentTime + 0.9);
      setTimeout(() => ctx.close().catch(() => {}), 1000);
    } catch {
      // Ignore audio output errors.
    }
  };

  const handleTestMicPlayback = () => {
    if (!localStream || localStream.getAudioTracks().length === 0 || typeof MediaRecorder === 'undefined') {
      return;
    }

    if (micTestState === 'ready' && playbackUrlRef.current) {
      setMicTestState('playing');
      const audio = new Audio(playbackUrlRef.current);
      if (selectedSpeakerId && typeof audio.setSinkId === 'function') {
        audio.setSinkId(selectedSpeakerId).catch(() => {});
      }
      audio.onended = () => setMicTestState('ready');
      audio.play().catch(() => setMicTestState('ready'));
      return;
    }

    if (micTestState === 'recording') {
      return;
    }

    try {
      const audioOnlyStream = new MediaStream(localStream.getAudioTracks());
      const chunks = [];
      const recorder = new MediaRecorder(audioOnlyStream);
      micRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };
      recorder.onstop = () => {
        if (chunks.length > 0) {
          if (playbackUrlRef.current) {
            URL.revokeObjectURL(playbackUrlRef.current);
          }
          const blob = new Blob(chunks, { type: chunks[0].type || 'audio/webm' });
          playbackUrlRef.current = URL.createObjectURL(blob);
          setMicTestState('ready');
        } else {
          setMicTestState('idle');
        }
      };
      setMicTestState('recording');
      recorder.start();
      setTimeout(() => {
        if (recorder.state === 'recording') {
          recorder.stop();
        }
      }, 2200);
    } catch {
      setMicTestState('idle');
    }
  };

  const isHostUser = Boolean(
    isAuthenticated &&
      user?.id != null &&
      meetingInfo?.hostId != null &&
      Number(user.id) === Number(meetingInfo.hostId)
  );

  const handleSubmit = (e) => {
    e.preventDefault();
    setValidationError('');

    const trimmedName = displayName.trim();
    if (!isAuthenticated && !trimmedName) {
      setValidationError('Please enter your display name to join as a guest.');
      return;
    }
    if (meetingInfo?.passcodeRequired && !isHostUser && !passcode.trim()) {
      setValidationError('Please enter the meeting passcode.');
      return;
    }

    onJoinSubmit({
      displayName: trimmedName || undefined,
      passcode: passcode.trim() || undefined,
      captionsEnabled,
      subtitleSize,
    });
  };

  const hasVideoTrack = Boolean(
    effectiveStream && effectiveStream.getVideoTracks().length > 0 && cameraEnabled && !joinWithoutVideo
  );
  const bgPreset = resolveVirtualBackgroundDef(videoPrefs);
  const avatarPreset = VIRTUAL_AVATARS.find(
    (av) => av.id === videoPrefs.virtualAvatar && av.id !== 'none'
  );
  const videoFilterCss = isProcessed ? 'none' : buildVideoCssFilter(videoPrefs);
  const effectOverlayStyle = isProcessed ? null : getVideoEffectOverlayStyle(videoPrefs);
  const showCameraFeed = hasVideoTrack && (!avatarPreset || isProcessed);
  const showProfilePhoto =
    generalPrefs.showAvatars !== false && Boolean(user?.avatarUrl) && !avatarPreset;
  const effectiveError = validationError || joinError;
  const requiresPasscode = Boolean(!isHostUser && (meetingInfo?.passcodeRequired || initialPasscode));
  const joinDisabled =
    joining || meetingLoading || meetingInfo?.status === 'ENDED' || meetingInfo?.locked;

  return (
    <main className="zm-prejoin-page flex min-h-screen items-center justify-center bg-[#0E0E10] px-4 py-6 text-white">
      <div className="zm-prejoin-card w-full max-w-xl rounded-2xl border border-white/10 bg-[#18181B] p-5 shadow-2xl sm:p-7">
        {/* Header */}
        <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <ZoomLogo variant="emblem-tight" size={44} decorative className="h-10 w-auto sm:h-11" />
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold text-white">
                {meetingInfo?.title || `Meeting ${meetingCode}`}
              </h1>
              <p className="mt-0.5 text-[11px] text-[#A1A1AA]">
                ID: <span className="font-mono text-white/90">{meetingCode}</span>
                {meetingInfo?.hostName ? ` · Host: ${meetingInfo.hostName}` : ''}
              </p>
            </div>
          </div>
          <div className="shrink-0">
            {meetingLoading ? (
              <LoadingSpinner size="sm" label="Checking..." />
            ) : (
              meetingInfo?.status && <MeetingStatusBadge status={meetingInfo.status} />
            )}
          </div>
        </div>

        {meetingError && (
          <div className="mt-3">
            <ErrorAlert message={meetingError} onRetry={onRetryLookup} />
          </div>
        )}

        {/* Camera Video Preview with Mirror Toggle */}
        <div
          className="relative mt-4 aspect-video overflow-hidden rounded-xl border border-white/10 bg-[#0E0E10]"
          style={videoPrefs.virtualBackground !== 'none' && bgPreset ? bgPreset.previewStyle : undefined}
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`h-full w-full ${
              videoPrefs.originalRatio ? 'bg-[#0E0E10] object-contain' : 'object-cover'
            } ${showCameraFeed ? 'block' : 'hidden'}`}
            style={{
              transform: mirrored ? 'scaleX(-1)' : 'none',
              filter: videoFilterCss !== 'none' ? videoFilterCss : undefined,
            }}
          />
          {effectOverlayStyle && showCameraFeed && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={effectOverlayStyle}
            />
          )}
          {!showCameraFeed && (
            <div className="flex h-full w-full flex-col items-center justify-center">
              {avatarPreset ? (
                <div
                  className="flex h-20 w-20 flex-col items-center justify-center rounded-2xl border border-white/25 text-white shadow-lg"
                  style={{ backgroundColor: 'var(--zm-avatar-bg, #0B5CFF)' }}
                >
                  <span className="text-xl font-bold tracking-wide">{avatarPreset.badge}</span>
                  <span className="text-[10px] uppercase tracking-wider text-white/85">
                    {avatarPreset.label}
                  </span>
                </div>
              ) : showProfilePhoto ? (
                <img
                  src={user.avatarUrl}
                  alt={`${displayName || authFullName || 'Guest'} profile`}
                  className="h-16 w-16 rounded-full border-2 object-cover shadow-md"
                  style={{ borderColor: 'var(--zm-avatar-ring, rgba(13, 148, 136, 0.5))' }}
                />
              ) : (
                <div
                  className="flex h-16 w-16 items-center justify-center rounded-full text-xl font-bold text-white"
                  style={{ backgroundColor: 'var(--zm-avatar-bg, #0D9488)' }}
                >
                  {(displayName || authFullName || 'G').slice(0, 2).toUpperCase()}
                </div>
              )}
              <p className="mt-2 text-xs text-[#A1A1AA]">
                {avatarPreset
                  ? `Virtual avatar: ${avatarPreset.label}`
                  : mediaLoading
                  ? 'Starting camera...'
                  : 'Camera off'}
              </p>
            </div>
          )}
          {(videoPrefs.virtualBackground !== 'none' || videoPrefs.videoFilter !== 'natural' || videoPrefs.videoEffect !== 'none') && (
            <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-full bg-black/60 px-2.5 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-sm">
              {[
                videoPrefs.virtualBackground !== 'none' ? bgPreset?.label : null,
                videoPrefs.videoFilter !== 'natural' ? videoPrefs.videoFilter : null,
                videoPrefs.videoEffect !== 'none' ? videoPrefs.videoEffect : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}

          {/* Top-right Mirror Toggle */}
          <button
            type="button"
            onClick={() => setMirrorOverride((m) => !(m ?? (videoPrefs.mirrorVideo !== false)))}
            aria-pressed={mirrored}
            className="absolute right-2.5 top-2.5 rounded-md bg-black/70 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm transition hover:bg-black/90"
          >
            {mirrored ? 'Mirrored' : 'Mirror Off'}
          </button>

          {/* Live Start-Meeting Subtitles (CC) Preview */}
          {captionsEnabled && (
            <div className="pointer-events-auto absolute bottom-14 left-1/2 z-10 flex max-w-[92%] -translate-x-1/2 items-center gap-1.5 rounded-lg border border-white/10 bg-black/75 px-2.5 py-1 text-white shadow-md backdrop-blur-md">
              <span
                className={`min-w-0 line-clamp-2 leading-snug ${
                  subtitleSize === 'large'
                    ? 'text-[14.5px]'
                    : subtitleSize === 'medium'
                      ? 'text-[12.5px]'
                      : 'text-[10.5px]'
                }`}
              >
                {liveCaptions.activeCaption ||
                  (micEnabled && !joinWithoutAudio && liveCaptions.supported
                    ? 'CC On · Speak to preview subtitles'
                    : micEnabled && !joinWithoutAudio
                      ? 'CC Ready (speech captions unsupported in browser)'
                      : 'CC On · Mic muted')}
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
                    onClick={() => setSubtitleSize(opt.id)}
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
          )}

          {/* Bottom-center Preview Media Controls */}
          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                const next = toggleMic();
                setJoinWithoutAudio(!next);
              }}
              aria-label={micEnabled ? 'Mute microphone in preview' : 'Unmute microphone in preview'}
              aria-pressed={!micEnabled}
              className={`flex h-10 w-10 items-center justify-center rounded-full text-white transition ${
                micEnabled ? 'bg-[#27272A]/90 hover:bg-[#3F3F46]' : 'bg-[#EB3941]'
              }`}
            >
              <MicIcon muted={!micEnabled} className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const next = toggleCamera();
                setJoinWithoutVideo(!next);
              }}
              aria-label={cameraEnabled ? 'Turn off camera in preview' : 'Turn on camera in preview'}
              aria-pressed={!cameraEnabled}
              className={`flex h-10 w-10 items-center justify-center rounded-full text-white transition ${
                cameraEnabled ? 'bg-[#27272A]/90 hover:bg-[#3F3F46]' : 'bg-[#EB3941]'
              }`}
            >
              <VideoCameraIcon off={!cameraEnabled} className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setCaptionsEnabled((curr) => !curr)}
              aria-label={captionsEnabled ? 'Disable live subtitles' : 'Enable live subtitles'}
              aria-pressed={captionsEnabled}
              title={captionsEnabled ? 'Subtitles (CC) On' : 'Subtitles (CC) Off'}
              className={`flex h-10 w-10 items-center justify-center rounded-full text-white transition ${
                captionsEnabled ? 'bg-[#0B5CFF] hover:bg-[#094ED4]' : 'bg-[#27272A]/90 hover:bg-[#3F3F46]'
              }`}
            >
              <CaptionsIcon active={captionsEnabled} className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Camera Test, Mic Level + Playback & Speaker Tone Tests */}
        <div className="mt-3 space-y-2.5 rounded-xl border border-white/10 bg-[#0E0E10] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#A1A1AA]">
              Mic Input:{' '}
              <strong className="text-white">{micEnabled ? `${audioLevel}%` : 'Muted'}</strong>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleTestCamera}
                className="rounded-lg border border-white/15 bg-[#18181B] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#27272A]"
              >
                {cameraTestState === 'testing'
                  ? 'Testing...'
                  : cameraTestState === 'ok'
                  ? 'Camera OK'
                  : 'Test Camera'}
              </button>
              <button
                type="button"
                onClick={handleTestMicPlayback}
                disabled={!localStream || !micEnabled}
                className="rounded-lg border border-white/15 bg-[#18181B] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#27272A] disabled:opacity-45"
              >
                {micTestState === 'recording'
                  ? 'Recording 2s...'
                  : micTestState === 'playing'
                  ? 'Playing...'
                  : micTestState === 'ready'
                  ? 'Playback'
                  : 'Test Mic'}
              </button>
            </div>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#27272A]">
            <div
              className="h-full rounded-full bg-[#14B8A6] transition-all duration-75"
              style={{ width: `${audioLevel}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
            <button
              type="button"
              onClick={handleTestSpeaker}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#18181B] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#27272A]"
            >
              <VolumeIcon className="h-3.5 w-3.5" />
              <span>Test Speaker</span>
            </button>

            <div className="flex items-center gap-2 text-[11px]">
              {cameraTestState === 'unavailable' && (
                <span className="text-[#F59E0B]">No active camera stream</span>
              )}
              {speakerTestState === 'playing' && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[#A1A1AA]">Hear tone?</span>
                  <button
                    type="button"
                    onClick={() => setSpeakerTestState('ok')}
                    className="rounded bg-[#0D9488] px-2 py-0.5 text-[11px] font-semibold text-white"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpeakerTestState('fail')}
                    className="rounded bg-[#EB3941] px-2 py-0.5 text-[11px] font-semibold text-white"
                  >
                    No
                  </button>
                </div>
              )}
              {speakerTestState === 'ok' && <span className="text-[#2DD4BF]">Speaker OK</span>}
              {speakerTestState === 'fail' && (
                <span className="text-[#F59E0B]">Try another speaker</span>
              )}
            </div>
          </div>
        </div>

        {mediaError && <p className="mt-2 text-xs text-[#F59E0B]">{mediaError}</p>}

        {/* Display Name, Passcode, Devices & Centered 56px Join Meeting Button */}
        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {effectiveError && <ErrorAlert message={effectiveError} />}

          <div>
            <label htmlFor="prejoin-name" className="block text-[13.5px] font-medium text-[#E4E4E7]">
              Display Name {!isAuthenticated && <span className="text-[#EB3941]">*</span>}
            </label>
            <input
              id="prejoin-name"
              type="text"
              value={displayName}
              onChange={(e) => {
                setNameEdited(true);
                setDisplayName(e.target.value);
              }}
              placeholder="Enter your display name"
              className="mt-1.5 h-11 w-full rounded-lg border border-white/15 bg-[#0E0E10] px-3.5 text-[14px] text-white placeholder:text-[#71717A] focus:border-[#0B5CFF] focus:outline-none"
            />
            {isAuthenticated && user?.email && (
              <p className="mt-1 text-xs text-[#9CA3AF]">
                Signed in as {authFullName || user.email}
              </p>
            )}
          </div>

          {isHostUser && meetingInfo?.passcodeRequired && (
            <div className="rounded-lg border border-[#0B5CFF]/35 bg-[#0B5CFF]/15 px-3 py-2 text-[13px] text-[#93C5FD]">
              Host access: You can start this passcode-protected meeting directly and manage the passcode inside call settings.
            </div>
          )}

          {requiresPasscode && (
            <div>
              <label htmlFor="prejoin-passcode" className="block text-[13.5px] font-medium text-[#E4E4E7]">
                Passcode (optional if open)
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  id="prejoin-passcode"
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter meeting passcode"
                  className="h-11 min-w-0 flex-1 rounded-lg border border-white/15 bg-[#0E0E10] px-3.5 text-[14px] text-white placeholder:text-[#71717A] focus:border-[#0B5CFF] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={joinDisabled}
                  className="h-11 shrink-0 rounded-lg bg-[#0B5CFF] px-4 text-[13.5px] font-semibold text-white transition hover:bg-[#1A73E8] disabled:opacity-50"
                >
                  Join
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div>
              <label htmlFor="select-camera" className="block text-xs font-medium text-[#A1A1AA]">
                Camera
              </label>
              <select
                id="select-camera"
                value={selectedCameraId}
                onChange={(e) => selectCamera(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-white/15 bg-[#0E0E10] px-2.5 text-[13px] text-white focus:border-[#0B5CFF] focus:outline-none"
              >
                {devices.cameras.length === 0 ? (
                  <option value="">No camera</option>
                ) : (
                  devices.cameras.map((cam, idx) => (
                    <option key={cam.deviceId || idx} value={cam.deviceId}>
                      {cam.label || `Camera ${idx + 1}`}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label htmlFor="select-mic" className="block text-xs font-medium text-[#A1A1AA]">
                Microphone
              </label>
              <select
                id="select-mic"
                value={selectedMicId}
                onChange={(e) => selectMic(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-white/15 bg-[#0E0E10] px-2.5 text-[13px] text-white focus:border-[#0B5CFF] focus:outline-none"
              >
                {devices.mics.length === 0 ? (
                  <option value="">No mic</option>
                ) : (
                  devices.mics.map((mic, idx) => (
                    <option key={mic.deviceId || idx} value={mic.deviceId}>
                      {mic.label || `Mic ${idx + 1}`}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label htmlFor="select-speaker" className="block text-xs font-medium text-[#A1A1AA]">
                Speaker
              </label>
              <select
                id="select-speaker"
                value={selectedSpeakerId}
                onChange={(e) => selectSpeaker(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-white/15 bg-[#0E0E10] px-2.5 text-[13px] text-white focus:border-[#0B5CFF] focus:outline-none"
              >
                {devices.speakers.length === 0 ? (
                  <option value="">Default</option>
                ) : (
                  devices.speakers.map((spk, idx) => (
                    <option key={spk.deviceId || idx} value={spk.deviceId}>
                      {spk.label || `Speaker ${idx + 1}`}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          {/* Join without video / audio checkboxes */}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-[13px] text-[#E4E4E7]">
            <label className="flex min-h-[28px] cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={joinWithoutAudio}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setJoinWithoutAudio(checked);
                  setMicState(!checked);
                }}
                className="h-4 w-4 shrink-0 cursor-pointer accent-[#0D9488]"
              />
              <span>Join without audio</span>
            </label>
            <label className="flex min-h-[28px] cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={joinWithoutVideo}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setJoinWithoutVideo(checked);
                  setCameraState(!checked);
                }}
                className="h-4 w-4 shrink-0 cursor-pointer accent-[#0D9488]"
              />
              <span>Join without video</span>
            </label>
          </div>

          {/* Large Centered 56px Join Meeting Button with "Join" tooltip */}
          <div className="flex justify-center pt-2">
            <button
              type="submit"
              disabled={joinDisabled}
              title="Join"
              aria-label="Join Meeting"
              className="flex h-14 min-h-[56px] w-full max-w-xs items-center justify-center rounded-full bg-[#0D9488] px-8 text-sm font-semibold text-white shadow-lg shadow-teal-900/35 transition hover:bg-[#0F766E] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {joining ? <LoadingSpinner size="sm" label="Joining..." /> : 'Join Meeting'}
            </button>
          </div>
        </form>

        <div className="mt-4 text-center">
          <Link
            to={isAuthenticated ? '/home' : '/join'}
            className="text-xs font-medium text-[#A1A1AA] hover:text-white hover:underline"
          >
            Cancel
          </Link>
        </div>
      </div>
    </main>
  );
}
