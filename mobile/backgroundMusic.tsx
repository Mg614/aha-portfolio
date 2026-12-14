import { Asset } from 'expo-asset';
import { setAudioModeAsync, useAudioPlaylist, useAudioPlaylistStatus } from 'expo-audio';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { useAppActive } from './livingMotion';
import { motion } from './motion';
import { MUSIC_FADE_MS } from './useVoiceInput';

const music = {
  volume: 1,
  pianoIndex: 1,
  sources: [
    require('./assets/aha/audio/BGM-Aha-v1.mp3'),
    // Piano source 1.580–211.850 seconds. See BGM/素材登记.md.
    require('./assets/aha/audio/BGM-Aha-v1-piano-loop.wav'),
  ],
};

type BackgroundMusicProps = {
  enabled?: boolean;
  volume?: number;
  suspended?: boolean;
};

export function BackgroundMusic({
  enabled = true,
  volume = music.volume,
  suspended = false,
}: BackgroundMusicProps) {
  const playlist = useAudioPlaylist();
  const { isLoaded, playing } = useAudioPlaylistStatus(playlist);
  const appActive = useAppActive();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'web' || !enabled || suspended || !appActive || playing) return;
    // Playback must start inside a browser gesture, especially on iPhone Safari.
    const start = () => playlist.play();
    document.addEventListener('click', start);
    document.addEventListener('keydown', start);
    return () => {
      document.removeEventListener('click', start);
      document.removeEventListener('keydown', start);
    };
  }, [appActive, enabled, playing, playlist, suspended]);
  const shouldPlay = enabled && !suspended;

  useEffect(() => {
    const loopPiano = ({ currentIndex }: { currentIndex: number }) => {
      playlist.loop = currentIndex === music.pianoIndex ? 'single' : 'none';
    };
    const subscription = playlist.addListener('trackChanged', loopPiano);
    loopPiano({ currentIndex: playlist.currentIndex });
    return () => subscription.remove();
  }, [playlist]);

  useEffect(() => {
    let mounted = true;

    async function loadTracks() {
      for (const source of music.sources) {
        const asset = await Asset.fromModule(source).downloadAsync();
        if (!mounted) return;
        if (!asset.localUri) throw new Error('BGM file is unavailable locally');
        playlist.add({ uri: asset.localUri });
      }
    }

    void loadTracks().catch((error: unknown) => {
      if (mounted) console.warn('Aha background music asset failed to load', error);
    });
    return () => { mounted = false; };
  }, [playlist]);

  useEffect(() => {
    let mounted = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const titleStartsAt = Date.now() + motion.title.delay;

    void setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: false,
      interruptionMode: 'doNotMix',
    }).then(() => {
      if (mounted) {
        timer = setTimeout(() => setReady(true), Math.max(0, titleStartsAt - Date.now()));
      }
    }).catch((error: unknown) => {
      if (mounted) console.warn('Aha background music setup failed', error);
    });

    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (suspended && enabled && playing && appActive) {
      const started = Date.now();
      const initialVolume = playlist.volume;
      const timer = setInterval(() => {
        const remaining = Math.max(0, 1 - (Date.now() - started) / MUSIC_FADE_MS);
        playlist.volume = initialVolume * remaining;
        if (!remaining) {
          clearInterval(timer);
          playlist.pause();
        }
      }, 20);
      return () => clearInterval(timer);
    }

    playlist.muted = !shouldPlay;
    playlist.volume = Math.max(0, Math.min(1, volume));
    if (!shouldPlay) {
      if (playing) playlist.pause();
      return;
    }
  }, [appActive, enabled, playing, playlist, shouldPlay, suspended, volume]);

  useEffect(() => {
    if (!shouldPlay || !ready || !appActive || !isLoaded || playing) return;
    // iOS may report the playback mode restored before the player can resume.
    // Keep the existing queue and confirm native playback before stopping retries.
    playlist.play();
    const delays = [180, 450, 900].map(delay => setTimeout(() => {
      if (!playlist.currentStatus.playing) playlist.play();
    }, delay));
    return () => delays.forEach(timer => clearTimeout(timer));
  }, [appActive, isLoaded, playing, playlist, ready, shouldPlay]);

  return null;
}
