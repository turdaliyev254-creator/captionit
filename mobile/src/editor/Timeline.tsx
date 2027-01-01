import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, LayoutChangeEvent, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import type { VideoPlayer, VideoThumbnail } from 'expo-video';
import type { Phrase } from '../../../shared/captions';
import { editLength, MIN_CLIP, Placed } from '../../../shared/edit';
import type { Overlay } from '../../../shared/overlays';
import { colors } from '../theme';
import type { EditClock } from './useEditClock';

const PX_PER_SEC = 56;
const THUMB_W = 40;
const MAX_THUMBS = 80;
const HANDLE = 20;

type Props = {
  player: VideoPlayer;
  clock: EditClock;
  duration: number; // of the recording
  clips: Placed[];
  phrases: Phrase[]; // like the overlays, on the finished video's timeline
  overlays: Overlay[];
  selectedClip: string | null;
  selectedOverlay: string | null;
  onSelectClip: (id: string | null) => void;
  onResizeClip: (id: string, edge: 'start' | 'end', t: number) => void;
  onSelectCut: (id: string) => void;
  onSelectOverlay: (id: string) => void;
  onSelectPhrase: (id: string) => void;
};

// Captions-style timeline: the playhead stays in the middle and the tracks slide under it.
// It is NOT a ScrollView on purpose: scrolling a ScrollView every frame during playback makes
// React Native cancel touches everywhere else. The tracks are moved with a transform instead,
// and a horizontal drag scrubs the video.
export function Timeline(p: Props) {
  const { player, clock, duration, clips, phrases, overlays, selectedClip, selectedOverlay } = p;
  const [viewW, setViewW] = useState(0);
  const offset = useRef(new Animated.Value(0)).current; // = -time * PX_PER_SEC
  const dragging = useRef(false);
  const length = editLength(clips);
  const contentW = Math.max(1, length * PX_PER_SEC);

  // Pictures at even steps through the recording; every clip shows the ones nearest to it, so
  // changing the cuts needs no new ones.
  const [thumbs, setThumbs] = useState<VideoThumbnail[]>([]);
  const step = Math.max(THUMB_W / PX_PER_SEC, duration / MAX_THUMBS);
  useEffect(() => {
    if (!duration) return;
    // Taken mid-step: a moment before the first or after the last frame would fail the whole batch.
    const times = Array.from({ length: Math.ceil(duration / step) }, (_, i) => (i + 0.5) * step).filter((t) => t < duration - 0.1);
    let cancelled = false;
    let done = false;
    // Nothing comes back until the video is open.
    const load = () =>
      player.generateThumbnailsAsync(times, { maxHeight: 96 }).then((t) => {
        if (cancelled || done || !t.length) return;
        done = true;
        setThumbs(t);
      }).catch(() => {});
    const sub = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay' && !done) load();
    });
    if (player.status === 'readyToPlay') load();
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [player, duration, step]);

  // Follow playback without re-rendering.
  useEffect(() => {
    let raf = 0;
    let last = -1;
    const tick = () => {
      const t = clock.currentTime;
      if (!dragging.current && t !== last) {
        last = t;
        offset.setValue(-t * PX_PER_SEC);
      }
      if (dragging.current) last = -1;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [clock, offset]);

  const live = useRef({ length });
  live.current = { length };
  const pan = useMemo(() => {
    let startT = 0;
    return PanResponder.create({
      // Let taps reach the blocks; claim the gesture only once it's clearly a horizontal drag.
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderGrant: () => {
        dragging.current = true;
        startT = clock.currentTime;
        clock.pause();
      },
      onPanResponderMove: (_, g) => {
        const t = Math.min(live.current.length, Math.max(0, startT - g.dx / PX_PER_SEC));
        offset.setValue(-t * PX_PER_SEC);
        clock.currentTime = t;
      },
      onPanResponderRelease: () => (dragging.current = false),
      onPanResponderTerminate: () => (dragging.current = false),
    });
  }, [clock, offset]);

  const side = viewW / 2;
  return (
    <View style={s.wrap} onLayout={(e: LayoutChangeEvent) => setViewW(e.nativeEvent.layout.width)} {...pan.panHandlers}>
      {viewW > 0 && (
        <Animated.View style={{ position: 'absolute', left: side, top: 4, width: contentW, transform: [{ translateX: offset }] }}>
          {/* Clips */}
          <View style={s.strip}>
            {clips.map((c, i) => (
              <ClipBlock
                key={c.id}
                clip={c}
                min={clips[i - 1]?.end ?? 0}
                max={clips[i + 1]?.start ?? duration}
                selected={c.id === selectedClip}
                thumbs={thumbs}
                step={step}
                onSelect={() => p.onSelectClip(c.id === selectedClip ? null : c.id)}
                onDrag={(t) => {
                  dragging.current = true;
                  clock.pause();
                  player.currentTime = t; // shows the very frame the cut lands on
                }}
                onDrop={(edge, t) => {
                  dragging.current = false;
                  if (t !== null) p.onResizeClip(c.id, edge, t);
                }}
              />
            ))}
            {!selectedClip && clips.slice(1).map((c) => (
              <Pressable key={c.id} hitSlop={{ top: 8, bottom: 2, left: 3, right: 3 }} onPress={() => p.onSelectCut(c.id)} style={[s.cut, { left: c.at * PX_PER_SEC - 11 }]} accessibilityLabel="Ulanish effekti">
                <Ionicons name={c.transition && c.transition !== 'none' ? 'sparkles' : 'add'} size={13} color="#1A1026" />
              </Pressable>
            ))}
          </View>

          {/* Captions track */}
          <View style={s.track}>
            {phrases.map((ph) => (
              <Pressable
                key={ph.id}
                onPress={() => p.onSelectPhrase(ph.id)}
                style={[s.block, { left: ph.start * PX_PER_SEC, width: Math.max(8, (ph.end - ph.start) * PX_PER_SEC - 2) }]}
              >
                <LinearGradient colors={['#8B5CFF', '#C24DDB']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
                <Text numberOfLines={1} style={s.blockText}>{ph.words.map((w) => w.word).join(' ')}</Text>
              </Pressable>
            ))}
          </View>

          {/* Overlays track */}
          <View style={s.track}>
            {overlays.map((o) => (
              <Pressable
                key={o.id}
                onPress={() => p.onSelectOverlay(o.id)}
                style={[
                  s.block,
                  selectedOverlay === o.id && s.overlayBlockActive,
                  { left: o.start * PX_PER_SEC, width: Math.max(8, (o.end - o.start) * PX_PER_SEC - 2) },
                ]}
              >
                <LinearGradient colors={['#FF8A3D', '#FF3D9A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
                <Text numberOfLines={1} style={s.blockText}>
                  {o.type === 'image' ? '🖼 Rasm' : '🎬 Video'}
                </Text>
              </Pressable>
            ))}
          </View>
        </Animated.View>
      )}
      <View pointerEvents="none" style={[s.playhead, { left: side - 1 }]} />
      <View pointerEvents="none" style={[s.knob, { left: side - 6 }]} />
    </View>
  );
}

type Edge = 'start' | 'end';
type BlockProps = {
  clip: Placed;
  min: number; // how far the edges can open
  max: number;
  selected: boolean;
  thumbs: VideoThumbnail[];
  step: number;
  onSelect: () => void;
  onDrag: (t: number) => void;
  onDrop: (edge: Edge, t: number | null) => void;
};

function ClipBlock(props: BlockProps) {
  const { clip, selected, thumbs, step, onSelect } = props;
  // While an edge is held the clip only changes here; the edit is made once, on release.
  const [draft, setDraft] = useState<{ edge: Edge; t: number } | null>(null);
  const start = draft?.edge === 'start' ? draft.t : clip.start;
  const end = draft?.edge === 'end' ? draft.t : clip.end;
  const width = (end - start) * PX_PER_SEC;

  const live = useRef(props);
  live.current = props;
  const handles = useMemo(() => {
    const make = (edge: Edge) => {
      let t = 0;
      const finish = (commit: boolean) => {
        setDraft(null);
        live.current.onDrop(edge, commit ? t : null);
      };
      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false, // the timeline must not take over and scrub
        onPanResponderGrant: () => {
          t = live.current.clip[edge];
        },
        onPanResponderMove: (_, g) => {
          const { clip, min, max, onDrag } = live.current;
          const to = clip[edge] + g.dx / PX_PER_SEC;
          t = edge === 'start' ? Math.max(min, Math.min(to, clip.end - MIN_CLIP)) : Math.min(max, Math.max(to, clip.start + MIN_CLIP));
          setDraft({ edge, t });
          onDrag(Math.max(0, edge === 'end' ? t - 0.04 : t));
        },
        onPanResponderRelease: (_, g) => finish(Math.abs(g.dx) > 2),
        onPanResponderTerminate: () => finish(false),
      });
    };
    return { start: make('start'), end: make('end') };
  }, []);

  const tiles = Math.ceil(width / THUMB_W);
  return (
    <View style={[s.clip, { left: (clip.at + start - clip.start) * PX_PER_SEC, width }, selected && { zIndex: 2 }]}>
      <Pressable onPress={onSelect} style={s.clipBody} accessibilityLabel="Bo‘lak">
        {thumbs.length > 0 && Array.from({ length: tiles }, (_, i) => (
          <Image
            key={i}
            source={thumbs[Math.min(thumbs.length - 1, Math.floor((start + (i * THUMB_W) / PX_PER_SEC) / step))]}
            style={{ width: THUMB_W, height: '100%' }}
            contentFit="cover"
          />
        ))}
        {clip.zoom && clip.zoom !== 'none' && (
          <View style={s.badge}>
            <Ionicons name="search" size={10} color="#fff" />
          </View>
        )}
      </Pressable>
      {selected && (
        <>
          <View pointerEvents="none" style={s.frame} />
          <View {...handles.start.panHandlers} hitSlop={10} style={[s.handle, { left: -HANDLE + 4 }]} accessibilityLabel="Boshini surish">
            <View style={s.grip} />
          </View>
          <View {...handles.end.panHandlers} hitSlop={10} style={[s.handle, { right: -HANDLE + 4 }]} accessibilityLabel="Oxirini surish">
            <View style={s.grip} />
          </View>
          {draft && <Text style={s.length}>{(end - start).toFixed(1)} s</Text>}
        </>
      )}
    </View>
  );
}

const YELLOW = '#FFD60A';
const s = StyleSheet.create({
  wrap: { height: 108, overflow: 'hidden' },
  strip: { height: 48 },
  clip: { position: 'absolute', top: 0, height: 48, paddingHorizontal: 1 },
  clipBody: { flex: 1, flexDirection: 'row', borderRadius: 9, overflow: 'hidden', backgroundColor: colors.surfaceHigh },
  badge: { position: 'absolute', left: 4, bottom: 4, width: 18, height: 18, borderRadius: 9, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  frame: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderWidth: 2.5, borderColor: YELLOW, borderRadius: 9 },
  handle: { position: 'absolute', top: 0, bottom: 0, width: HANDLE, borderRadius: 7, backgroundColor: YELLOW, alignItems: 'center', justifyContent: 'center' },
  grip: { width: 3, height: 18, borderRadius: 2, backgroundColor: 'rgba(0,0,0,0.55)' },
  length: {
    position: 'absolute', alignSelf: 'center', top: 14, color: '#fff', fontWeight: '800', fontSize: 12, backgroundColor: 'rgba(0,0,0,0.7)',
    paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, overflow: 'hidden', fontVariant: ['tabular-nums'],
  },
  cut: { position: 'absolute', top: 13, width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', zIndex: 3 },
  track: { height: 22, marginTop: 5 },
  block: { position: 'absolute', top: 0, bottom: 0, borderRadius: 7, paddingHorizontal: 7, justifyContent: 'center', overflow: 'hidden' },
  overlayBlockActive: { borderWidth: 2, borderColor: '#fff' },
  blockText: { color: colors.text, fontSize: 11, fontWeight: '600' },
  playhead: {
    position: 'absolute', top: 2, bottom: 2, width: 2, borderRadius: 1, backgroundColor: '#fff',
    shadowColor: '#fff', shadowOpacity: 0.8, shadowRadius: 4, shadowOffset: { width: 0, height: 0 },
  },
  knob: { position: 'absolute', top: 0, width: 12, height: 12, borderRadius: 6, backgroundColor: '#fff' },
});
