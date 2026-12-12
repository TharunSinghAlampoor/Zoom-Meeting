import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RectangleHorizontal,
  Repeat,
  RotateCcw,
  RotateCw,
  Settings,
  Upload,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { parseWebVttCues, srtToWebVtt } from '../utils/vttSubtitles';

const SUBTITLE_SIZE_OPTIONS = [
  { id: 'small', short: 'S', label: 'Small' },
  { id: 'medium', short: 'M', label: 'Medium' },
  { id: 'large', short: 'L', label: 'Large' },
];

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

const CLOUDINARY_QUALITY_OPTIONS = [
  { id: 'auto', label: 'Auto', badge: '' },
  { id: '1080', label: '1080p HD', badge: 'HD', transform: 'c_limit,h_1080,q_auto:best' },
  { id: '720', label: '720p', badge: 'HD', transform: 'c_limit,h_720,q_auto:good' },
  { id: '480', label: '480p', badge: '', transform: 'c_limit,h_480,q_auto:eco' },
  { id: '360', label: '360p (Data Saver)', badge: '', transform: 'c_limit,h_360,q_auto:low' },
];

function formatDuration(seconds) {
  const safe = Math.max(0, Number.isFinite(Number(seconds)) ? Math.floor(Number(seconds)) : 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function isSafeMediaUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/api/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'blob:';
  } catch {
    return false;
  }
}

function isCloudinaryVideoUrl(url) {
  if (typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'res.cloudinary.com' || parsed.hostname.endsWith('.cloudinary.com')) &&
      parsed.pathname.includes('/video/upload/')
    );
  } catch {
    return false;
  }
}

