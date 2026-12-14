import { Image } from 'expo-image';
import { Animated, StyleSheet } from 'react-native';

import { useGentleCycle } from './livingMotion';
import { homeSceneLayout, sceneAssets } from './sceneAssets';

export const atmosphereMode = process.env.EXPO_PUBLIC_AHA_ATMOSPHERE;
export const windStrength = atmosphereMode === 'off' ? 0 : atmosphereMode === 'subtle' ? 0.55 : 1;

type Layout = ReturnType<typeof homeSceneLayout>;
type Wind = ReturnType<typeof useGentleCycle>;

export function HomeMist({ layout, running, wind }: { layout: Layout; running: boolean; wind: Wind }) {
  const far = useGentleCycle(running, 21000, 29000);
  const near = useGentleCycle(running, 11000, 19000);
  const { pictureLeft, pictureTop, scale } = layout;
  const { mist } = sceneAssets.home.atmosphere;

  return (
    <>
      {[
        { phase: far, x: 34, y: 1065, w: 975, h: 104, dx: 47, dy: 4, alpha: [0.12, 0.20], zoom: 1.06 },
        { phase: near, x: 285, y: 1184, w: 700, h: 95, dx: -65, dy: 12, alpha: [0.15, 0.30], zoom: 1.15 },
      ].map(layer => (
        <Animated.View key={layer.y} style={{
          position: 'absolute',
          left: pictureLeft + layer.x * scale,
          top: pictureTop + layer.y * scale,
          width: layer.w * scale,
          height: layer.h * scale,
          opacity: layer.phase.interpolate({ inputRange: [0, 1], outputRange: layer.alpha.map(a => a * windStrength) }),
          transform: [
            { translateX: Animated.add(
              layer.phase.interpolate({ inputRange: [0, 1], outputRange: [0, layer.dx * scale * windStrength] }),
              wind.interpolate({ inputRange: [0, 1], outputRange: [0, 32 * scale * windStrength] }),
            ) },
            { translateY: layer.phase.interpolate({ inputRange: [0, 1], outputRange: [0, layer.dy * scale * windStrength] }) },
            { scale: layer.phase.interpolate({ inputRange: [0, 1], outputRange: [1, layer.zoom] }) },
          ],
        }}>
          <Image accessible={false} source={mist.source} contentFit="fill" style={StyleSheet.absoluteFill} />
        </Animated.View>
      ))}
    </>
  );
}

export function HomeGrass({ layout, wind }: { layout: Layout; wind: Wind }) {
  const { pictureLeft, pictureTop, scale } = layout;
  const { grass, tufts } = sceneAssets.home.atmosphere;

  return (
    <>
      {tufts.map((tuft, index) => {
        const width = tuft.width * scale;
        const height = width * grass.height / grass.width;
        const rootX = tuft.direction === 1 ? grass.rootX : 1 - grass.rootX;
        const bend = wind.interpolate({
          inputRange: [0, 0.13 * (index % 3) + 0.12, 1],
          outputRange: ['0deg', '0deg', `-${(57 + (index % 3) * 3) * windStrength}deg`],
        });
        return (
          <Animated.View key={tuft.x} style={{
            position: 'absolute',
            left: pictureLeft + tuft.x * scale - width * rootX,
            top: pictureTop + tuft.y * scale - height * grass.rootY,
            width, height,
            opacity: tuft.opacity,
            transformOrigin: `50% ${grass.rootY * 100}%`,
            // Skew displaces tips more than roots, unlike rotating a rigid card.
            transform: [{ skewX: bend }],
          }}>
            <Image accessible={false} source={grass.source} contentFit="contain"
              style={[StyleSheet.absoluteFill, { transform: [{ scaleX: tuft.direction }] }]} />
          </Animated.View>
        );
      })}
    </>
  );
}
