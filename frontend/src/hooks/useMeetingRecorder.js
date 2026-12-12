import { useCallback, useRef, useState } from 'react';

/**
 * Captures local meeting media using browser MediaRecorder when server-side Egress/ffmpeg is not active,
 * returning a playable/uploadable WebM Blob upon stop.
 * Synthesizes a minimal Sabha canvas fallback stream if camera/mic are off so recording never fails silently.
 */
export function useMeetingRecorder() {
  const [capturing, setCapturing] = useState(false);
  const [paused, setPaused] = useState(false);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const cleanupHelperRef = useRef(null);
  const pausedRef = useRef(false);

  const cleanupFallbackResources = useCallback(() => {
    if (typeof cleanupHelperRef.current === 'function') {
      try {
        cleanupHelperRef.current();
      } catch {
        // Ignore cleanup errors.
      }
      cleanupHelperRef.current = null;
    }
  }, []);

  const createFallbackVideoStream = useCallback((audioTracks = []) => {
    if (typeof document === 'undefined') {
      return null;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof canvas.captureStream !== 'function') {
      return null;
    }

    let frameTick = 0;
    const drawFrame = () => {
      if (!pausedRef.current) {
        frameTick += 1;
      }
      ctx.fillStyle = '#111317';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Subtle animated pulse indicator (steady amber when paused)
      ctx.fillStyle = pausedRef.current
        ? '#F59E0B'
        : frameTick % 2 === 0
          ? '#EB3941'
          : '#991B1B';
      ctx.beginPath();
      ctx.arc(canvas.width / 2 - 96, canvas.height / 2 - 6, 7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 20px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Sabha Meeting Recording', canvas.width / 2 + 12, canvas.height / 2);

      ctx.fillStyle = pausedRef.current ? '#FBBF24' : '#9CA3AF';
      ctx.font = '400 13px Inter, system-ui, sans-serif';
      ctx.fillText(
        pausedRef.current
          ? 'Recording Paused'
          : audioTracks.length > 0
            ? 'Audio Recording Active (Camera Off)'
            : 'Meeting Recording Active',
        canvas.width / 2,
        canvas.height / 2 + 28
      );
    };

    drawFrame();
    const timer = window.setInterval(drawFrame, 1000);
    const canvasStream = canvas.captureStream(5);
    const tracks = [...canvasStream.getVideoTracks(), ...audioTracks];
    const combined = new MediaStream(tracks);

    cleanupHelperRef.current = () => {
      window.clearInterval(timer);
      canvasStream.getTracks().forEach((t) => t.stop());
    };

    return combined;
  }, []);

  const beginCapture = useCallback(
    (stream) => {
      cleanupFallbackResources();
      chunksRef.current = [];
      pausedRef.current = false;
      setPaused(false);
      if (typeof MediaRecorder === 'undefined') {
        setCapturing(true);
        return;
      }

      const rawTracks = stream ? stream.getTracks().filter((t) => t.readyState === 'live') : [];
      const hasLiveVideo = rawTracks.some((t) => t.kind === 'video');
      const liveAudioTracks = rawTracks.filter((t) => t.kind === 'audio');

      let recordStream = hasLiveVideo ? new MediaStream(rawTracks) : null;
      if (!recordStream) {
        recordStream = createFallbackVideoStream(liveAudioTracks);
      }
      if (!recordStream || recordStream.getTracks().length === 0) {
        setCapturing(true);
        return;
      }

      try {
        const candidates = [
          'video/webm;codecs=vp8,opus',
          'video/webm;codecs=vp9,opus',
          'video/webm;codecs=vp8',
          'video/webm',
          'video/mp4',
        ];
        const mimeType = candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
        const recorder = mimeType
          ? new MediaRecorder(recordStream, { mimeType })
          : new MediaRecorder(recordStream);

        recorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) {
            chunksRef.current.push(event.data);
          }
        };
        recorder.start(1000);
        recorderRef.current = recorder;
        setCapturing(true);
      } catch (err) {
        console.warn('MediaRecorder failed to start capture:', err);
        cleanupFallbackResources();
        setCapturing(false);
      }
    },
    [cleanupFallbackResources, createFallbackVideoStream]
  );

  const pauseCapture = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state === 'recording' && typeof recorder.pause === 'function') {
      try {
        recorder.pause();
      } catch {
        // Ignore pause unsupported errors.
      }
    }
    pausedRef.current = true;
    setPaused(true);
    return true;
  }, []);

  const resumeCapture = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state === 'paused' && typeof recorder.resume === 'function') {
      try {
        recorder.resume();
      } catch {
        // Ignore resume unsupported errors.
      }
    }
    pausedRef.current = false;
    setPaused(false);
    return true;
  }, []);

  const finishCapture = useCallback(() => {
    return new Promise((resolve) => {
      const recorder = recorderRef.current;
      recorderRef.current = null;
      pausedRef.current = false;
      setPaused(false);
      setCapturing(false);

      const finalize = (mime = 'video/webm') => {
        const blob =
          chunksRef.current.length > 0
            ? new Blob(chunksRef.current, { type: mime })
            : null;
        chunksRef.current = [];
        cleanupFallbackResources();
        resolve(blob);
      };

      if (!recorder || recorder.state === 'inactive') {
        finalize(recorder?.mimeType || 'video/webm');
        return;
      }

      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(safetyTimer);
        finalize(recorder.mimeType || 'video/webm');
      };

      const safetyTimer = window.setTimeout(done, 3500);
      recorder.onstop = done;
      recorder.onerror = done;

      try {
        if (recorder.state === 'recording' && typeof recorder.requestData === 'function') {
          try {
            recorder.requestData();
          } catch {
            // Ignore flush errors right before stop.
          }
        }
        recorder.stop();
      } catch {
        done();
      }
    });
  }, [cleanupFallbackResources]);

  return { capturing, paused, beginCapture, pauseCapture, resumeCapture, finishCapture };
}
