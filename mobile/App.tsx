import AsyncStorage from '@react-native-async-storage/async-storage';
import { cloudBase, cloudExperience, cloudNative, experienceFetch, setCloudInvitation } from './cloudExperience';
import { ResearchDeveloper } from './ResearchDeveloper';
import { ResearchSession } from './ResearchSession';
import { Image } from 'expo-image';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, Animated, Keyboard, KeyboardAvoidingView, Platform, Pressable, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChatComposer, MessageBubble, useKeyboardVisible } from './HomeControls';

import { HomeGrass, HomeMist, windStrength } from './HomeAtmosphere';
import { LanguagePreference, useLanguage } from './LanguagePreference';
import { Interaction } from './Interaction';
import { BackgroundMusic } from './backgroundMusic';
import { useVoiceInput } from './useVoiceInput';
import { appendVoiceDraft, editVoiceDraft, emptyVoiceDraft, voiceDraftSource } from './voiceDraft';
import { SoundSettings, type SoundSettingsProps } from './SoundSettings';
import { useSoundPreferences } from './soundPreferences';
import { createConversation, MESSAGE_LIMIT } from './conversation';
import { createMockReplyService } from './mockReplyService';
import { createNetworkReplyService } from './networkReplyService';
import { useAppActive, useGentleCycle } from './livingMotion';
import { motion, useFadeIn, useMotionAllowed } from './motion';
import { homeSceneLayout, layeredScenePreview, sceneAssets } from './sceneAssets';
import { useSceneTransition } from './sceneTransition';

