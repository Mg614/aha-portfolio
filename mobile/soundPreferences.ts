import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';

// Future sound channels can reuse this shape without coupling their controls.
export type SoundChannelPreference = { enabled: boolean; volume: number };
export type SoundPreferences = { music: SoundChannelPreference };

const storageKey = 'aha.sound-preferences.v1';
const defaults: SoundPreferences = { music: { enabled: true, volume: 100 } };

export function useSoundPreferences() {
  const [preferences, setPreferences] = useState(defaults);
  const [ready, setReady] = useState(false);
  const current = useRef(defaults);

  useEffect(() => {
    let mounted = true;

    void AsyncStorage.getItem(storageKey).then(raw => {
      if (!mounted || !raw) return;
      const music = JSON.parse(raw)?.music;
      if (typeof music?.enabled === 'boolean' && Number.isFinite(music.volume)) {
        current.current = {
          music: { enabled: music.enabled, volume: Math.max(0, Math.min(100, Math.round(music.volume))) },
        };
        setPreferences(current.current);
      }
    }).catch((error: unknown) => {
      console.warn('Aha sound preferences could not be read', error);
    }).finally(() => {
      if (mounted) setReady(true);
    });

    return () => { mounted = false; };
  }, []);

  function changeMusic(update: Partial<SoundChannelPreference>, persist = true) {
    current.current = { music: { ...current.current.music, ...update } };
    setPreferences(current.current);
    if (persist) {
      void AsyncStorage.setItem(storageKey, JSON.stringify(current.current)).catch((error: unknown) => {
        console.warn('Aha sound preferences could not be saved', error);
      });
    }
  }

  return { music: preferences.music, ready, changeMusic };
}
