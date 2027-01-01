import { StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { VideoPlayer, VideoView } from 'expo-video';
import type { Placed } from '../../../shared/edit';
import { EdgeEffects, frameFx } from '../../../shared/effects';
import { usePlayerTime } from '../captions/usePlayerTime';
import type { EditClock } from './useEditClock';

// Preview twin of the picture effects in backend/renderer/Root.tsx.
type Props = { clock: EditClock; clips: Placed[]; effects: EdgeEffects; width: number; height: number };

export function FxVideo({ player, clock, clips, effects, width, height }: Props & { player: VideoPlayer }) {
  const fx = frameFx(clips, effects, usePlayerTime(clock));
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View
        style={[StyleSheet.absoluteFill, {
          transform: [{ translateX: fx.x * width }, { translateY: fx.y * height }, { rotate: `${fx.rotate}deg` }, { scale: fx.scale }],
        }]}
      >
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} allowsVideoFrameAnalysis={false} />
      </View>
      {fx.blur > 0.02 && <BlurView intensity={fx.blur * 45} tint="default" style={StyleSheet.absoluteFill} />}
      {fx.white > 0 && <View style={[StyleSheet.absoluteFill, { backgroundColor: '#fff', opacity: fx.white }]} />}
    </View>
  );
}

// Fading to black covers the captions too, so it is drawn last.
export function FxBlack({ clock, clips, effects }: Omit<Props, 'width' | 'height'>) {
  const { black } = frameFx(clips, effects, usePlayerTime(clock));
  return black > 0 ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: black }]} /> : null;
}
