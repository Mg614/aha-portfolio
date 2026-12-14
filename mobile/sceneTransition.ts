import { useEffect, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';

import { motion } from './motion';

type Page = 'home' | 'interaction';

export function useSceneTransition(motionAllowed: boolean | undefined) {
  const [page, setPage] = useState<Page>('home');
  const [transitioning, setTransitioning] = useState(false);
  const target = useRef<Page>('home');
  const revision = useRef(0);
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const destination = page === 'home' ? 0 : 1;
    if (!transitioning || motionAllowed !== true) {
      progress.setValue(destination);
      if (transitioning) setTransitioning(false);
      return;
    }

    const run = revision.current;
    const animation = Animated.timing(progress, {
      toValue: destination,
      duration: page === 'home' ? motion.scene.returnMs : motion.scene.enterMs,
      easing: Easing.inOut(Easing.cubic),
      isInteraction: false,
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished && revision.current === run) setTransitioning(false);
    });
    return () => animation.stop();
  }, [motionAllowed, page, progress, revision, transitioning]);

  function goTo(destination: Page) {
    if (destination === target.current) return;
    target.current = destination;
    revision.current += 1;
    progress.stopAnimation();
    const animate = motionAllowed === true;
    if (!animate) progress.setValue(destination === 'home' ? 0 : 1);
    setTransitioning(animate);
    setPage(destination);
  }

  return { page, progress, transitioning, goTo };
}
