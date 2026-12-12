import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

function getSpeechRecognitionConstructor() {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

/**
 * Captures live spoken phrases using the browser SpeechRecognition API while captions
 * and microphone audio are enabled, emitting final phrases for broadcast or VTT capture.
 */
export function useLiveCaptions({
  enabled = false,
  micActive = false,
  lang,
  onFinalPhrase,
} = {}) {
  const RecognitionCtor = useMemo(() => getSpeechRecognitionConstructor(), []);
  const supported = Boolean(RecognitionCtor);

  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [lastFinalText, setLastFinalText] = useState('');
  const [errorReason, setErrorReason] = useState('');

  const onFinalPhraseRef = useRef(onFinalPhrase);
  onFinalPhraseRef.current = onFinalPhrase;

  const activeRef = useRef(false);
  const fatalStopRef = useRef(false);
  const restartTimerRef = useRef(null);
  const staleTimerRef = useRef(null);

  const clearStaleCaption = useCallback(() => {
    if (staleTimerRef.current) {
      window.clearTimeout(staleTimerRef.current);
      staleTimerRef.current = null;
    }
  }, []);

  const scheduleFade = useCallback(() => {
    clearStaleCaption();
    staleTimerRef.current = window.setTimeout(() => {
      setInterimText('');
      setLastFinalText('');
    }, 5200);
  }, [clearStaleCaption]);

  useEffect(() => {
    if (!enabled) {
      setInterimText('');
      setLastFinalText('');
      setErrorReason('');
    }
  }, [enabled]);

  useEffect(() => {
    const shouldListen = Boolean(enabled && micActive && RecognitionCtor);
    activeRef.current = shouldListen;
    fatalStopRef.current = false;

    if (!shouldListen) {
      setListening(false);
      setInterimText('');
      if (restartTimerRef.current) {
        window.clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
      return undefined;
    }

    let recognition = null;
    let disposed = false;

    const startRecognizer = () => {
      if (disposed || !activeRef.current || fatalStopRef.current) {
        return;
      }
      try {
        recognition = new RecognitionCtor();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;
        recognition.lang = lang || (typeof navigator !== 'undefined' && navigator.language) || 'en-US';

        recognition.onstart = () => {
          if (!disposed) {
            setListening(true);
            setErrorReason('');
          }
        };

        recognition.onresult = (event) => {
          if (disposed) {
            return;
          }
          let interim = '';
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const res = event.results[i];
            const transcript = String(res?.[0]?.transcript || '').trim();
            if (!transcript) {
              continue;
            }
            if (res.isFinal) {
              setLastFinalText(transcript);
              setInterimText('');
              scheduleFade();
              onFinalPhraseRef.current?.(transcript);
            } else {
              interim = interim ? `${interim} ${transcript}` : transcript;
            }
          }
          if (interim) {
            setInterimText(interim);
            scheduleFade();
          }
        };

        recognition.onerror = (event) => {
          if (disposed) {
            return;
          }
          const code = String(event?.error || '');
          if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
            fatalStopRef.current = true;
            setErrorReason(code);
            setListening(false);
          }
        };

        recognition.onend = () => {
          if (disposed) {
            return;
          }
          setListening(false);
          if (activeRef.current && !fatalStopRef.current) {
            if (restartTimerRef.current) {
              window.clearTimeout(restartTimerRef.current);
            }
            restartTimerRef.current = window.setTimeout(startRecognizer, 450);
          }
        };

        recognition.start();
      } catch {
        setListening(false);
      }
    };

    startRecognizer();

    return () => {
      disposed = true;
      activeRef.current = false;
      setListening(false);
      if (restartTimerRef.current) {
        window.clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
      if (recognition) {
        try {
          recognition.onresult = null;
          recognition.onend = null;
          recognition.onerror = null;
          recognition.stop();
        } catch {
          // Ignore stop errors during cleanup.
        }
      }
    };
  }, [enabled, micActive, RecognitionCtor, lang, scheduleFade]);

  useEffect(() => () => clearStaleCaption(), [clearStaleCaption]);

  return {
    supported,
    listening,
    interimText,
    lastFinalText,
    activeCaption: interimText || lastFinalText,
    isFinal: Boolean(!interimText && lastFinalText),
    errorReason,
  };
}