const background = require('./assets/home/background.png');
export function Home({researchGreeting, playIntro, motionAllowed, finishIntro, keyboardVisible, progress, sceneActive, sound, openDiagnostics }: {
  openDiagnostics?: () => void;
  researchGreeting?: string;
  playIntro: boolean;
  motionAllowed: boolean | undefined;
  finishIntro: () => void;
  keyboardVisible: boolean;
  progress: Animated.Value;
  sceneActive: boolean;
  sound: SoundSettingsProps;
}) {
  const { t } = useLanguage();
  const greeting = researchGreeting ?? t.greeting;
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const backgroundOpacity = useFadeIn(playIntro, motionAllowed, motion.background);
  const titleOpacity = useFadeIn(playIntro, motionAllowed, motion.title);
  const subtitleOpacity = useFadeIn(playIntro, motionAllowed, motion.subtitle);
  const greetingOpacity = useFadeIn(playIntro, motionAllowed, motion.greeting);
  const introEnabled = playIntro && motionAllowed !== false;
  const chromeOpacity = progress.interpolate({ inputRange: [0, 0.48, 1], outputRange: [1, 0, 0] });
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [1, motion.scene.homeScale] });

  const bubbleWidth = Math.min(306, width - 32);

  // Project Alu's position from the original picture into the cover-cropped screen.
  const coverScale = Math.max(width / 852, height / 1846);
  const pictureLeft = (width - 852 * coverScale) / 2;
  const pictureTop = (height - 1846 * coverScale) / 2;
  const layered = layeredScenePreview ? homeSceneLayout(width, height) : null;
  const appActive = useAppActive();
  const [cloudsFailed, setCloudsFailed] = useState(false);
  const { clouds, grassPilot, living } = sceneAssets.home;
  const environmentMode = process.env.EXPO_PUBLIC_AHA_ENV_QA;
  const showLivingControls = __DEV__ && !process.env.EXPO_PUBLIC_AHA_RESEARCH_ID && process.env.EXPO_PUBLIC_AHA_LIVING_CONTROLS === '1';
  const [livingMode, setLivingMode] = useState<'natural' | 'strong' | 'static'>('natural');
  const livingSource = layered && motionAllowed === true && livingMode !== 'static'
    && (!environmentMode || environmentMode === 'living') && (Platform.OS !== 'web' || (appActive && sceneActive))
    ? living[livingMode] : undefined;
  const livingImage = useRef<Image>(null);
  const syncLivingPlayback = useCallback(() => {
    const image = livingImage.current;
    if (!image || Platform.OS === 'web') return;
    const playback = appActive && sceneActive ? image.startAnimating() : image.stopAnimating();
    void playback.catch((error: unknown) => {
      // A native view may disappear during the transition, before playback reaches it.
      if (livingImage.current === image && !String(error).includes("Unable to find the 'ImageView'"))
        console.warn('Home animation playback failed', error);
    });
  }, [appActive, sceneActive]);
  useEffect(syncLivingPlayback, [syncLivingPlayback]);

  const useMechanicalEnvironment = environmentMode === 'mechanical';
  const playGrassPilot = !!layered && !useMechanicalEnvironment && environmentMode === 'grass-pilot'
    && motionAllowed === true && appActive && sceneActive;
  // Keep the moving cloud's cropped left edge outside the visible canvas.
  const cloudTravel = layered ? Math.min(clouds.travel * layered.scale, -layered.pictureLeft) : 0;
  const cloudLeftTravel = layered ? clouds.leftTravel * layered.scale : 0;
  const showClouds = useMechanicalEnvironment && cloudLeftTravel > 0
    && motionAllowed === true && !cloudsFailed && process.env.EXPO_PUBLIC_AHA_CLOUDS !== 'static';
  const showAtmosphere = useMechanicalEnvironment && windStrength > 0 && motionAllowed === true
    && process.env.EXPO_PUBLIC_AHA_ATMOSPHERE !== 'off';
  const windRunning = !!layered && showAtmosphere && appActive && sceneActive;
  const wind = useGentleCycle(windRunning, 2100, 3300);
  const cloudProgress = useGentleCycle(showClouds && appActive && sceneActive, 5600, 7400);
  const gustTravel = cloudTravel * 0.18 * windStrength;
  const cloudX = Animated.add(
    cloudProgress.interpolate({ inputRange: [0, 1], outputRange: [-cloudLeftTravel, cloudTravel - gustTravel] }),
    wind.interpolate({ inputRange: [0, 1], outputRange: [0, gustTravel] }),
  );
  const layeredBackground = showClouds ? clouds.cleanBackground.source : sceneAssets.home.background.source;
  const aluX = layered?.headX ?? pictureLeft + 270 * coverScale;
  const aluY = layered?.headY ?? pictureTop + 1036 * coverScale;
  const bubbleLeft = (width - bubbleWidth) / 2;
  const tailLeft = Math.max(24, Math.min(bubbleWidth - 64, aluX - bubbleLeft + 35));
  const languageTop = Math.max(27, insets.top + 6);
  const brandTop = Math.max(height * 0.126, languageTop + 36);

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, {
        opacity: backgroundOpacity,
        transform: [{ scale }],
        transformOrigin: '31% 56%',
      }]}>
        <Image source={layered ? layeredBackground : background}
          allowDownscaling={!layered}
          onError={showClouds ? () => setCloudsFailed(true) : undefined}
          contentFit="cover" style={StyleSheet.absoluteFill} />
        {showClouds && layered && (
          <Animated.View style={{
            position: 'absolute',
            top: layered.pictureTop, left: layered.pictureLeft,
            width: sceneAssets.home.background.width * layered.scale,
            height: sceneAssets.home.background.height * layered.scale,
            transform: [{ translateX: cloudX }],
          }}>
            <Image accessible={false} source={clouds.layer.source} contentFit="cover"
              onError={() => setCloudsFailed(true)} style={StyleSheet.absoluteFill} />
          </Animated.View>
        )}
        {layered && livingSource && (
          <Image key={livingMode} ref={livingImage} accessible={false} source={livingSource} useAppleWebpCodec={false}
            autoplay={Platform.OS === 'web'} allowDownscaling={false} onDisplay={syncLivingPlayback} contentFit="fill" style={{
              position: 'absolute',
              left: layered.pictureLeft,
              top: layered.pictureTop + living.topFraction * sceneAssets.home.background.height * layered.scale,
              width: sceneAssets.home.background.width * layered.scale,
              height: (1 - living.topFraction) * sceneAssets.home.background.height * layered.scale,
            }} />
        )}
        {layered && playGrassPilot && (
          <Image accessible={false} source={grassPilot.source} useAppleWebpCodec={false}
            contentFit="fill" style={{
              position: 'absolute',
              left: layered.pictureLeft + grassPilot.x * layered.scale,
              top: layered.pictureTop + grassPilot.y * layered.scale,
              width: grassPilot.width * layered.scale,
              height: grassPilot.height * layered.scale,
            }} />
        )}
        {layered && showAtmosphere && process.env.EXPO_PUBLIC_AHA_MIST !== 'off' && (
          <HomeMist layout={layered} running={windRunning} wind={wind} />
        )}
        {layered && (
          <Image accessible={false} source={layered.characterSource} contentFit="contain"
            style={[styles.characterLayer, layered.characterFrame]} />
        )}
        {layered && showAtmosphere && process.env.EXPO_PUBLIC_AHA_GRASS !== 'off' && (
          <HomeGrass layout={layered} wind={wind} />
        )}
      </Animated.View>
      {(openDiagnostics || showLivingControls && layered) && (
        <Pressable accessibilityRole="button" onPress={openDiagnostics ?? (() => setLivingMode(current =>
          current === 'natural' ? 'strong' : current === 'strong' ? 'static' : 'natural'))}
          style={{ position: 'absolute', left: 16, top: languageTop, padding: 6, borderRadius: 6, backgroundColor: '#193c4a' }}>
          <Text style={{ color: 'white', fontSize: 12 }}>{openDiagnostics ? '⚙' : `Living Arcturus HD · ${livingMode} ›`}</Text>
        </Pressable>
      )}
      <Animated.View style={[styles.language, { top: languageTop - 8, right: Math.max(20, insets.right + 12), opacity: chromeOpacity }]}>
        <SoundSettings {...sound} />
      </Animated.View>
      <Animated.View style={[styles.brand, { top: brandTop, opacity: chromeOpacity }]}>
        <Animated.Text accessibilityRole="header" style={[styles.title, { opacity: titleOpacity }]}>Aha</Animated.Text>
        <Animated.Text style={[styles.subtitle, { opacity: subtitleOpacity }]}>{t.subtitle}</Animated.Text>
      </Animated.View>
      <Animated.View style={[styles.greeting, {
        opacity: Animated.multiply(greetingOpacity, chromeOpacity),
        left: bubbleLeft,
        width: bubbleWidth,
        top: Math.max(brandTop + 105, aluY - (keyboardVisible ? 240 : 222)),
      }]}>
        <Pressable
          disabled={!introEnabled}
          accessible={introEnabled}
          accessibilityRole={introEnabled ? 'button' : undefined}
          accessibilityLabel={introEnabled ? greeting : undefined}
          accessibilityHint={introEnabled ? t.reveal : undefined}
          onPress={finishIntro}
        >
          <MessageBubble tailLeft={tailLeft} playback={{
            enabled: introEnabled,
            allowed: motionAllowed,
            ...motion.typing,
            onComplete: finishIntro,
          }}>{greeting}</MessageBubble>
        </Pressable>
      </Animated.View>
    </View>
  );
}

