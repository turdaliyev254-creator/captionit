import { useEffect, useState } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { createVideoPlayer, type VideoThumbnail } from 'expo-video';

export function SceneThumb({ uri, style }: { uri: string; style: StyleProp<ViewStyle> }) {
  const [thumb, setThumb] = useState<VideoThumbnail | null>(null);
  useEffect(() => {
    let cancelled = false;
    let started = false;
    const player = createVideoPlayer(uri);
    // Asked before the video is loaded, iOS answers with an empty list instead of an error.
    const load = () => {
      if (started || cancelled || player.status !== 'readyToPlay') return;
      started = true;
      player
        .generateThumbnailsAsync([0.5], { maxHeight: 480 })
        .then(([t]) => !cancelled && t && setThumb(t))
        .catch(() => {})
        .finally(release);
    };
    const sub = player.addListener('statusChange', load);
    let released = false;
    // One player per scene would stay in memory otherwise.
    function release() {
      if (released) return;
      released = true;
      sub.remove();
      player.release();
    }
    load();
    return () => {
      cancelled = true;
      if (!started) release();
    };
  }, [uri]);
  return <View style={style}>{thumb && <Image source={thumb} style={StyleSheet.absoluteFill} contentFit="cover" />}</View>;
}
