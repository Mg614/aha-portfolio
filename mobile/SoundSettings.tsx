import { Image } from 'expo-image';
import Slider from '@react-native-community/slider';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { headerControl, LanguageSelector } from './HomeControls';
import { useLanguage } from './LanguagePreference';

import type { SoundChannelPreference } from './soundPreferences';

export type SoundSettingsProps = {
  music: SoundChannelPreference;
  ready: boolean;
  changeMusic: (update: Partial<SoundChannelPreference>, persist?: boolean) => void;
};

export function SoundSettings({ music, ready, changeMusic }: SoundSettingsProps) {
  const { t } = useLanguage();
  const copy = t.sound;
  const [visible, setVisible] = useState(false);
  const close = () => setVisible(false);

  return (
    <>
      <View style={styles.headerControls}>
        <Pressable accessibilityRole="button"
          accessibilityLabel={music.enabled ? copy.musicOn : copy.musicOff}
          disabled={!ready} onPress={() => setVisible(true)} style={styles.target}>
          <View style={styles.iconBackground}>
            <Image accessible={false} style={styles.icon}
              source={music.enabled ? require('./assets/home/music-note.svg') : require('./assets/home/music-note-off.svg')} />
          </View>
        </Pressable>
        <View style={styles.language}><LanguageSelector /></View>
      </View>
      <Modal animationType="fade" transparent visible={visible} onRequestClose={close}>
        <View style={styles.overlay}>
          <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
          <View accessibilityViewIsModal style={styles.panel}>
            <Text accessibilityRole="header" style={styles.title}>{copy.title}</Text>
            <View style={styles.row}>
              <Text style={styles.label}>{copy.music}</Text>
              <Switch accessibilityLabel={copy.music} value={music.enabled}
                onValueChange={enabled => changeMusic({ enabled })}
                trackColor={{ false: '#485654', true: '#6e9389' }} />
            </View>
            <View style={styles.row}>
              <Text style={styles.label}>{copy.volume}</Text>
              <Text style={styles.label}>{copy.percent(music.volume)}</Text>
            </View>
            <Slider accessibilityLabel={copy.volume} accessibilityValue={{ min: 0, max: 100, now: music.volume }}
              value={music.volume} minimumValue={0} maximumValue={100} step={1}
              onValueChange={volume => changeMusic({ volume })}
              minimumTrackTintColor="#a5bdb2" maximumTrackTintColor="#526361" thumbTintColor="#e4e7d8"
              style={styles.slider} />
            <Pressable accessibilityRole="button" onPress={close} style={styles.done}>
              <Text style={styles.label}>{copy.done}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  headerControls: { flexDirection: 'row', alignItems: 'flex-start' },
  language: { paddingTop: 8 },
  target: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  iconBackground: {
    width: headerControl.height, height: headerControl.height, borderRadius: headerControl.height / 2,
    backgroundColor: headerControl.backgroundColor, alignItems: 'center', justifyContent: 'center',
  },
  icon: { width: headerControl.iconSize, height: headerControl.iconSize },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: '#101b1abd' },
  panel: { alignSelf: 'stretch', maxWidth: 380, width: '100%', backgroundColor: '#233634',
    borderColor: '#687e76', borderWidth: 1, borderRadius: 22, padding: 22, gap: 14 },
  title: { color: '#f1ede0', fontSize: 22, fontWeight: '600' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  label: { color: '#e4e7d8', fontSize: 15 },
  slider: { height: 36 },
  done: { alignSelf: 'flex-end', paddingHorizontal: 14, paddingVertical: 10 },
});
