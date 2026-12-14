import { cloudNative } from './cloudExperience';
import { Platform } from 'react-native';
// V1 copies from design/assets/batch-1-v1/Aha-Art/02-source.
// Original locations are listed by ID in the Batch 1 runtime manifest.
const sceneCanvas = { width: 941, height: 1672 };

export const layeredScenePreview = (__DEV__ || cloudNative || (Platform.OS === 'web' && process.env.EXPO_PUBLIC_AHA_PORTFOLIO === '1')) && (cloudNative || process.env.EXPO_PUBLIC_AHA_SCENE === 'layered');

export const sceneAssets = {
  home: {
    // Draw order: environment, explorer, then the existing Home controls.
    background: {
      id: 'ARC-SRC-001', version: 'V1', ...sceneCanvas,
      source: require('./assets/aha/environment/arcturus-home-background-v1.png'),
    },
    clouds: {
      cleanBackground: {
        id: 'ARC-SRC-009', version: 'V1',
        source: require('./assets/aha/environment/arcturus-home-cloud-clean-background-v1.png'),
      },
      layer: {
        id: 'ARC-SRC-005', version: 'V1',
        source: require('./assets/aha/environment/arcturus-clouds-v1.png'),
      },
      travel: 80,
      leftTravel: 230,
    },
    living: {
      topFraction: 733 / 1672,
      natural: Platform.OS === 'web'
        ? require('./assets/aha/environment/arcturus-living-natural.webp')
        : require('./assets/aha/environment/arcturus-living-natural-native.webp'),
      strong: Platform.OS === 'web'
        ? require('./assets/aha/environment/arcturus-living-strong.webp')
        : require('./assets/aha/environment/arcturus-living-strong-native.webp'),
    },
    grassPilot: {
      source: require('./assets/aha/environment/env-qa-002-grass-wind.webp'),
      x: 160, y: 1190, width: 261, height: 118,
    },
    atmosphere: {
      mist: {
        id: 'ARC-SRC-010', version: 'V1',
        source: require('./assets/aha/environment/arcturus-atmospheric-mist-v1-runtime.png'),
      },
      grass: {
        id: 'ARC-SRC-011', version: 'V1', width: 350, height: 286,
        // Main roots sit approximately at (0.49, 0.98) in the cropped copy.
        rootX: 0.49, rootY: 0.98,
        source: require('./assets/aha/environment/arcturus-foreground-grass-v1-runtime.png'),
      },
      tufts: [
        { x: 315, y: 1292, width: 52, opacity: 0.83, direction: 1 },
        { x: 365, y: 1303, width: 63, opacity: 0.88, direction: -1 },
        { x: 420, y: 1316, width: 51, opacity: 0.83, direction: 1 },
        { x: 175, y: 1430, width: 79, opacity: 0.77, direction: 1 },
        { x: 456, y: 1445, width: 64, opacity: 0.75, direction: -1 },
        { x: 721, y: 1506, width: 100, opacity: 0.81, direction: 1 },
      ],
    },
    explorerV2: {
      id: 'ALU-SRC-012', version: 'V2', width: 166, height: 503,
      source: require('./assets/aha/character/alu-fullbody-explorer-v2.png'),
      scale: 0.65,
      foot: { x: 93, y: 497 },
    },
    character: {
      id: 'ALU-SRC-012', version: 'V1', width: 1024, height: 1536,
      source: require('./assets/aha/character/alu-fullbody-explorer-v1.png'),
      scale: 0.24,
      foot: { x: 525, y: 1490 },
      rock: { x: 269, y: 1286 },
      head: { x: 536, y: 178 },
    },
  },
  interaction: {
    // Draw order: environment, portrait, then navigation and conversation.
    background: {
      id: 'ARC-SRC-002', version: 'V1', ...sceneCanvas,
      source: require('./assets/aha/environment/arcturus-interaction-background-v1.png'),
      position: 'top right',
    },
    character: {
      id: 'ALU-SRC-002', version: 'V1', width: 1199, height: 1312,
      // Derived from ALU-SRC-002 V1. Alpha eases to zero across rows 1040–1311.
      source: require('./assets/aha/character/alu-neutral-portrait-master-v1-hem-fade.png'),
      closedEyes: {
        id: 'ALU-SRC-013', version: 'V1',
        // Eye-only composite on the approved neutral runtime canvas.
        source: require('./assets/aha/character/alu-portrait-eyes-closed-v1.png'),
      },
      thinking: {
        id: 'ALU-SRC-010', version: 'V2',
        // Color-calibrated from V1. Same canvas, placement and existing runtime hem fade.
        source: require('./assets/aha/character/alu-portrait-thinking-v2-hem-fade.png'),
        offsetX: 15,
      },
      widthFraction: 0.67,
      maxHeightFraction: 0.28,
      topOffset: -14,
      messageOverlap: 20,
    },
  },
} as const;

export function homeSceneLayout(width: number, height: number) {
  const { background, character: fallback, explorerV2 } = sceneAssets.home;
  const character = process.env.EXPO_PUBLIC_AHA_EXPLORER === 'v1' ? fallback : explorerV2;
  const scale = Math.max(width / background.width, height / background.height);
  const pictureLeft = (width - background.width * scale) / 2;
  const pictureTop = (height - background.height * scale) / 2;
  const characterScale = character.scale * scale;
  const left = pictureLeft + fallback.rock.x * scale - character.foot.x * characterScale;
  const top = pictureTop + fallback.rock.y * scale - character.foot.y * characterScale;

  return {
    pictureLeft,
    pictureTop,
    scale,
    characterSource: character.source,
    characterFrame: { left, top, width: character.width * characterScale, height: character.height * characterScale },
    headX: pictureLeft + (fallback.rock.x + (fallback.head.x - fallback.foot.x) * fallback.scale) * scale,
    headY: pictureTop + (fallback.rock.y + (fallback.head.y - fallback.foot.y) * fallback.scale) * scale,
  };
}