async function getCloudParticipant(role: string, reset = false) {
  const key = 'aha:cloud-participant:' + role;
  const saved = reset ? null : await AsyncStorage.getItem(key);
  if (saved) return saved;
  const id = 'cloud-' + role + '-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  await AsyncStorage.setItem(key, id);
  return id;
}

export default function App() {
  const sound = useSoundPreferences();
  const [webParticipant, setWebParticipant] = useState('');
  const [webRole, setWebRole] = useState<'admin' | 'guest'>();
  const [webUnavailable, setWebUnavailable] = useState(false);
  const connect = useCallback(async (signal?: AbortSignal) => {
    setWebUnavailable(false);
    try {
      const response = await experienceFetch(cloudBase + '/api/experience', { signal });
      const { role } = await response.json();
      if (!response.ok || (role !== 'admin' && role !== 'guest')) throw new Error('Unavailable');
      const startFresh = Platform.OS === 'web'
        && new URLSearchParams(window.location.search).get('new') === '1';
      const participant = await getCloudParticipant(role, startFresh);
      if (!signal?.aborted) {
        setWebParticipant(participant);
        setWebRole(role);
      }
    } catch {
      if (!signal?.aborted) setWebUnavailable(true);
    }
  }, []);
  useEffect(() => {
    if (!cloudExperience || cloudNative) return;
    const controller = new AbortController();
    void connect(controller.signal);
    return () => controller.abort();
  }, [connect]);
  function enterInvitation() {
    Alert.prompt('Aha', 'Enter invitation code / 输入体验码', code => {
      setCloudInvitation(code.trim());
      void connect();
    }, 'secure-text');
  }
  function newWebSession() {
    if (webRole) void getCloudParticipant(webRole, true).then(setWebParticipant).catch(() => setWebUnavailable(true));
  }
  const [musicSuspended, setMusicSuspended] = useState(false);
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <BackgroundMusic enabled={sound.ready && sound.music.enabled} volume={sound.music.volume / 100} suspended={musicSuspended} />
      <LanguagePreference>{cloudExperience ? (
        webParticipant ? <ResearchSession key={webParticipant} participant={webParticipant} sound={sound} HomeScene={Home}
          onMusicSuspended={setMusicSuspended} onStartNew={newWebSession} />
        : cloudNative ? <Pressable onPress={enterInvitation} style={{margin:32, paddingTop:42}}>
          <Text>{webUnavailable ? 'Try the invitation again / 重试体验码' : 'Enter invitation code / 输入体验码'}</Text>
        </Pressable> : <Text accessibilityRole="alert">{webUnavailable ? 'Aha is unavailable. Please reload. / 服务暂不可用，请刷新。' : 'Aha…'}</Text>
      ) : process.env.EXPO_PUBLIC_AHA_RESEARCH_ID ? (
        __DEV__ && process.env.EXPO_PUBLIC_AHA_RESEARCH_DEVELOPER === '1'
          ? <ResearchDeveloper onMusicSuspended={setMusicSuspended} sound={sound} participant={process.env.EXPO_PUBLIC_AHA_RESEARCH_ID} HomeScene={Home} />
          : <ResearchSession onMusicSuspended={setMusicSuspended} sound={sound} participant={process.env.EXPO_PUBLIC_AHA_RESEARCH_ID} HomeScene={Home} />
      ) : <TeachingSession sound={sound} onMusicSuspended={setMusicSuspended} />}</LanguagePreference>
    </SafeAreaProvider>
  );
}