function canUseCloudinaryMp4Fallback(url) {
  if (!isCloudinaryVideoUrl(url)) return false;
  try {
    const parsed = new URL(url.trim());
    return /\.(webm|mkv|ogg)$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function buildQualitySourceUrl(baseSrc, qualityId, mp4Fallback = false) {
  if (!isSafeMediaUrl(baseSrc)) {
    return '';
  }
  if (!isCloudinaryVideoUrl(baseSrc)) {
    return baseSrc.trim();
  }
  const opt = CLOUDINARY_QUALITY_OPTIONS.find((q) => q.id === qualityId);
  const transforms = [];
  if (mp4Fallback) {
    transforms.push('f_mp4', 'vc_auto');
  }
  if (opt?.transform) {
    transforms.push(opt.transform);
  } else if (mp4Fallback) {
    transforms.push('q_auto');
  }
  if (transforms.length === 0) {
    return baseSrc.trim();
  }
  try {
    const parsed = new URL(baseSrc.trim());
    parsed.pathname = parsed.pathname.replace('/video/upload/', `/video/upload/${transforms.join(',')}/`);
    if (mp4Fallback) {
      parsed.pathname = parsed.pathname.replace(/\.(webm|mkv|ogg)$/i, '.mp4');
    }
    return parsed.toString();
  } catch {
    return baseSrc.trim();
  }
}

function getSubtitleTextClass(size, isFullscreen) {
  if (size === 'large') {
    return isFullscreen ? 'text-[19.5px] leading-snug' : 'text-[16px] leading-snug';
  }
  if (size === 'medium') {
    return isFullscreen ? 'text-[16px] leading-snug' : 'text-[13.5px] leading-snug';
  }
  return isFullscreen ? 'text-[13.5px] leading-snug' : 'text-[11.5px] leading-snug';
}

/**
 * YouTube-style dark video player with custom red progress scrubber, hover timestamp preview,
 * -10s/+10s skips (plus double-click & J/L/Arrow shortcuts), duration/seek fallback for WebM streams,
 * WebVTT Captions (CC) with Small/Medium/Large sizing, playback speed, quality selector, PiP, Theater, and Fullscreen.
 */
export function VideoPlayer({
  src,
  mimeType = 'video/mp4',
  title,
  poster,
  durationSeconds = 0,
  subtitleVtt = '',
  subtitleUrl = '',
  defaultSubtitleSize = 'small',
  onSubtitleSizeChange,
  theaterMode = false,
  onToggleTheater,
  onRefreshSource,
}) {
  const wrapperRef = useRef(null);
  const videoRef = useRef(null);
  const progressRef = useRef(null);
  const fileInputRef = useRef(null);
  const hideControlsTimerRef = useRef(null);
  const flashTimerRef = useRef(null);
  const skipTimerRef = useRef(null);
  const clickTimerRef = useRef(null);
  const pendingRestoreRef = useRef(null);
  const lastValidTimeRef = useRef(0);
  const initialPlayAttemptedRef = useRef(false);
  const hasTriedRefreshRef = useRef(false);
  const lastRefreshedUrlRef = useRef('');

  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [ended, setEnded] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [mediaDuration, setMediaDuration] = useState(0);
  const [bufferedPercent, setBufferedPercent] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [volumeExpanded, setVolumeExpanded] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [loop, setLoop] = useState(false);
  const [quality, setQuality] = useState('auto');
  const [mp4FallbackActive, setMp4FallbackActive] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [nativeHeight, setNativeHeight] = useState(0);
  const [qualityFallbackNotice, setQualityFallbackNotice] = useState('');

  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPanel, setSettingsPanel] = useState('main'); // 'main' | 'speed' | 'quality' | 'subtitles'

  const [scrubbing, setScrubbing] = useState(false);
  const [hoverTime, setHoverTime] = useState(null);
  const [hoverXPercent, setHoverXPercent] = useState(0);
  const [playbackError, setPlaybackError] = useState('');

  const [centerFlash, setCenterFlash] = useState(null); // 'play' | 'pause' | null
  const [skipFeedback, setSkipFeedback] = useState(null); // { dir: 'back' | 'forward', sec: 10, key }

  const [uploadedVtt, setUploadedVtt] = useState('');
  const [fetchedUrlVtt, setFetchedUrlVtt] = useState('');
  const effectiveVtt = uploadedVtt || subtitleVtt || fetchedUrlVtt || '';
  const parsedCues = useMemo(() => parseWebVttCues(effectiveVtt), [effectiveVtt]);
  const hasSubtitleSource = parsedCues.length > 0;

  const [captionsEnabled, setCaptionsEnabled] = useState(() =>
    Boolean(subtitleVtt || subtitleUrl)
  );
  const [subtitleSize, setSubtitleSize] = useState(defaultSubtitleSize || 'small');

  const supportsCloudinaryQuality = useMemo(() => isCloudinaryVideoUrl(src), [src]);
  const activeSrc = useMemo(
    () => buildQualitySourceUrl(src, quality, mp4FallbackActive),
    [src, quality, mp4FallbackActive]
  );

  const effectiveDuration = useMemo(() => {
    const fallback = Math.max(0, Number(durationSeconds) || 0);
    if (mediaDuration > 0 && Number.isFinite(mediaDuration)) {
      return Math.max(mediaDuration, currentTime);
    }
    if (fallback > 0) {
      return Math.max(fallback, currentTime);
    }
    return currentTime;
  }, [mediaDuration, durationSeconds, currentTime]);

  const progressPercent = useMemo(() => {
    if (!effectiveDuration || effectiveDuration <= 0) {
      return 0;
    }
    return Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100));
  }, [currentTime, effectiveDuration]);

  const activeCueText = useMemo(() => {
    if (!captionsEnabled || parsedCues.length === 0) {
      return '';
    }
    const matching = parsedCues.filter(
      (cue) => currentTime >= cue.startSec && currentTime <= cue.endSec
    );
    if (matching.length === 0) {
      return '';
    }
    return matching.map((c) => c.text).join('\n');
  }, [captionsEnabled, parsedCues, currentTime]);

  useEffect(() => {
    setUploadedVtt('');
    setFetchedUrlVtt('');
    setPlaybackError('');
    setQualityFallbackNotice('');
    setQuality('auto');
    setMp4FallbackActive(false);
    setPlaying(false);
    setBuffering(Boolean(src));
    setMediaDuration(0);
    setCurrentTime(0);
    setBufferedPercent(0);
    setNativeHeight(0);
    setEnded(false);
    setCaptionsEnabled(Boolean(subtitleVtt || subtitleUrl));
    initialPlayAttemptedRef.current = false;
    if (src !== lastRefreshedUrlRef.current) {
      hasTriedRefreshRef.current = false;
      lastRefreshedUrlRef.current = '';
    }
  }, [src, subtitleVtt, subtitleUrl]);

  useEffect(() => {
    const video = videoRef.current;
    if (!activeSrc) {
      setBuffering(false);
      setPlaybackError('Invalid or unavailable recording stream URL.');
      return;
    }
    setPlaybackError('');
    setBuffering(true);
    if (video) {
      try {
        video.load();
      } catch {
        // Ignore load errors handled via onError.
      }
    }
  }, [activeSrc, reloadNonce]);

  useEffect(() => {
    if (defaultSubtitleSize) {
      setSubtitleSize(defaultSubtitleSize);
    }
  }, [defaultSubtitleSize]);

  useEffect(() => {
    if (!subtitleUrl || !isSafeMediaUrl(subtitleUrl) || uploadedVtt || subtitleVtt) {
      return undefined;
    }
    let active = true;
    fetch(subtitleUrl)
      .then((res) => (res.ok ? res.text() : ''))
      .then((text) => {
        if (active && text) {
          setFetchedUrlVtt(srtToWebVtt(text));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [subtitleUrl, uploadedVtt, subtitleVtt]);

  const bumpControlsVisibility = useCallback(() => {
    setControlsVisible(true);
    if (hideControlsTimerRef.current) {
      window.clearTimeout(hideControlsTimerRef.current);
    }
    hideControlsTimerRef.current = window.setTimeout(() => {
      const video = videoRef.current;
      if (video && !video.paused && !settingsOpen && !scrubbing) {
        setControlsVisible(false);
      }
    }, 2600);
  }, [settingsOpen, scrubbing]);

  useEffect(() => {
    bumpControlsVisibility();
    return () => {
      if (hideControlsTimerRef.current) {
        window.clearTimeout(hideControlsTimerRef.current);
      }
    };
  }, [bumpControlsVisibility, playing, settingsOpen, scrubbing]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement === wrapperRef.current));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      if (skipTimerRef.current) window.clearTimeout(skipTimerRef.current);
      if (clickTimerRef.current) window.clearTimeout(clickTimerRef.current);
    };
  }, []);

  const triggerCenterFlash = useCallback((kind) => {
    setCenterFlash(kind);
    if (flashTimerRef.current) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => setCenterFlash(null), 480);
  }, []);

  const triggerSkipBadge = useCallback((dir, sec = 10) => {
    setSkipFeedback({ dir, sec, key: Date.now() });
    if (skipTimerRef.current) {
      window.clearTimeout(skipTimerRef.current);
    }
    skipTimerRef.current = window.setTimeout(() => setSkipFeedback(null), 650);
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || !activeSrc) {
      return;
    }
    bumpControlsVisibility();
    if (video.paused || video.ended) {
      setPlaybackError('');
      video.play().catch((err) => {
        setBuffering(false);
        setPlaying(false);
        if (err?.name !== 'AbortError' && err?.name !== 'NotAllowedError') {
          setPlaybackError('Unable to start playback for this recording stream.');
        }
      });
      triggerCenterFlash('play');
    } else {
      video.pause();
      triggerCenterFlash('pause');
    }
  }, [activeSrc, bumpControlsVisibility, triggerCenterFlash]);

  const seekTo = useCallback(
    (targetSeconds) => {
      const video = videoRef.current;
      if (!video) {
        return;
      }
      const maxTime = effectiveDuration > 0 ? effectiveDuration : Number.MAX_SAFE_INTEGER;
      const clamped = Math.max(0, Math.min(maxTime, Number(targetSeconds) || 0));
      try {
        video.currentTime = clamped;
      } catch {
        // Ignore seek on unbuffered streams.
      }
      setCurrentTime(clamped);
      lastValidTimeRef.current = clamped;
      setEnded(false);
      bumpControlsVisibility();
    },
    [effectiveDuration, bumpControlsVisibility]
  );

  const skipBy = useCallback(
    (deltaSeconds) => {
      const video = videoRef.current;
      const current = video ? video.currentTime : currentTime;
      seekTo(current + deltaSeconds);
      triggerSkipBadge(deltaSeconds < 0 ? 'back' : 'forward', Math.abs(deltaSeconds));
    },
    [currentTime, seekTo, triggerSkipBadge]
  );

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    const nextMuted = !muted;
    video.muted = nextMuted;
    if (!nextMuted && volume === 0) {
      video.volume = 0.6;
      setVolume(0.6);
    }
    setMuted(nextMuted);
    bumpControlsVisibility();
  }, [muted, volume, bumpControlsVisibility]);

  const handleVolumeChange = useCallback(
    (nextVal) => {
      const clamped = Math.max(0, Math.min(1, Number(nextVal)));
      const video = videoRef.current;
      if (video) {
        video.volume = clamped;
        video.muted = clamped === 0;
      }
      setVolume(clamped);
      setMuted(clamped === 0);
      bumpControlsVisibility();
    },
    [bumpControlsVisibility]
  );

  const handleSpeedChange = useCallback(
    (rate) => {
      const video = videoRef.current;
      if (video) {
        video.playbackRate = rate;
      }
      setPlaybackRate(rate);
      setSettingsPanel('main');
      bumpControlsVisibility();
    },
    [bumpControlsVisibility]
  );

  const handleQualityChange = useCallback(
    (nextQuality) => {
      if (!supportsCloudinaryQuality || nextQuality === quality) {
        setSettingsPanel('main');
        return;
      }
      const video = videoRef.current;
      pendingRestoreRef.current = {
        time: video ? video.currentTime : currentTime,
        wasPlaying: video ? !video.paused : false,
        rate: playbackRate,
      };
      setQualityFallbackNotice('');
      setQuality(nextQuality);
      setSettingsPanel('main');
      bumpControlsVisibility();
    },
    [supportsCloudinaryQuality, quality, currentTime, playbackRate, bumpControlsVisibility]
  );

  const toggleFullscreen = useCallback(() => {
    const el = wrapperRef.current;
    if (!el) {
      return;
    }
    if (document.fullscreenElement === el) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
    bumpControlsVisibility();
  }, [bumpControlsVisibility]);

  const togglePip = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) {
      return;
    }
    try {
      if (document.pictureInPictureElement === video) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // Ignore PiP rejection.
    }
    bumpControlsVisibility();
  }, [bumpControlsVisibility]);

  const handleSizeSelect = useCallback(
    (nextSize) => {
      setSubtitleSize(nextSize);
      onSubtitleSizeChange?.(nextSize);
      bumpControlsVisibility();
    },
    [onSubtitleSizeChange, bumpControlsVisibility]
  );

  const toggleCaptions = useCallback(() => {
    setCaptionsEnabled((curr) => !curr);
    bumpControlsVisibility();
  }, [bumpControlsVisibility]);

  const handleSubtitleFileUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      const vtt = srtToWebVtt(text);
      if (parseWebVttCues(vtt).length > 0) {
        setUploadedVtt(vtt);
        setCaptionsEnabled(true);
        setSettingsPanel('main');
      }
    } catch {
      // Ignore unreadable subtitle file.
    }
  };

  // Pointer scrubbing on the YouTube red progress bar
  const computeScrubInfo = useCallback(
    (clientX) => {
      const bar = progressRef.current;
      if (!bar) {
        return { pct: 0, sec: 0 };
      }
      const rect = bar.getBoundingClientRect();
      const ratio = rect.width > 0 ? Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) : 0;
      const dur = effectiveDuration > 0 ? effectiveDuration : 0;
      return { pct: ratio * 100, sec: ratio * dur };
    },
    [effectiveDuration]
  );

  const handleProgressPointerDown = (e) => {
    e.stopPropagation();
    setScrubbing(true);
    const { pct, sec } = computeScrubInfo(e.clientX);
    setHoverXPercent(pct);
    setHoverTime(sec);
    seekTo(sec);
  };

  useEffect(() => {
    if (!scrubbing) {
      return undefined;
    }
    const onMove = (e) => {
      const { pct, sec } = computeScrubInfo(e.clientX);
      setHoverXPercent(pct);
      setHoverTime(sec);
      seekTo(sec);
    };
    const onUp = () => {
      setScrubbing(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [scrubbing, computeScrubInfo, seekTo]);

  // Close settings menu when clicking outside
  useEffect(() => {
    if (!settingsOpen) {
      return undefined;
    }
    const onOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setSettingsOpen(false);
        setSettingsPanel('main');
      }
    };
    window.addEventListener('pointerdown', onOutside);
    return () => window.removeEventListener('pointerdown', onOutside);
  }, [settingsOpen]);

  // Keyboard shortcuts scoped cleanly to focused player
  const handleKeyDown = (e) => {
    const tag = e.target?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      return;
    }
    const key = e.key.toLowerCase();
    if (e.key === ' ' || key === 'k') {
      e.preventDefault();
      togglePlay();
    } else if (key === 'j') {
      e.preventDefault();
      skipBy(-10);
    } else if (key === 'l') {
      e.preventDefault();
      skipBy(10);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      skipBy(-5);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      skipBy(5);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      handleVolumeChange((muted ? 0 : volume) + 0.05);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      handleVolumeChange((muted ? 0 : volume) - 0.05);
    } else if (key === 'm') {
      e.preventDefault();
      toggleMute();
    } else if (key === 'c') {
      e.preventDefault();
      toggleCaptions();
    } else if (key === 'f') {
      e.preventDefault();
      toggleFullscreen();
    } else if (key === 't' && onToggleTheater) {
      e.preventDefault();
      onToggleTheater();
    } else if (/^[0-9]$/.test(e.key) && effectiveDuration > 0) {
      e.preventDefault();
      seekTo((Number(e.key) / 10) * effectiveDuration);
    } else if (e.key === 'Escape' && settingsOpen) {
      e.stopPropagation();
      setSettingsOpen(false);
      setSettingsPanel('main');
    }
  };

  // Stage click vs YouTube-style left/right double-click skip & center fullscreen
  const handleStageClick = (e) => {
    if (settingsOpen) {
      setSettingsOpen(false);
      setSettingsPanel('main');
      return;
    }
    if (e.detail >= 2) {
      return;
    }
    if (clickTimerRef.current) {
      window.clearTimeout(clickTimerRef.current);
    }
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      togglePlay();
    }, 180);
  };

  const handleStageDoubleClick = (e) => {
    if (clickTimerRef.current) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) {
      toggleFullscreen();
      return;
    }
    const relX = (e.clientX - rect.left) / rect.width;
    if (relX < 0.35) {
      skipBy(-10);
    } else if (relX > 0.65) {
      skipBy(10);
    } else {
      toggleFullscreen();
    }
  };

  const handleLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    setBuffering(false);
    setPlaybackError('');
    if (video.videoHeight > 0) {
      setNativeHeight(video.videoHeight);
    }
    if (Number.isFinite(video.duration) && video.duration > 0) {
      setMediaDuration(video.duration);
    } else if (video.seekable && video.seekable.length > 0) {
      const end = video.seekable.end(video.seekable.length - 1);
      if (Number.isFinite(end) && end > 0) {
        setMediaDuration(end);
      }
    }
    video.playbackRate = playbackRate;
    video.volume = volume;
    video.muted = muted;

    if (pendingRestoreRef.current) {
      const { time, wasPlaying, rate } = pendingRestoreRef.current;
      pendingRestoreRef.current = null;
      if (Number.isFinite(time) && time > 0) {
        try {
          video.currentTime = time;
          setCurrentTime(time);
        } catch {
          // Ignore seek restore failures.
        }
      }
      video.playbackRate = rate;
      if (wasPlaying) {
        video.play().catch(() => {
          setBuffering(false);
          setPlaying(false);
        });
      }
    }
  };

  const handleCanPlay = () => {
    setBuffering(false);
    const video = videoRef.current;
    if (!video || initialPlayAttemptedRef.current || pendingRestoreRef.current) {
      return;
    }
    initialPlayAttemptedRef.current = true;
    if (video.paused) {
      video.play().catch((err) => {
        setBuffering(false);
        setPlaying(false);
        setControlsVisible(true);
        if (err?.name && err.name !== 'NotAllowedError' && err.name !== 'AbortError') {
          console.warn('Initial playback deferred:', err.name);
        }
      });
    }
  };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    if (!scrubbing) {
      setCurrentTime(video.currentTime);
      lastValidTimeRef.current = video.currentTime;
    }
    if (Number.isFinite(video.duration) && video.duration > 0) {
      setMediaDuration(video.duration);
    } else if (video.seekable && video.seekable.length > 0) {
      const end = video.seekable.end(video.seekable.length - 1);
      if (Number.isFinite(end) && end > 0) {
        setMediaDuration(end);
      }
    }
    if (video.buffered && video.buffered.length > 0 && effectiveDuration > 0) {
      const bufEnd = video.buffered.end(video.buffered.length - 1);
      setBufferedPercent(Math.min(100, Math.max(0, (bufEnd / effectiveDuration) * 100)));
    }
  };

  const handleVideoError = async () => {
    const video = videoRef.current;
    const mediaErrCode = video?.error?.code;
    if (mediaErrCode === 1) {
      return;
    }
    if (quality !== 'auto') {
      pendingRestoreRef.current = {
        time: lastValidTimeRef.current,
        wasPlaying: playing,
        rate: playbackRate,
      };
      setQuality('auto');
      setQualityFallbackNotice('Quality unavailable — switched to Auto');
      return;
    }
    if (!mp4FallbackActive && canUseCloudinaryMp4Fallback(src)) {
      pendingRestoreRef.current = {
        time: lastValidTimeRef.current,
        wasPlaying: true,
        rate: playbackRate,
      };
      setMp4FallbackActive(true);
      setQualityFallbackNotice('Switched to MP4 stream for compatibility');
      return;
    }
    if (onRefreshSource && !hasTriedRefreshRef.current) {
      hasTriedRefreshRef.current = true;
      setBuffering(true);
      const nextUrl = await onRefreshSource().catch(() => '');
      if (nextUrl && nextUrl !== src) {
        lastRefreshedUrlRef.current = nextUrl;
        return;
      }
      if (nextUrl && nextUrl === src) {
        lastRefreshedUrlRef.current = nextUrl;
        setReloadNonce((n) => n + 1);
        return;
      }
    }
    setBuffering(false);
    setPlaying(false);
    if (mediaErrCode === 2) {
      setPlaybackError('Network or authorization error while loading the recording stream.');
    } else if (mediaErrCode === 3) {
      setPlaybackError('This recording could not be decoded by your browser.');
    } else if (mediaErrCode === 4) {
      setPlaybackError('Recording stream unavailable or unsupported by this browser.');
    } else {
      setPlaybackError('Unable to play this recording stream.');
    }
  };

  const handleRetryPlayback = async () => {
    setPlaybackError('');
    setBuffering(true);
    lastRefreshedUrlRef.current = '';
    hasTriedRefreshRef.current = false;
    initialPlayAttemptedRef.current = false;
    if (onRefreshSource) {
      const nextUrl = await onRefreshSource().catch(() => '');
      if (nextUrl && nextUrl !== src) {
        lastRefreshedUrlRef.current = nextUrl;
        return;
      }
    }
    setReloadNonce((n) => n + 1);
  };

  const activeQualityLabel = useMemo(() => {
    if (quality === 'auto') {
      return nativeHeight > 0 ? `Auto (${nativeHeight}p)` : 'Auto';
    }
    const found = CLOUDINARY_QUALITY_OPTIONS.find((q) => q.id === quality);
    return found?.label || `${quality}p`;
  }, [quality, nativeHeight]);

  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <div
      ref={wrapperRef}
      tabIndex={0}
      role="region"
      aria-label={title || 'Sabha Video Player'}
      onKeyDown={handleKeyDown}
      onMouseMove={bumpControlsVisibility}
      onTouchStart={bumpControlsVisibility}
      onMouseLeave={() => {
        if (playing && !settingsOpen && !scrubbing) {
          setControlsVisible(false);
        }
        setHoverTime(null);
      }}
      className="group relative aspect-video w-full select-none overflow-hidden rounded-lg bg-black text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF0033]"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".vtt,.srt,text/vtt,application/x-subrip"
        className="hidden"
        onChange={handleSubtitleFileUpload}
      />

      <video
        ref={videoRef}
        src={activeSrc || undefined}
        poster={poster || undefined}
        loop={loop}
        playsInline
        preload="auto"
        onClick={handleStageClick}
        onDoubleClick={handleStageDoubleClick}
        onLoadedMetadata={handleLoadedMetadata}
        onLoadedData={() => setBuffering(false)}
        onCanPlay={handleCanPlay}
        onCanPlayThrough={() => setBuffering(false)}
        onDurationChange={handleLoadedMetadata}
        onTimeUpdate={handleTimeUpdate}
        onWaiting={() => setBuffering(true)}
        onStalled={() => setBuffering(false)}
        onPlaying={() => {
          setBuffering(false);
          setPlaying(true);
          setEnded(false);
        }}
        onPause={() => {
          setBuffering(false);
          setPlaying(false);
        }}
        onEnded={() => {
          setBuffering(false);
          setPlaying(false);
          setEnded(true);
          setControlsVisible(true);
        }}
        onError={handleVideoError}
        className="h-full w-full cursor-pointer object-contain"
      />

      {/* Top Gradient Title & Quick Status */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 bg-gradient-to-b from-black/75 via-black/30 to-transparent px-3.5 pb-6 pt-2.5 transition-opacity duration-200 ${
          controlsVisible || !playing ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <p className="truncate text-xs font-medium text-white/95 drop-shadow">
          {title || 'Sabha Meeting Recording'}
        </p>
        {qualityFallbackNotice && (
          <span className="shrink-0 rounded bg-black/70 px-2 py-0.5 text-[10px] text-amber-300">
            {qualityFallbackNotice}
          </span>
        )}
      </div>

      {/* Buffering Spinner */}
      {buffering && !playbackError && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <Loader2 className="h-10 w-10 animate-spin text-white/90 drop-shadow-lg" />
        </div>
      )}

      {/* Initial / Paused Center Play Button */}
      {(!playing || ended) && !buffering && !playbackError && (
        <button
          type="button"
          onClick={togglePlay}
          aria-label={ended ? 'Replay video' : 'Play video'}
          className="absolute left-1/2 top-1/2 z-10 flex h-14 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-2xl bg-[#FF0033]/92 text-white shadow-2xl transition hover:scale-105 hover:bg-[#FF0033]"
        >
          {ended ? <RotateCcw className="h-7 w-7" /> : <Play className="ml-0.5 h-7 w-7 fill-white" />}
        </button>
      )}

      {/* Center Play/Pause Flash Feedback */}
      {centerFlash && (
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-20 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 animate-ping items-center justify-center rounded-full bg-black/60 text-white">
          {centerFlash === 'play' ? (
            <Play className="ml-0.5 h-6 w-6 fill-white" />
          ) : (
            <Pause className="h-6 w-6 fill-white" />
          )}
        </div>
      )}

      {/* Left/Right Skip 10s Feedback Pill */}
      {skipFeedback && (
        <div
          key={skipFeedback.key}
          className={`pointer-events-none absolute top-1/2 z-20 flex -translate-y-1/2 items-center gap-1.5 rounded-full bg-black/75 px-3.5 py-2 text-xs font-semibold text-white shadow-lg backdrop-blur-sm ${
            skipFeedback.dir === 'back' ? 'left-6 sm:left-12' : 'right-6 sm:right-12'
          }`}
        >
          {skipFeedback.dir === 'back' ? (
            <>
              <RotateCcw className="h-4 w-4" />
              <span>-{skipFeedback.sec}s</span>
            </>
          ) : (
            <>
              <span>+{skipFeedback.sec}s</span>
              <RotateCw className="h-4 w-4" />
            </>
          )}
        </div>
      )}

      {/* Live WebVTT Subtitle Cue Display (Small by default) */}
      {captionsEnabled && (activeCueText || (!hasSubtitleSource && controlsVisible)) && (
        <div
          aria-live="polite"
          className={`pointer-events-none absolute left-1/2 z-10 flex max-w-[88%] -translate-x-1/2 justify-center text-center transition-all duration-200 ${
            controlsVisible ? 'bottom-16 sm:bottom-[68px]' : 'bottom-4'
          }`}
        >
          {activeCueText ? (
            <span
              className={`whitespace-pre-line rounded bg-black/82 px-2.5 py-1 font-medium text-white shadow-md ${getSubtitleTextClass(
                subtitleSize,
                isFullscreen
              )}`}
            >
              {activeCueText}
            </span>
          ) : (
            <span className="rounded bg-black/75 px-2.5 py-1 text-[10.5px] text-white/85">
              No saved captions in this clip &mdash; open{' '}
              <strong className="text-white">⚙ Settings &rarr; Subtitles</strong> to load .vtt/.srt
            </span>
          )}
        </div>
      )}

      {/* Playback Error Overlay */}
      {playbackError && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/85 px-4 text-center">
          <p role="alert" className="max-w-md text-xs font-medium text-red-400 sm:text-sm">
            {playbackError}
          </p>
          <button
            type="button"
            onClick={handleRetryPlayback}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/15 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry Playback</span>
          </button>
        </div>
      )}

      {/* YouTube-Style Settings Gear Popover */}
      {settingsOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-14 right-3 z-30 w-60 overflow-hidden rounded-xl border border-white/15 bg-[#1C1C1F]/95 text-xs text-white shadow-2xl backdrop-blur-md"
        >
          {settingsPanel === 'main' && (
            <div className="divide-y divide-white/10 py-1">
              <button
                type="button"
                onClick={() => setSettingsPanel('subtitles')}
                className="flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-white/10"
              >
                <span className="flex items-center gap-2 font-medium">
                  <Captions className="h-4 w-4 text-white/80" />
                  <span>Subtitles / CC</span>
                </span>
                <span className="flex items-center gap-1 text-[11px] text-white/70">
                  <span className="capitalize">
                    {captionsEnabled ? `On (${subtitleSize})` : 'Off'}
                  </span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSettingsPanel('speed')}
                className="flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-white/10"
              >
                <span className="flex items-center gap-2 font-medium">
                  <RotateCw className="h-4 w-4 text-white/80" />
                  <span>Playback speed</span>
                </span>
                <span className="flex items-center gap-1 text-[11px] text-white/70">
                  <span>{playbackRate === 1 ? 'Normal' : `${playbackRate}x`}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSettingsPanel('quality')}
                className="flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-white/10"
              >
                <span className="flex items-center gap-2 font-medium">
                  <Settings className="h-4 w-4 text-white/80" />
                  <span>Quality</span>
                </span>
                <span className="flex items-center gap-1 text-[11px] text-white/70">
                  <span>{activeQualityLabel}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setLoop((curr) => !curr)}
                className="flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-white/10"
              >
                <span className="flex items-center gap-2 font-medium">
                  <Repeat className="h-4 w-4 text-white/80" />
                  <span>Loop video</span>
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    loop ? 'bg-[#FF0033] text-white' : 'bg-white/10 text-white/70'
                  }`}
                >
                  {loop ? 'On' : 'Off'}
                </span>
              </button>
            </div>
          )}

          {settingsPanel === 'speed' && (
            <div className="py-1">
              <button
                type="button"
                onClick={() => setSettingsPanel('main')}
                className="flex w-full items-center gap-1.5 border-b border-white/10 px-3 py-2 text-left font-semibold text-white hover:bg-white/10"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>Playback speed</span>
              </button>
              <div className="max-h-52 overflow-y-auto py-1">
                {SPEED_OPTIONS.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => handleSpeedChange(rate)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-white/10"
                  >
                    <span>{rate === 1 ? 'Normal (1x)' : `${rate}x`}</span>
                    {playbackRate === rate && <Check className="h-3.5 w-3.5 text-[#FF0033]" />}
                  </button>
                ))}
              </div>
            </div>
          )}

          {settingsPanel === 'quality' && (
            <div className="py-1">
              <button
                type="button"
                onClick={() => setSettingsPanel('main')}
                className="flex w-full items-center gap-1.5 border-b border-white/10 px-3 py-2 text-left font-semibold text-white hover:bg-white/10"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>Quality</span>
              </button>
              <div className="py-1">
                {supportsCloudinaryQuality ? (
                  CLOUDINARY_QUALITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleQualityChange(opt.id)}
                      className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-white/10"
                    >
                      <span>
                        {opt.id === 'auto' && nativeHeight > 0
                          ? `Auto (${nativeHeight}p)`
                          : opt.label}
                      </span>
                      {quality === opt.id && <Check className="h-3.5 w-3.5 text-[#FF0033]" />}
                    </button>
                  ))
                ) : (
                  <div className="px-3 py-2 text-[11px] text-white/75">
                    <div className="flex items-center justify-between font-medium text-white">
                      <span>{activeQualityLabel}</span>
                      <Check className="h-3.5 w-3.5 text-[#FF0033]" />
                    </div>
                    <p className="mt-1 text-[10px] text-white/55">
                      Playing native stream resolution directly from storage.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {settingsPanel === 'subtitles' && (
            <div className="py-1">
              <button
                type="button"
                onClick={() => setSettingsPanel('main')}
                className="flex w-full items-center gap-1.5 border-b border-white/10 px-3 py-2 text-left font-semibold text-white hover:bg-white/10"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>Subtitles / CC</span>
              </button>
              <div className="space-y-2 px-3 py-2.5">
                <button
                  type="button"
                  onClick={toggleCaptions}
                  className="flex w-full items-center justify-between rounded-lg bg-white/10 px-2.5 py-1.5 hover:bg-white/15"
                >
                  <span className="font-medium">Show Captions (CC)</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      captionsEnabled ? 'bg-[#FF0033] text-white' : 'bg-white/15 text-white/75'
                    }`}
                  >
                    {captionsEnabled ? 'On' : 'Off'}
                  </span>
                </button>

                <div>
                  <p className="mb-1 text-[10.5px] font-medium text-white/70">Subtitle size</p>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-white/10 p-0.5">
                    {SUBTITLE_SIZE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSizeSelect(opt.id)}
                        aria-pressed={subtitleSize === opt.id}
                        className={`rounded-md py-1 text-[11px] font-semibold transition ${
                          subtitleSize === opt.id
                            ? 'bg-white text-black'
                            : 'text-white/80 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/15"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Load .vtt / .srt file</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* YouTube Bottom Control Dock */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 bottom-0 z-20 flex flex-col gap-1.5 bg-gradient-to-t from-black/92 via-black/65 to-transparent px-3 pb-2 pt-8 transition-opacity duration-200 ${
          controlsVisible || !playing || settingsOpen || scrubbing
            ? 'opacity-100'
            : 'pointer-events-none opacity-0'
        }`}
      >
        {/* Red YouTube Progress / Seek Bar */}
        <div
          ref={progressRef}
          role="slider"
          aria-label="Video progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(effectiveDuration)}
          aria-valuenow={Math.round(currentTime)}
          onPointerDown={handleProgressPointerDown}
          onPointerMove={(e) => {
            const { pct, sec } = computeScrubInfo(e.clientX);
            setHoverXPercent(pct);
            setHoverTime(sec);
          }}
          onPointerLeave={() => {
            if (!scrubbing) setHoverTime(null);
          }}
          className="group/bar relative flex h-3.5 w-full cursor-pointer items-center"
        >
          {/* Hover Timestamp Bubble */}
          {hoverTime !== null && (
            <div
              className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded bg-black/90 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-white shadow"
              style={{ left: `${Math.min(95, Math.max(5, hoverXPercent))}%` }}
            >
              {formatDuration(hoverTime)}
            </div>
          )}

          {/* Track Background */}
          <div className="relative h-[3px] w-full overflow-hidden rounded-full bg-white/25 transition-all group-hover/bar:h-[5px]">
            {/* Buffered */}
            <div
              className="absolute inset-y-0 left-0 bg-white/40"
              style={{ width: `${bufferedPercent}%` }}
            />
            {/* Played (YouTube Red) */}
            <div
              className="absolute inset-y-0 left-0 bg-[#FF0033]"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          {/* Red Circular Thumb */}
          <div
            className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 scale-0 rounded-full bg-[#FF0033] shadow transition-transform group-hover/bar:scale-100"
            style={{
              left: `${progressPercent}%`,
              transform: scrubbing ? 'translateX(-50%) scale(1.15)' : undefined,
            }}
          />
        </div>

        {/* Control Buttons Row */}
        <div className="flex items-center justify-between gap-2">
          {/* Left Controls: Play, -10s/+10s Skips, Volume, Duration */}
          <div className="flex min-w-0 items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? 'Pause (k)' : 'Play (k)'}
              title={playing ? 'Pause (K)' : 'Play (K)'}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-white transition hover:bg-white/15"
            >
              {playing ? (
                <Pause className="h-4 w-4 fill-white" />
              ) : (
                <Play className="h-4 w-4 fill-white" />
              )}
            </button>

            <button
              type="button"
              onClick={() => skipBy(-10)}
              aria-label="Rewind 10 seconds"
              title="Replay 10s (J)"
              className="relative flex h-8 w-8 items-center justify-center rounded-lg text-white/90 transition hover:bg-white/15 hover:text-white"
            >
              <RotateCcw className="h-[19px] w-[19px]" />
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center pt-[2px] text-[7px] font-bold leading-none">
                10
              </span>
            </button>

            <button
              type="button"
              onClick={() => skipBy(10)}
              aria-label="Forward 10 seconds"
              title="Forward 10s (L)"
              className="relative flex h-8 w-8 items-center justify-center rounded-lg text-white/90 transition hover:bg-white/15 hover:text-white"
            >
              <RotateCw className="h-[19px] w-[19px]" />
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center pt-[2px] text-[7px] font-bold leading-none">
                10
              </span>
            </button>

            {/* Volume + Expandable Slider */}
            <div
              onMouseEnter={() => setVolumeExpanded(true)}
              onMouseLeave={() => setVolumeExpanded(false)}
              className="flex items-center"
            >
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute (m)' : 'Mute (m)'}
                title={muted ? 'Unmute (M)' : 'Mute (M)'}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-white transition hover:bg-white/15"
              >
                <VolumeIcon className="h-4 w-4" />
              </button>
              <div
                className={`overflow-hidden transition-all duration-150 ${
                  volumeExpanded ? 'w-16 pl-1 pr-1.5 sm:w-20' : 'w-0'
                }`}
              >
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  aria-label="Volume"
                  value={muted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(e.target.value)}
                  className="h-1 w-full cursor-pointer accent-white"
                />
              </div>
            </div>

            {/* Duration Display */}
            <div className="ml-1 truncate font-mono text-[11px] font-medium tabular-nums text-white/95 sm:text-xs">
              <span>{formatDuration(currentTime)}</span>
              <span className="mx-1 text-white/50">/</span>
              <span className="text-white/80">{formatDuration(effectiveDuration)}</span>
            </div>
          </div>

          {/* Right Controls: CC Toggle, Size Quick Pill (when CC on), Gear Settings, PiP, Theater, Fullscreen */}
          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              onClick={toggleCaptions}
              aria-label={captionsEnabled ? 'Turn off Subtitles (c)' : 'Turn on Subtitles (c)'}
              aria-pressed={captionsEnabled}
              title="Subtitles/CC (C)"
              className="relative flex h-8 w-8 items-center justify-center rounded-lg text-white transition hover:bg-white/15"
            >
              <Captions className="h-[18px] w-[18px]" />
              {captionsEnabled && (
                <span className="absolute bottom-1 left-1.5 right-1.5 h-[2px] rounded-full bg-[#FF0033]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setSettingsPanel('main');
                setSettingsOpen((o) => !o);
              }}
              aria-label="Player settings"
              aria-expanded={settingsOpen}
              title="Settings (Speed, Quality, Subtitles)"
              className="relative flex h-8 w-8 items-center justify-center rounded-lg text-white transition hover:bg-white/15"
            >
              <Settings
                className={`h-4 w-4 transition-transform duration-200 ${
                  settingsOpen ? 'rotate-45' : ''
                }`}
              />
              {quality !== 'auto' && (
                <span className="absolute right-0.5 top-0.5 rounded bg-[#FF0033] px-1 text-[7.5px] font-bold leading-tight text-white">
                  {quality === '1080' || quality === '720' ? 'HD' : quality}
                </span>
              )}
            </button>

            {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
              <button
                type="button"
                onClick={togglePip}
                aria-label="Miniplayer (Picture in Picture)"
                title="Miniplayer / Picture-in-Picture"
                className="hidden h-8 w-8 items-center justify-center rounded-lg text-white transition hover:bg-white/15 sm:flex"
              >
                <PictureInPicture2 className="h-4 w-4" />
              </button>
            )}

            {onToggleTheater && (
              <button
                type="button"
                onClick={onToggleTheater}
                aria-label={theaterMode ? 'Default view (t)' : 'Theater mode (t)'}
                aria-pressed={theaterMode}
                title={theaterMode ? 'Default view (T)' : 'Theater mode (T)'}
                className={`hidden h-8 w-8 items-center justify-center rounded-lg transition hover:bg-white/15 sm:flex ${
                  theaterMode ? 'text-[#FF0033]' : 'text-white'
                }`}
              >
                <RectangleHorizontal className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Exit full screen (f)' : 'Full screen (f)'}
              title={isFullscreen ? 'Exit full screen (F)' : 'Full screen (F)'}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-white transition hover:bg-white/15"
            >
              {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
