import { useCallback, useEffect, useRef, useState } from 'react';

const CAMERA_STORAGE_KEY = 'zoom_pref_camera_id';
const MIC_STORAGE_KEY = 'zoom_pref_mic_id';
const SPEAKER_STORAGE_KEY = 'zoom_pref_speaker_id';

/**
 * Manages camera, microphone, and speaker enumeration, localStorage preferences,
 * local getUserMedia stream acquisition, and track mute/camera toggles.
 */
export function useMediaDevices() {
  const [devices, setDevices] = useState({ cameras: [], mics: [], speakers: [] });
  const [selectedCameraId, setSelectedCameraId] = useState(
    () => localStorage.getItem(CAMERA_STORAGE_KEY) || ''
  );
  const [selectedMicId, setSelectedMicId] = useState(
    () => localStorage.getItem(MIC_STORAGE_KEY) || ''
  );
  const [selectedSpeakerId, setSelectedSpeakerId] = useState(
    () => localStorage.getItem(SPEAKER_STORAGE_KEY) || ''
  );

  const [localStream, setLocalStream] = useState(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [mediaError, setMediaError] = useState('');
  const [mediaLoading, setMediaLoading] = useState(false);

  const streamRef = useRef(null);
  const micEnabledRef = useRef(true);
  const cameraEnabledRef = useRef(true);

  const refreshDeviceList = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      return;
    }
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const cameras = all.filter((d) => d.kind === 'videoinput');
      const mics = all.filter((d) => d.kind === 'audioinput');
      const speakers = all.filter((d) => d.kind === 'audiooutput');
      setDevices({ cameras, mics, speakers });

      setSelectedCameraId((curr) => {
        if (curr && cameras.some((c) => c.deviceId === curr)) {
          return curr;
        }
        return cameras[0]?.deviceId || '';
      });
      setSelectedMicId((curr) => {
        if (curr && mics.some((m) => m.deviceId === curr)) {
          return curr;
        }
        return mics[0]?.deviceId || '';
      });
      setSelectedSpeakerId((curr) => {
        if (curr && speakers.some((s) => s.deviceId === curr)) {
          return curr;
        }
        return speakers[0]?.deviceId || '';
      });
    } catch {
      // Ignore enumerate failure on restricted contexts.
    }
  }, []);

  const stopStream = useCallback((stream) => {
    if (!stream) {
      return;
    }
    stream.getTracks().forEach((track) => track.stop());
  }, []);

  const acquireMedia = useCallback(
    async (camId = selectedCameraId, micId = selectedMicId, options = {}) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaError('Camera and microphone access requires HTTPS or localhost.');
        return null;
      }

      setMediaLoading(true);
      setMediaError('');
      stopStream(streamRef.current);

      const hd = options.hdVideo !== false;
      const baseVideo = hd
        ? { width: { ideal: 1280 }, height: { ideal: 720 } }
        : { width: { ideal: 640 }, height: { ideal: 360 } };
      const videoConstraint = camId ? { deviceId: { exact: camId }, ...baseVideo } : baseVideo;
      const audioConstraint = micId ? { deviceId: { exact: micId } } : true;

      let acquired = null;
      try {
        acquired = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: audioConstraint,
        });
      } catch (bothErr) {
        // Fall back gracefully if camera or mic is absent/blocked so the user can still join.
        try {
          acquired = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
          setCameraEnabled(false);
          cameraEnabledRef.current = false;
          setMediaError('Camera unavailable; joined with audio only.');
        } catch {
          try {
            acquired = await navigator.mediaDevices.getUserMedia({ video: videoConstraint });
            setMicEnabled(false);
            micEnabledRef.current = false;
            setMediaError('Microphone unavailable; joined with video only.');
          } catch {
            setCameraEnabled(false);
            setMicEnabled(false);
            cameraEnabledRef.current = false;
            micEnabledRef.current = false;
            setMediaError(
              bothErr?.name === 'NotAllowedError'
                ? 'Camera/mic permissions were denied. You can still join in receive-only mode.'
                : 'No camera or microphone detected. Joined in receive-only mode.'
            );
            acquired = new MediaStream();
          }
        }
      } finally {
        setMediaLoading(false);
      }

      acquired.getAudioTracks().forEach((t) => {
        t.enabled = micEnabledRef.current;
      });
      acquired.getVideoTracks().forEach((t) => {
        t.enabled = cameraEnabledRef.current;
      });

      streamRef.current = acquired;
      setLocalStream(acquired);
      await refreshDeviceList();
      return acquired;
    },
    [selectedCameraId, selectedMicId, stopStream, refreshDeviceList]
  );

  const selectCamera = useCallback(
    async (deviceId) => {
      setSelectedCameraId(deviceId);
      if (deviceId) {
        localStorage.setItem(CAMERA_STORAGE_KEY, deviceId);
      } else {
        localStorage.removeItem(CAMERA_STORAGE_KEY);
      }
      if (streamRef.current) {
        await acquireMedia(deviceId, selectedMicId);
      }
    },
    [acquireMedia, selectedMicId]
  );

  const selectMic = useCallback(
    async (deviceId) => {
      setSelectedMicId(deviceId);
      if (deviceId) {
        localStorage.setItem(MIC_STORAGE_KEY, deviceId);
      } else {
        localStorage.removeItem(MIC_STORAGE_KEY);
      }
      if (streamRef.current) {
        await acquireMedia(selectedCameraId, deviceId);
      }
    },
    [acquireMedia, selectedCameraId]
  );

  const selectSpeaker = useCallback((deviceId) => {
    setSelectedSpeakerId(deviceId);
    if (deviceId) {
      localStorage.setItem(SPEAKER_STORAGE_KEY, deviceId);
    } else {
      localStorage.removeItem(SPEAKER_STORAGE_KEY);
    }
  }, []);

  const setMicState = useCallback((enabled) => {
    micEnabledRef.current = enabled;
    setMicEnabled(enabled);
    if (streamRef.current) {
      streamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = enabled;
      });
    }
  }, []);

  const setCameraState = useCallback((enabled) => {
    cameraEnabledRef.current = enabled;
    setCameraEnabled(enabled);
    if (streamRef.current) {
      streamRef.current.getVideoTracks().forEach((track) => {
        track.enabled = enabled;
      });
    }
  }, []);

  const toggleMic = useCallback(() => {
    const next = !micEnabledRef.current;
    setMicState(next);
    return next;
  }, [setMicState]);

  const toggleCamera = useCallback(() => {
    const next = !cameraEnabledRef.current;
    setCameraState(next);
    return next;
  }, [setCameraState]);

  const stopAllMedia = useCallback(() => {
    stopStream(streamRef.current);
    streamRef.current = null;
    setLocalStream(null);
  }, [stopStream]);

  useEffect(() => {
    refreshDeviceList();
    const handler = () => {
      refreshDeviceList();
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', handler);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', handler);
      stopStream(streamRef.current);
      streamRef.current = null;
    };
  }, [refreshDeviceList, stopStream]);

  const applyCameraResolution = useCallback((hdVideo = true) => {
    const stream = streamRef.current;
    if (!stream) {
      return;
    }
    const target = hdVideo
      ? { width: { ideal: 1280 }, height: { ideal: 720 } }
      : { width: { ideal: 640 }, height: { ideal: 360 } };
    stream.getVideoTracks().forEach((track) => {
      track.applyConstraints?.(target).catch(() => {});
    });
  }, []);

  return {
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
    applyCameraResolution,
    stopAllMedia,
    mediaError,
    mediaLoading,
  };
}
