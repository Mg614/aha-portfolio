import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';

import { motion } from './motion';

export type AluVisualState = 'thinking' | 'engaged';

const engaged = require('./assets/interaction/engaged.png');
const thinking = require('./assets/interaction/thinking.png');

const legacyCanvas = { width: 852, height: 1846, faceClearanceY: 410 };

function legacySceneTop(topInset: number) {
  return Math.max(0, topInset - 27);
}

// Project a line below both portraits' chins using the same top-aligned cover as the images.
export function legacyFaceClearance(width: number, height: number, topInset: number) {
  const top = legacySceneTop(topInset);
  const scale = Math.max(width / legacyCanvas.width, (height - top) / legacyCanvas.height);
  return top + legacyCanvas.faceClearanceY * scale;
}

export function InteractionScene({ visualState, topInset, motionAllowed }: {
  visualState: AluVisualState;
  topInset: number;
  motionAllowed: boolean | undefined;
}) {
  const [thinkingOpacity] = useState(() => new Animated.Value(visualState === 'thinking' ? 1 : 0));

  useEffect(() => {
    const destination = visualState === 'thinking' ? 1 : 0;
    if (motionAllowed !== true) {
      thinkingOpacity.setValue(destination);
      return;
    }
    const animation = Animated.timing(thinkingOpacity, {
      toValue: destination,
      duration: motion.pose.duration,
      easing: Easing.inOut(Easing.cubic),
      isInteraction: false,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [motionAllowed, thinkingOpacity, visualState]);

  // Keep one fully opaque image underneath so a pose change never clears the scene.
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { top: legacySceneTop(topInset) }]}>
      <Image accessible={false} source={engaged} contentFit="cover" contentPosition="top"
        style={StyleSheet.absoluteFill} />
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: thinkingOpacity }]}>
        <Image accessible={false} source={thinking} contentFit="cover" contentPosition="top"
          style={StyleSheet.absoluteFill} />
      </Animated.View>
    </Animated.View>
  );
}
