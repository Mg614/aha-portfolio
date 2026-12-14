import { useEffect, useMemo, useRef, useState } from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';

export type TypewriterPlayback = {
  enabled: boolean;
  allowed: boolean | undefined;
  delay: number;
  characterMs: number;
  onComplete?: () => void;
};

export function TypewriterText({ text, style, playback }: {
  text: string;
  style?: StyleProp<TextStyle>;
  playback: TypewriterPlayback;
}) {
  const { enabled, allowed, delay, characterMs, onComplete } = playback;
  const characters = useMemo(() => (
    typeof Intl?.Segmenter === 'function'
      ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), item => item.segment)
      : Array.from(text)
  ), [text]);
  const [visibleCount, setVisibleCount] = useState(0);

  const characterCount = useRef(characters.length);
  useEffect(() => { characterCount.current = characters.length; }, [characters.length]);

  useEffect(() => {
    if (!enabled || !allowed) return;

    setVisibleCount(0);
    let interval: ReturnType<typeof setInterval> | undefined;
    const start = setTimeout(() => {
      let count = 0;
      const reveal = () => {
        count += 1;
        setVisibleCount(count);
        if (count >= characterCount.current) {
          clearInterval(interval);
          onComplete?.();
        }
      };
      interval = setInterval(reveal, Math.max(1, characterMs));
      reveal();
    }, delay);

    return () => {
      clearTimeout(start);
      clearInterval(interval);
    };
  }, [allowed, characterMs, delay, enabled, onComplete]);

  if (!enabled || allowed === false) return <Text style={style}>{text}</Text>;
  return (
    <Text style={style} accessibilityLabel={text}>
      {characters.slice(0, visibleCount).join('')}
      {/* The hidden suffix reserves line breaks and height from the first frame. */}
      <Text style={{ color: 'transparent' }}>{characters.slice(visibleCount).join('')}</Text>
    </Text>
  );
}
