import { cloudBase, cloudNative, experienceFetch } from './cloudExperience';
import {
  RecordingPresets, getRecordingPermissionsAsync, requestRecordingPermissionsAsync,
  setAudioModeAsync, useAudioRecorder, useAudioRecorderState,
} from 'expo-audio';
import { File } from 'expo-file-system';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Keyboard, Platform } from 'react-native';

export const VOICE_LIMIT_SECONDS = 60;
export const MUSIC_FADE_MS = 180;
const web = Platform.OS === 'web';
const maxBytes = 1_500_000;
const recordingOptions = { ...RecordingPresets.HIGH_QUALITY, bitRate: 128_000 };
export const playbackMode = {
  allowsRecording: false, allowsBackgroundRecording: false, playsInSilentMode: true,
  shouldPlayInBackground: false, interruptionMode: 'doNotMix',
} as const;

export type VoicePhase = 'idle' | 'starting' | 'recording' | 'stopping' | 'transcribing' | 'review';
export type VoiceNotice = 'permission' | 'unavailable' | 'limit' | 'empty' | 'format' | 'network' | 'timeout' |
  'failed' | 'cancelled' | 'interrupted' | 'busy' | 'budget' | 'balance';

type Capture = {
  controller: AbortController;
  phase: VoicePhase;
  ownsAudio: boolean;
  prepared: boolean;
  uri: string | null;
  startedAt?: number;
  wasRecording: boolean;
};

function cleanFile(uri: string | null) {
  if (!uri) return;
  if (web) { URL.revokeObjectURL(uri); return; }
  const file = new File(uri);
  if (file.exists) file.delete();
}

function serverNotice(error: unknown): VoiceNotice {
  switch (error) {
    case 'voice_empty': return 'empty';
    case 'voice_format': return 'format';
    case 'voice_unavailable': return 'unavailable';
    case 'voice_busy': return 'busy';
    case 'voice_budget': return 'budget';
    case 'voice_balance': return 'balance';
    case 'voice_timeout': return 'timeout';
    case 'voice_size':
    case 'body_too_large': return 'limit';
    default: return 'failed';
  }
}

