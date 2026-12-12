import { useEffect, useMemo, useRef, useState } from 'react';
import { normalizeUserPreferences } from '../utils/userPreferences';
import { createVideoProcessor, needsVideoPipeline } from '../utils/videoEffectsPipeline';

/**
 * Produces an effect-processed MediaStream (virtual background segmentation,
 * blur, avatars, filters, touch-up, low-light, and video effects) that can be
 * displayed locally and transmitted to WebRTC peers.
 */
export function useProcessedVideoStream({
  rawStream,
  cameraEnabled = true,
  preferences,
  enabled = true,
  mirror = false,
}) {
  const normalizedPrefs = useMemo(() => normalizeUserPreferences(preferences), [preferences]);
  const videoPrefs = normalizedPrefs.video;
  const generalPrefs = normalizedPrefs.general;

  const hasRawVideo = Boolean(rawStream && rawStream.getVideoTracks().some((t) => t.readyState === 'live'));
  const shouldProcess = Boolean(
    enabled &&
      rawStream &&
      (hasRawVideo || (cameraEnabled && videoPrefs.virtualAvatar !== 'none')) &&
      needsVideoPipeline(videoPrefs)
  );

  const [processedStream, setProcessedStream] = useState(null);
  const prefsRef = useRef({ videoPrefs, generalPrefs, mirror, cameraEnabled });
  prefsRef.current = { videoPrefs, generalPrefs, mirror, cameraEnabled };

  const processorRef = useRef(null);
  const processedVideoTrackRef = useRef(null);

  useEffect(() => {
    if (!shouldProcess || !rawStream) {
      setProcessedStream(null);
      processedVideoTrackRef.current = null;
      return undefined;
    }

    if (typeof document === 'undefined' || typeof HTMLCanvasElement === 'undefined') {
      setProcessedStream(null);
      return undefined;
    }

    const canvas = document.createElement('canvas');
    if (typeof canvas.captureStream !== 'function') {
      setProcessedStream(null);
      return undefined;
    }

    if (!processorRef.current) {
      processorRef.current = createVideoProcessor();
    }

    const videoEl = document.createElement('video');
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.autoplay = true;
    videoEl.srcObject = rawStream;
    videoEl.play?.().catch(() => {});

    const drawTick = () => {
      const { videoPrefs: vp, generalPrefs: gp, mirror: m, cameraEnabled: camOn } = prefsRef.current;
      const targetW = vp.hdVideo !== false ? 960 : 640;
      const targetH = vp.hdVideo !== false ? 540 : 360;
      const liveVid = Boolean(
        camOn && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && rawStream.getVideoTracks().some((t) => t.readyState === 'live')
      );
      processorRef.current.renderFrame({
        videoEl,
        outCanvas: canvas,
        width: targetW,
        height: targetH,
        videoPrefs: vp,
        generalPrefs: gp,
        mirror: m,
        hasLiveVideo: liveVid,
      });
    };

    // Draw initial frame before calling captureStream so the track starts with valid dimensions.
    drawTick();
    const captured = canvas.captureStream(24);
    const outVideoTrack = captured.getVideoTracks()[0];
    if (!outVideoTrack) {
      setProcessedStream(null);
      return undefined;
    }
    outVideoTrack.enabled = Boolean(cameraEnabled);
    processedVideoTrackRef.current = outVideoTrack;

    const combined = new MediaStream([outVideoTrack, ...rawStream.getAudioTracks()]);
    setProcessedStream(combined);

    const intervalId = setInterval(drawTick, 40);

    return () => {
      clearInterval(intervalId);
      processedVideoTrackRef.current = null;
      try {
        outVideoTrack.stop();
      } catch {
        // Ignore track stop errors.
      }
      try {
        videoEl.srcObject = null;
      } catch {
        // Ignore cleanup errors.
      }
      setProcessedStream(null);
    };
  }, [shouldProcess, rawStream]);

  useEffect(() => {
    if (processedVideoTrackRef.current) {
      processedVideoTrackRef.current.enabled = Boolean(cameraEnabled);
    }
  }, [cameraEnabled]);

  return {
    effectiveStream: shouldProcess && processedStream ? processedStream : rawStream,
    isProcessed: Boolean(shouldProcess && processedStream),
  };
}
