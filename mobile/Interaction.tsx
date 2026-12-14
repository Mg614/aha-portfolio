import { Image } from 'expo-image';
import { useMemo, useRef, useState, type ComponentRef } from 'react';
import { Animated, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MessageBubble } from './HomeControls';
import { SoundSettings, type SoundSettingsProps } from './SoundSettings';
import { InteractionScene, legacyFaceClearance, type AluVisualState } from './InteractionScene';
import { useLanguage } from './LanguagePreference';
import { replyErrors, type ReplyErrorCode } from './locale';
import type { Message } from './conversation';
import { useAppActive, useBlink, useGentleCycle } from './livingMotion';
import { motion, useFadeIn } from './motion';
import { layeredScenePreview, sceneAssets } from './sceneAssets';

export function Interaction({ motionAllowed, visualState, messages, replyError, onRetry,
  composerSpace, motionRevision, sceneActive, onBack, sound }: {
  motionAllowed: boolean | undefined;
  visualState: AluVisualState;
  messages: readonly Message[];
  replyError: ReplyErrorCode | null;
  onRetry: () => void;
  composerSpace: number;
  motionRevision: number;
  sceneActive: boolean;
  onBack?: () => void;
  sound: SoundSettingsProps;
}) {
  const { locale, t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { background, character: portrait } = sceneAssets.interaction;
  const portraitHeight = Math.min(width * portrait.widthFraction * portrait.height / portrait.width,
    height * portrait.maxHeightFraction);
  const portraitWidth = portraitHeight * portrait.width / portrait.height;
  const headerTop = Math.max(18, insets.top);
  const legacyPortraitMinHeight = Math.max(0,
    legacyFaceClearance(width, height, insets.top) - headerTop - styles.header.height);
  const portraitSpace = visualState === 'thinking' ? 0.33 : 0.22;

  const appActive = useAppActive();
  const animatePortrait = layeredScenePreview && sceneActive && appActive && motionAllowed === true;
  const breathing = useGentleCycle(animatePortrait, 2900, 3700);
  const rise = breathing.interpolate({ inputRange: [0, 1], outputRange: [0, -0.75] });

  const [thinkingLoaded, setThinkingLoaded] = useState(false);
  const [closedEyesLoaded, setClosedEyesLoaded] = useState(false);
  const showClosedEyes = useBlink(animatePortrait && closedEyesLoaded && visualState === 'engaged');
  const showThinking = visualState === 'thinking' && thinkingLoaded;

  const [historicalIds] = useState(() => new Set(messages.map(message => message.id)));
  const scrollView = useRef<ComponentRef<typeof ScrollView>>(null);
  const followsLatest = useRef(true);
  const userScrolling = useRef(false);

  function trackPosition({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) {
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
    followsLatest.current = contentSize.height - layoutMeasurement.height - contentOffset.y <= 32;
  }

  function endUserScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    trackPosition(event);
    userScrolling.current = false;
  }

  function followLatest(animated: boolean) {
    if (followsLatest.current && !userScrolling.current) {
      scrollView.current?.scrollToEnd({ animated });
    }
  }

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />
      {layeredScenePreview ? (
        <Image accessible={false} source={background.source}
          contentFit="cover" contentPosition={background.position} style={StyleSheet.absoluteFill} />
      ) : (
        <InteractionScene visualState={visualState} topInset={insets.top} motionAllowed={motionAllowed} />
      )}
      <KeyboardAvoidingView
        style={styles.layout}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={[styles.header, { marginTop: headerTop }]}>
          {onBack && <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.back}
            style={[styles.back, { left: insets.left + 5 }]}
            onPress={() => { Keyboard.dismiss(); onBack(); }}
          >
            <Image source={require('./assets/interaction/back.svg')} style={styles.backIcon} />
          </Pressable>}
          <Text accessibilityRole="header" style={styles.title}>{t.alu}</Text>
        </View>
        <View style={[styles.language, { top: headerTop, right: insets.right + 20 }]}>
          <SoundSettings {...sound} />
        </View>
        {layeredScenePreview ? (
          <Animated.View pointerEvents="none" style={{
            transform: [{ translateY: motionAllowed === true ? rise : 0 }],
            alignSelf: 'center', width: portraitWidth, height: portraitHeight,
            marginTop: portrait.topOffset, marginBottom: -portrait.messageOverlap,
          }}>
            <Image accessible={false} source={portrait.source} contentFit="contain"
              style={{ width: portraitWidth, height: portraitHeight, opacity: showThinking || showClosedEyes ? 0 : 1 }} />
            <Image accessible={false} source={portrait.closedEyes.source} contentFit="contain"
              onLoad={() => setClosedEyesLoaded(true)}
              style={[StyleSheet.absoluteFill, { opacity: showClosedEyes ? 1 : 0 }]} />
            <Image accessible={false} source={portrait.thinking.source} contentFit="contain"
              onLoad={() => setThinkingLoaded(true)}
              style={{
                position: 'absolute', top: 0, left: 0,
                width: portraitWidth,
                height: portraitHeight,
                opacity: showThinking ? 1 : 0,
                transform: [{ translateX: portrait.thinking.offsetX * portraitWidth / portrait.width }],
              }} />
          </Animated.View>
        ) : (
          <View pointerEvents="none" style={{ flex: portraitSpace, minHeight: legacyPortraitMinHeight }} />
        )}
        <ScrollView
          ref={scrollView}
          accessibilityLabel={t.conversation}
          scrollEventThrottle={16}
          onScrollBeginDrag={() => { userScrolling.current = true; }}
          onScrollEndDrag={endUserScroll}
          onMomentumScrollBegin={() => { if (!followsLatest.current) userScrolling.current = true; }}
          onMomentumScrollEnd={event => { if (userScrolling.current) endUserScroll(event); }}
          onContentSizeChange={() => followLatest(motionAllowed === true)}
          onLayout={() => followLatest(false)}
          style={{ flex: layeredScenePreview ? 1 : 1 - portraitSpace, overflow: 'hidden' }}
          contentContainerStyle={[styles.messages, {
            paddingLeft: insets.left + 25,
            paddingRight: insets.right + 22,
          }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          automaticallyAdjustContentInsets={false}
          automaticallyAdjustsScrollIndicatorInsets={false}
        >
          {messages.map(message => message.speaker === 'alu' && !historicalIds.has(message.id) ? (
            <NewReply key={message.id} content={message.content}
              motionAllowed={motionAllowed} motionRevision={motionRevision} />
          ) : (
            <MessageBubble key={message.id} speaker={message.speaker}>{message.content}</MessageBubble>
          ))}
          {replyError && (
            <View style={styles.errorPanel}>
              <Text accessibilityRole="alert" style={styles.replyError}>{replyErrors[replyError][locale === 'en' ? 0 : 1]}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={t.retryLabel}
                onPress={onRetry} style={styles.retry}>
                <Text style={styles.retryText}>{t.retry}</Text>
              </Pressable>
            </View>
          )}
        </ScrollView>
        <View style={{ height: composerSpace }} />
      </KeyboardAvoidingView>
    </View>
  );
}

function NewReply({ content, motionAllowed, motionRevision }: {
  content: string;
  motionAllowed: boolean | undefined;
  motionRevision: number;
}) {
  const [initial] = useState(() => ({ motionRevision, play: motionAllowed === true }));
  const opacity = useFadeIn(initial.play && initial.motionRevision === motionRevision, motionAllowed, motion.reply);
  const translateY = useMemo(
    () => opacity.interpolate({ inputRange: [0, 1], outputRange: [motion.reply.rise, 0] }),
    [opacity],
  );

  return <MessageBubble speaker="alu" appearance={{ opacity, translateY }}>{content}</MessageBubble>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#376d75' },
  layout: { flex: 1 },
  header: { height: 44, alignItems: 'center', justifyContent: 'center' },
  back: { position: 'absolute', width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  backIcon: { width: 13, height: 18 },
  title: { fontSize: 22, lineHeight: 28, color: '#f4efe2' },
  language: { position: 'absolute', zIndex: 2 },
  errorPanel: { alignSelf: 'flex-start', backgroundColor: '#e5e2d6', borderRadius: 12, padding: 10, gap: 8 },
  retry: { alignSelf: 'flex-start', backgroundColor: '#3d6374', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
  retryText: { color: '#f4efe2', fontWeight: '600' },
  replyError: { color: '#173442', fontSize: 15 },
  messages: { gap: 16, paddingBottom: 8 },
});