export function useVoiceInput({ enabled, blocked, onMusicSuspended, onTranscript }: {
  enabled: boolean;
  blocked: boolean;
  onMusicSuspended: (value: boolean) => void;
  onTranscript: (text: string) => void;
}) {
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [notice, setNotice] = useState<VoiceNotice>();
  const operation = useRef<Capture | null>(null);
  const nativeFinished = useRef<() => void>(() => {});
  const recorder = useAudioRecorder(recordingOptions, status => {
    if (status.isFinished || status.hasError || status.mediaServicesDidReset) nativeFinished.current();
  });
  const state = useAudioRecorderState(recorder, 200);
  const demo = web && (process.env.EXPO_PUBLIC_AHA_PORTFOLIO === '1' || process.env.EXPO_PUBLIC_AHA_UNIFIED_WEB === '1');
  const base = cloudNative ? cloudBase : demo ? '' : process.env.EXPO_PUBLIC_AHA_BACKEND_URL;
  const available = cloudNative || (web ? (demo || (!!base && process.env.EXPO_PUBLIC_AHA_VOICE_INPUT === '1')) && typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
    : __DEV__ && !!base && process.env.EXPO_PUBLIC_AHA_VOICE_INPUT === '1'
      && (Platform.OS === 'ios' || Platform.OS === 'android'));

  const updatePhase = useCallback((capture: Capture, next: VoicePhase) => {
    capture.phase = next;
    setPhase(next);
  }, []);

  const restorePlayback = useCallback(async (capture: Capture) => {
    if (!capture.ownsAudio) return;
    capture.ownsAudio = false;
    try {
      if (capture.prepared) {
        await recorder.stop();
        if (web) capture.uri = recorder.uri;
      }
    } finally {
      try {
        await setAudioModeAsync(playbackMode);
      } finally {
        onMusicSuspended(false);
      }
    }
  }, [onMusicSuspended, recorder]);

  const complete = useCallback((capture: Capture, next: VoicePhase) => {
    try {
      cleanFile(capture.uri);
    } catch {
      // Do not expose local recording paths in development logs.
      console.warn('Aha voice recording cache cleanup failed');
    } finally {
      if (operation.current === capture) {
        operation.current = null;
        setPhase(next);
      }
    }
  }, []);

  const discard = useCallback((reason?: VoiceNotice) => {
    const capture = operation.current;
    if (!capture) return;
    capture.controller.abort();
    if (reason) setNotice(reason);
    if (capture.phase !== 'recording') return;
    updatePhase(capture, 'stopping');
    void restorePlayback(capture).catch(() => {
      setNotice('failed');
    }).finally(() => complete(capture, 'idle'));
  }, [complete, restorePlayback, updatePhase]);

  async function start() {
    if (operation.current || blocked || !enabled) return;
    if (!available) {
      setNotice('unavailable');
      return;
    }
    const capture: Capture = {
      controller: new AbortController(), phase: 'starting', ownsAudio: false,
      prepared: false, uri: null, wasRecording: false,
    };
    operation.current = capture;
    const { signal } = capture.controller;
    setNotice(undefined);
    updatePhase(capture, 'starting');
    try {
      const existing = await getRecordingPermissionsAsync();
      const permission = existing.granted ? existing : await requestRecordingPermissionsAsync();
      if (signal.aborted) return;
      if (!permission.granted) {
        setNotice('permission');
        return;
      }
      capture.ownsAudio = true;
      onMusicSuspended(true);
      Keyboard.dismiss();
      await new Promise<void>(resolve => setTimeout(resolve, MUSIC_FADE_MS + 30));
      if (signal.aborted || AppState.currentState === 'background') return;
      await setAudioModeAsync({ ...playbackMode, allowsRecording: true });
      if (signal.aborted) return;
      await recorder.prepareToRecordAsync();
      capture.prepared = true;
      capture.uri = recorder.uri;
      if (signal.aborted && !web) return;
      // Extra second is a native safety cap in case the JS timer is delayed.
      recorder.record(web ? undefined : { forDuration: VOICE_LIMIT_SECONDS + 1 });
      if (signal.aborted) return;
      capture.startedAt = Date.now();
      updatePhase(capture, 'recording');
    } catch {
      if (!signal.aborted) setNotice('failed');
    } finally {
      if (capture.phase === 'starting') {
        try {
          await restorePlayback(capture);
        } catch {
          setNotice('failed');
        } finally {
          complete(capture, 'idle');
        }
      }
    }
  }

  const finish = useCallback(async () => {
    const capture = operation.current;
    if (!capture || capture.phase !== 'recording') return;
    const { signal } = capture.controller;
    updatePhase(capture, 'stopping');
    let timer: ReturnType<typeof setTimeout> | undefined;
    let next: VoicePhase = 'idle';
    let timedOut = false;
    try {
      await restorePlayback(capture);
      if (signal.aborted) return;
      if (!capture.uri || !capture.startedAt || Date.now() - capture.startedAt < 500) {
        setNotice('empty');
        return;
      }
      const file = web ? await (await fetch(capture.uri, { signal })).blob() : new File(capture.uri);
      if (!file.size) {
        setNotice('empty');
        return;
      }
      if (file.size > maxBytes) {
        setNotice('limit');
        return;
      }
      const encoded = file instanceof File ? await file.base64()
        : await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
      if (signal.aborted) return;
      updatePhase(capture, 'transcribing');
      timer = setTimeout(() => {
        timedOut = true;
        capture.controller.abort();
      }, 35_000);
      const response = await experienceFetch(base + '/api/voice/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file: encoded }),
        signal,
      });
      const result = await response.json();
      if (signal.aborted) return;
      if (!response.ok) {
        setNotice(serverNotice(result?.error));
        return;
      }
      if (typeof result?.text !== 'string') {
        setNotice('failed');
        return;
      }
      if (!result.text.trim()) {
        setNotice('empty');
        return;
      }
      onTranscript(result.text);
      next = 'review';
    } catch (error) {
      if (timedOut) setNotice('timeout');
      else if (!signal.aborted) setNotice(error instanceof TypeError ? 'network' : 'failed');
    } finally {
      clearTimeout(timer);
      complete(capture, next);
    }
  }, [base, complete, onTranscript, restorePlayback, updatePhase]);

  useEffect(() => {
    nativeFinished.current = () => {
      if (operation.current?.phase === 'recording') discard('interrupted');
    };
  }, [discard]);

  useEffect(() => {
    const capture = operation.current;
    if (capture?.phase !== 'recording') return;
    if (state.isRecording) capture.wasRecording = true;
    else if (capture.wasRecording || state.mediaServicesDidReset) discard('interrupted');
  }, [discard, state.isRecording, state.mediaServicesDidReset]);

  useEffect(() => {
    if (phase !== 'recording') return;
    const timer = setTimeout(() => { void finish(); }, VOICE_LIMIT_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [finish, phase]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      if (next === 'background' || (next === 'inactive' && operation.current?.phase === 'recording')) {
        discard('interrupted');
      }
    });
    return () => sub.remove();
  }, [discard]);

  useEffect(() => {
    if (!enabled) discard();
  }, [discard, enabled]);

  // Keep resource cleanup tied to unmount, independent of render and listeners.
  const discardOnUnmount = useRef(discard);
  useEffect(() => { discardOnUnmount.current = discard; }, [discard]);
  useEffect(() => () => discardOnUnmount.current(), []);

  return {
    phase, notice, durationMs: state.durationMillis, available,
    busy: phase !== 'idle' && phase !== 'review',
    press: () => {
      if (operation.current?.phase === 'recording') void finish();
      else if (!operation.current) void start();
    },
    cancel: () => discard(),
    cancelRecording: () => discard('cancelled'),
    clearNotice: () => setNotice(undefined),
    resetReview: () => {
      setNotice(undefined);
      if (!operation.current) setPhase('idle');
    },
    isBusy: () => !!operation.current,
  };
}
