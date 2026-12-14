import { useEffect, useState } from 'react';
import { Animated, AppState, Easing } from 'react-native';

export function useAppActive() {
  const [active, setActive] = useState(AppState.currentState === 'active');

  useEffect(() => {
    const subscription = AppState.addEventListener('change', next => setActive(next === 'active'));
    setActive(AppState.currentState === 'active');
    return () => subscription.remove();
  }, []);

  return active;
}

export function useGentleCycle(enabled: boolean, riseMs: number, fallMs: number) {
  const [value] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!enabled) return;

    const timing = (toValue: number, duration: number) => Animated.timing(value, {
      toValue,
      duration,
      easing: Easing.inOut(Easing.sin),
      isInteraction: false,
      useNativeDriver: true,
    });
    const cycle = Animated.loop(Animated.sequence([timing(1, riseMs), timing(0, fallMs)]), {
      iterations: -1, resetBeforeIteration: false,
    });
    cycle.start();
    return () => cycle.stop();
  }, [enabled, fallMs, riseMs, value]);

  return value;
}

export function useBlink(enabled: boolean) {
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setClosed(false);
      return;
    }

    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        setClosed(true);
        timer = setTimeout(() => {
          setClosed(false);
          schedule();
        }, 105);
      }, 2800 + Math.random() * 2200);
    };
    schedule();
    return () => clearTimeout(timer);
  }, [enabled]);

  return enabled && closed;
}
