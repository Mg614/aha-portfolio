import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { TypewriterText, type TypewriterPlayback } from './TypewriterText';
import { useLanguage } from './LanguagePreference';
import { languageNames, type Locale } from './locale';
import type { Speaker } from './conversation';
import type { useVoiceInput } from './useVoiceInput';
import { useMotionAllowed } from './motion';

export function useKeyboardVisible() {
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setKeyboardVisible(true),
    );
    const hide = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboardVisible(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return keyboardVisible;
}

const ink = '#173442';
export const headerControl = { height: 28, backgroundColor: '#b5c8c8', iconSize: 12.6875 };

export function LanguageSelector() {
  const { locale, selectLocale, t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.languageAnchor}>
      <Pressable style={styles.language} accessibilityLabel={`${t.language} · ${languageNames[locale]}`}
        accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}>
        <Image source={require('./assets/home/globe.svg')} style={styles.globe} />
        <Text style={styles.languageText}>{t.languageBadge}</Text>
        <Image source={require('./assets/home/chevron.svg')} style={styles.chevron} />
      </Pressable>
      {open && <View style={styles.languageMenu}>
        {locales.map(option => (
          <Pressable key={option} style={[styles.languageOption, locale === option && styles.selectedLanguage]}
            accessibilityRole="radio" accessibilityState={{ checked: locale === option }}
            onPress={() => { selectLocale(option); setOpen(false); }}>
            <Text style={styles.languageText}>{languageNames[option]}</Text>
          </Pressable>
        ))}
      </View>}
    </View>
  );
}

const locales: Locale[] = ['en', 'zh-CN'];

type MessageBubbleProps = { children: string } & (
  { tailLeft: number; speaker?: never; playback?: TypewriterPlayback; appearance?: never }
  | { speaker: Speaker; tailLeft?: never; playback?: never; appearance?: { opacity: Animated.Value; translateY: Animated.AnimatedInterpolation<number> } }
);

export function MessageBubble({ children, tailLeft, speaker, playback, appearance }: MessageBubbleProps) {
  if (speaker) {
    const isUser = speaker === 'user';
    return (
      <Animated.View style={[
        styles.dialogue, isUser ? styles.userDialogue : styles.aluDialogue,
        appearance && { opacity: appearance.opacity, transform: [{ translateY: appearance.translateY }] },
      ]}>
        <Image
          source={isUser ? require('./assets/interaction/user-tail.svg') : require('./assets/interaction/alu-tail.svg')}
          style={[styles.dialogueTail, isUser ? styles.userTail : styles.aluTail]}
        />
        <Text style={styles.dialogueText}>{children}</Text>
      </Animated.View>
    );
  }

  return (
    <View>
      <Image source={require('./assets/home/bubble-tail.svg')}
        style={[styles.tail, { left: tailLeft }]} />
      <View style={styles.bubble}>
        {playback
          ? <TypewriterText text={children} style={styles.message} playback={playback} />
          : <Text style={styles.message}>{children}</Text>}
      </View>
    </View>
  );
}

