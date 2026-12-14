import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';

export const motion = {
  background: { delay: 0, duration: 950 },
  title: { delay: 350, duration: 650 },
  subtitle: { delay: 620, duration: 580 },
  greeting: { delay: 900, duration: 420 },
  typing: { delay: 1120, characterMs: 28 },
  scene: { enterMs: 860, returnMs: 680, homeScale: 1.16 },
  pose: { duration: 150 },
  reply: { delay: 0, duration: 270, rise: 4 },
} as const;

export function useMotionAllowed() {
  const [allowed, setAllowed] = useState<boolean>();
  useEffect(() => {
    let current = true;
    let receivedChange = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', reduced => {
      receivedChange = true;
      setAllowed(!reduced);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (current && !receivedChange) setAllowed(!reduced);
    }, () => {
      if (current && !receivedChange) setAllowed(false);
    });
    return () => {
      current = false;
      subscription.remove();
    };
  }, []);
  return allowed;
}

export function useFadeIn(enabled: boolean, allowed: boolean | undefined, timing: {
  delay: number;
  duration: number;
}) {
  const [opacity] = useState(() => new Animated.Value(enabled ? 0 : 1));
  useEffect(() => {
    if (!enabled || allowed === false) {
      opacity.setValue(1);
      return;
    }
    if (!allowed) return;

    const animation = Animated.timing(opacity, {
      toValue: 1,
      delay: timing.delay,
      duration: timing.duration,
      easing: Easing.out(Easing.cubic),
      isInteraction: false,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [allowed, enabled, opacity, timing]);
  return opacity;
}