function TeachingSession({ sound, onMusicSuspended }: {
  sound: SoundSettingsProps;
  onMusicSuspended: (value: boolean) => void;
}) {
  const { locale, t } = useLanguage();
  const [conversation] = useState(() => createConversation(
    Platform.OS === 'web' && process.env.EXPO_PUBLIC_AHA_PORTFOLIO === '1'
      ? createNetworkReplyService('')
      : process.env.EXPO_PUBLIC_AHA_REPLY_MODE === 'mock'
      ? createMockReplyService()
      : createNetworkReplyService(process.env.EXPO_PUBLIC_AHA_BACKEND_URL),
  ));
  const { messages, waiting, replyError } = useSyncExternalStore(
    conversation.subscribe, conversation.getSnapshot,
  );
  const [composerDraft, setComposerDraft] = useState(emptyVoiceDraft);
  const draft = composerDraft.text;
  const [motionRevision, setMotionRevision] = useState(0);
  const [composerHeight, setComposerHeight] = useState(55);
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  const motionAllowed = useMotionAllowed();
  const { page, progress, transitioning, goTo } = useSceneTransition(motionAllowed);
  const inInteraction = page === 'interaction';
  const addTranscript = useCallback((text: string) => {
    setComposerDraft(current => appendVoiceDraft(current, text));
  }, []);
  const voice = useVoiceInput({
    enabled: true, blocked: waiting || !!replyError || transitioning,
    onMusicSuspended, onTranscript: addTranscript,
  });
  const [playIntro, setPlayIntro] = useState(true);
  const finishIntro = useCallback(() => setPlayIntro(false), []);
  useEffect(() => {
    if (motionAllowed === false) finishIntro();
  }, [finishIntro, motionAllowed]);

  const bottomMargin = keyboardVisible ? 8 : Math.max(12, insets.bottom + 6);
  const interactionOpacity = progress.interpolate({
    inputRange: [0, 0.18, 0.93, 1],
    outputRange: [0, 0, 1, 1],
  });

  function interruptReplyMotion() {
    setMotionRevision(revision => revision + 1);
  }

  function send() {
    if (voice.isBusy() || !conversation.send(draft, locale, voiceDraftSource(composerDraft))) return;
    voice.resetReview();
    setComposerDraft(emptyVoiceDraft);
    if (inInteraction) {
      interruptReplyMotion();
    } else {
      finishIntro();
      Keyboard.dismiss();
      goTo('interaction');
    }
  }

  function startNew() {
    Keyboard.dismiss();
    conversation.reset();
    voice.resetReview();
    setComposerDraft(emptyVoiceDraft);
  }

  return (
    <View style={styles.stage}>
      {(!inInteraction || transitioning) && (
        <View style={StyleSheet.absoluteFill} pointerEvents={inInteraction ? 'none' : 'auto'}
          accessibilityElementsHidden={inInteraction} importantForAccessibility={inInteraction ? 'no-hide-descendants' : 'auto'}>
          <Home sound={sound} sceneActive={!inInteraction && !transitioning} playIntro={playIntro && motionAllowed !== false} motionAllowed={motionAllowed}
            finishIntro={finishIntro} keyboardVisible={keyboardVisible} progress={progress} />
        </View>
      )}
      {(inInteraction || transitioning) && (
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: interactionOpacity }]}
          pointerEvents={inInteraction ? 'auto' : 'none'}
          accessibilityElementsHidden={!inInteraction} importantForAccessibility={!inInteraction ? 'no-hide-descendants' : 'auto'}>
          <Interaction sound={sound} sceneActive={inInteraction && !transitioning} motionAllowed={motionAllowed} visualState={waiting ? 'thinking' : 'engaged'}
            messages={messages} replyError={replyError} onRetry={() => conversation.retry(locale)} motionRevision={motionRevision}
            composerSpace={composerHeight + bottomMargin + 8}
            onBack={() => { voice.cancel(); goTo('home'); }} />
        </Animated.View>
      )}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        pointerEvents="box-none" style={styles.composerLayer}>
        <View pointerEvents="box-none" style={{
          marginLeft: Math.max(15, insets.left + 8),
          marginRight: Math.max(15, insets.right + 8),
          marginBottom: bottomMargin,
        }}>
          {!inInteraction && !transitioning && messages.length > 0 && (!keyboardVisible || replyError) && (
            <View style={styles.sessionActions}>
              <Pressable accessibilityRole="button" onPress={() => goTo('interaction')} style={styles.sessionAction}>
                <Text style={styles.sessionText}>{t.resume}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={startNew} style={styles.sessionAction}>
                <Text style={styles.sessionText}>{t.startNew}</Text>
              </Pressable>
            </View>
          )}
          <View onLayout={event => setComposerHeight(event.nativeEvent.layout.height)}>
            {draft.length > MESSAGE_LIMIT && <Text accessibilityRole="alert" style={styles.draftLimit}>
              {t.draftLimit(MESSAGE_LIMIT)}
            </Text>}
            <ChatComposer placeholder={inInteraction ? t.teachMore : t.teach}
              waiting={waiting} sendBlocked={!!replyError || draft.length > MESSAGE_LIMIT || voice.busy} draft={draft}
              voice={voice.available ? voice : undefined} voiceBlocked={!!replyError || transitioning}
              onDraftChange={value => {
                if (inInteraction) interruptReplyMotion();
                voice.clearNotice();
                setComposerDraft(current => editVoiceDraft(current, value));
              }}
              onFocus={inInteraction ? interruptReplyMotion : finishIntro}
              onSend={send} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, backgroundColor: '#527780' },
  draftLimit: { color: '#f4efe2', backgroundColor: '#173442', padding: 6, borderRadius: 8, marginBottom: 4 },
  sessionActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  sessionAction: { backgroundColor: '#173442', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  sessionText: { color: '#f4efe2', fontSize: 12 },
  screen: { flex: 1, backgroundColor: '#527780' },
  characterLayer: { position: 'absolute' },
  language: { position: 'absolute', zIndex: 2 },
  brand: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  title: { fontSize: 66, lineHeight: 78, fontWeight: '300', color: '#f4efe2' },
  subtitle: { fontSize: 16, lineHeight: 21, color: '#f4efe2' },
  greeting: { position: 'absolute' },
  composerLayer: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end' },
});