export function ChatComposer({ placeholder, waiting, sendBlocked, draft, onDraftChange, onSend, onFocus, voice, voiceBlocked }: {
  placeholder: string;
  waiting: boolean;
  sendBlocked: boolean;
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: () => void;
  onFocus?: () => void;
  voice?: ReturnType<typeof useVoiceInput>;
  voiceBlocked?: boolean;
}) {
  const { t } = useLanguage();
  const disabled = waiting || sendBlocked || !draft.trim();

  const pulse = useRef(new Animated.Value(1)).current;
  const motionAllowed = useMotionAllowed();
  const recording = voice?.phase === 'recording';
  const reviewing = voice?.phase === 'review' && !!draft.trim();
  const loading = voice?.phase === 'transcribing' || voice?.phase === 'stopping';
  const micDisabled = !voice || (!recording && (voice.busy || waiting || voiceBlocked));
  useEffect(() => {
    if (!recording || motionAllowed !== true) return;
    const fade = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 0.52, duration: 750, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 750, useNativeDriver: true }),
    ]));
    fade.start();
    return () => { fade.stop(); pulse.setValue(1); };
  }, [motionAllowed, pulse, recording]);

  const seconds = Math.floor((voice?.durationMs ?? 0) / 1000);
  const clock = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  const hint = voice?.notice ? t.voice[voice.notice] : loading ? t.voice.transcribing :
    voice?.phase === 'starting' ? t.voice.starting : reviewing ? t.voice.review : undefined;

  return (
    <View>
      {(hint || recording) && <View style={styles.voiceStatus}>
        {loading && <ActivityIndicator size="small" color="#e5e2d6" />}
        {hint && <Text accessibilityLiveRegion="polite" style={styles.voiceStatusText}>{hint}</Text>}
        {recording && <>
          <Text style={styles.voiceStatusText}>{clock}</Text>
          <Pressable accessibilityRole="button" style={[styles.voiceAction, styles.voicePrimary]} onPress={voice?.press}>
            <Text style={[styles.voiceActionText, styles.voicePrimaryText]}>{t.voice.stop}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.voiceAction} onPress={voice?.cancelRecording}>
            <Text style={styles.voiceActionText}>{t.voice.cancel}</Text>
          </Pressable>
        </>}
        {reviewing && !micDisabled && (
          <Pressable accessibilityRole="button" style={[styles.voiceAction, styles.voicePrimary]} onPress={voice?.press}>
            <Text style={[styles.voiceActionText, styles.voicePrimaryText]}>{t.voice.continue}</Text>
          </Pressable>
        )}
      </View>}
      <View style={styles.composer}>
        <Pressable style={styles.microphoneSlot} accessibilityRole="button" disabled={micDisabled}
          accessibilityLabel={voice ? recording ? t.voice.stop : t.voice.start : t.microphone}
          accessibilityState={{ disabled: !!micDisabled, busy: loading }} onPress={voice?.press}>
          <Animated.View style={recording ? [styles.recordingMic, { opacity: pulse }] : undefined}>
            <Image source={require('./assets/home/microphone.svg')} style={styles.microphone} />
          </Animated.View>
        </Pressable>
        <View style={styles.divider} />
        <TextInput
          accessibilityLabel={placeholder}
          placeholder={placeholder}
          placeholderTextColor="#627274"
          style={styles.input}
          value={draft}
          onChangeText={onDraftChange}
          onFocus={onFocus}
          multiline
        />
        <View style={styles.attachmentSlot} accessible accessibilityRole="button"
          accessibilityLabel={t.attachment} accessibilityState={{ disabled: true }}>
          <Image source={require('./assets/home/attachment.svg')} style={styles.attachment} />
        </View>
        <Pressable style={styles.sendSurface} accessibilityRole="button"
          accessibilityLabel={waiting ? t.waiting : t.send}
          accessibilityState={{ disabled, busy: waiting }} disabled={disabled} onPress={onSend}>
          <Image source={require('./assets/home/send.svg')} style={styles.send} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  language: { minWidth: 71, minHeight: headerControl.height, paddingHorizontal: 9, gap: 5, borderRadius: headerControl.height / 2,
    backgroundColor: headerControl.backgroundColor, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  languageAnchor: { alignItems: 'flex-end' },
  languageMenu: { marginTop: 4, minWidth: 124,
    borderRadius: 14, backgroundColor: '#e5e2d6', padding: 4 },
  languageOption: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10 },
  selectedLanguage: { backgroundColor: '#b5c8c8' },
  languageText: { color: ink, fontSize: 13, fontWeight: '500' },
  globe: { width: headerControl.iconSize, height: headerControl.iconSize },
  chevron: { width: 7.875, height: 4.375, marginLeft: 2 },
  tail: { position: 'absolute', top: '100%', marginTop: -2, width: 40, height: 36 },
  bubble: { backgroundColor: '#cdd3c9', borderWidth: 1, borderColor: '#f2eee166',
    borderRadius: 41, paddingHorizontal: 27, paddingVertical: 16.5 },
  message: { color: ink, fontSize: 16, lineHeight: 19 },
  dialogue: { maxWidth: '88%', borderRadius: 23, paddingHorizontal: 18, paddingVertical: 10 },
  userDialogue: { alignSelf: 'flex-end', backgroundColor: '#b8cfcd' },
  aluDialogue: { alignSelf: 'flex-start', backgroundColor: '#e8e1d0' },
  dialogueTail: { position: 'absolute', bottom: 8, width: 16, height: 20 },
  userTail: { right: -9 },
  aluTail: { left: -11 },
  dialogueText: { color: ink, fontSize: 16, lineHeight: 20 },
  composer: { backgroundColor: '#e5e2d6', minHeight: 55, borderRadius: 27.5,
    flexDirection: 'row', alignItems: 'center', paddingRight: 11, paddingVertical: 6 },
  microphoneSlot: { width: 53, minHeight: 40, paddingLeft: 6, alignItems: 'center', justifyContent: 'center' },
  voiceStatus: { alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center',
    gap: 8, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 4, backgroundColor: '#173442' },
  voiceStatusText: { flexShrink: 1, color: '#f4efe2', fontSize: 12 },
  voiceAction: { minHeight: 40, paddingHorizontal: 12, justifyContent: 'center',
    borderRadius: 20, borderWidth: 1, borderColor: '#a6b7b5' },
  voiceActionText: { color: '#f4efe2', fontSize: 12, fontWeight: '500' },
  voicePrimary: { backgroundColor: '#e5e2d6', borderColor: '#e5e2d6' },
  voicePrimaryText: { color: '#243e46' },
  recordingMic: { minWidth: 36, minHeight: 36, borderRadius: 18, backgroundColor: '#c3b8a1',
    alignItems: 'center', justifyContent: 'center' },
  microphone: { width: 17.0104, height: 21.8021 },
  divider: { height: 23, width: 1, backgroundColor: '#c3c6bd' },
  input: { flex: 1, minWidth: 0, minHeight: 40, maxHeight: 92, paddingHorizontal: 12,
    paddingVertical: 10, fontSize: 15, color: ink, textAlignVertical: 'center' },
  attachmentSlot: { width: 41, minHeight: 40, paddingRight: 18, alignItems: 'center', justifyContent: 'center' },
  attachment: { width: 20.2826, height: 21.491 },
  sendSurface: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#3d6374',
    alignItems: 'center', justifyContent: 'center' },
  send: { width: 13.75, height: 15.75 },
});
