import { Dispatch, SetStateAction, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, KeyboardAvoidingView, LayoutChangeEvent, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { useEvent } from 'expo';
import { useVideoPlayer } from 'expo-video';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { BRAND_GRADIENT } from '../ui/Gradient';
import {
  CaptionStyle, newId, Phrase, resolveStyle, setPhraseText, StyleOverrides,
} from '../../../shared/captions';
import {
  Clip, editLength, itemsToEdit, PaceId, phrasesToEdit, placeClips, resizeClip, splitClip, toSource,
} from '../../../shared/edit';
import type { EdgeEffects, EffectId } from '../../../shared/effects';
import { DEFAULT_MUSIC_VOLUME, type Music } from '../../../shared/music';
import type { Overlay } from '../../../shared/overlays';
import type { Template } from '../../../shared/templates';
import { DEFAULT_TRANSITION, transitionTimes, TransitionSettings } from '../../../shared/transitions';
import { getStyle } from '../../../shared/styles';
import { isUzbek, toNewUzbekLatin } from '../../../shared/alphabet';
import { addTrack, Job, uploadAsset, type Track } from '../api';
import { CaptionOverlay } from '../captions/CaptionOverlay';
import { usePlayerTime } from '../captions/usePlayerTime';
import { AddPanel } from '../editor/AddPanel';
import { AnimationPanel } from '../editor/AnimationPanel';
import { ColorPanel } from '../editor/ColorPanel';
import { EffectsPanel, EffectTarget } from '../editor/EffectsPanel';
import { FontPanel } from '../editor/FontPanel';
import { FxBlack, FxVideo } from '../editor/FxLayers';
import { GlassPreview } from '../editor/GlassPreview';
import { autoClips, phraseToSource } from '../editor/montage';
import { MontagePanel } from '../editor/MontagePanel';
import { MusicLibrary } from '../editor/MusicLibrary';
import { MusicPanel } from '../editor/MusicPanel';
import { OverlaysLayer } from '../editor/OverlaysLayer';
import { StylePanel } from '../editor/StylePanel';
import { TemplatePanel } from '../editor/TemplatePanel';
import { TextPanel } from '../editor/TextPanel';
import { TransitionPanel } from '../editor/TransitionPanel';
import { Timeline } from '../editor/Timeline';
import { EditClock, useEditClock } from '../editor/useEditClock';
import { useMusic } from '../editor/useMusic';
import { colors } from '../theme';

export type EditorSession = {
  phrases: Phrase[]; // like clips and overlays, in source time
  styleId: string;
  overrides: StyleOverrides;
  clips: Clip[];
  effects: EdgeEffects;
  templateId: string | null; // null once its montage was changed by hand
  pace: PaceId | 'off' | null;
  overlays: Overlay[];
  music: Music | null;
  transition?: TransitionSettings;
};

type Tab = 'template' | 'montage' | 'effects' | 'music' | 'style' | 'text' | 'font' | 'color' | 'animation' | 'add';
const TABS: { id: Tab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'template', label: 'Shablon', icon: 'albums-outline' },
  { id: 'montage', label: 'Montaj', icon: 'cut-outline' },
  { id: 'effects', label: 'Effekt', icon: 'sparkles-outline' },
  { id: 'music', label: 'Musiqa', icon: 'musical-notes-outline' },
  { id: 'style', label: 'Stil', icon: 'color-palette-outline' },
  { id: 'text', label: 'Matn', icon: 'text-outline' },
  { id: 'add', label: "Qo'shish", icon: 'add-circle-outline' },
  { id: 'font', label: 'Shrift', icon: 'text' },
  { id: 'color', label: 'Rang', icon: 'color-fill-outline' },
  { id: 'animation', label: 'Animatsiya', icon: 'pulse-outline' },
];

type Props = {
  job: Job;
  videoUri: string;
  session: EditorSession;
  setSession: Dispatch<SetStateAction<EditorSession | null>>;
  onExport: () => void;
  onBack: () => void;
};

const fmt = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function EditorScreen({ job, videoUri, session, setSession, onExport, onBack }: Props) {
  const [tab, setTab] = useState<Tab>('montage');
  const [selectedClip, setSelectedClip] = useState<string | null>(null);
  const [target, setTarget] = useState<EffectTarget>('intro');
  const [history, setHistory] = useState<Pick<EditorSession, 'clips' | 'pace' | 'templateId'>[]>([]);
  const [selectedOverlay, setSelectedOverlay] = useState<string | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const { styleId, overrides, effects } = session;
  const placed = useMemo(() => placeClips(session.clips, job.fps), [session.clips, job.fps]);
  // Everything on screen is shown on the finished video's timeline, exactly as the export gets it.
  const phrases = useMemo(() => phrasesToEdit(session.phrases, placed), [session.phrases, placed]);
  const overlays = useMemo(() => itemsToEdit(session.overlays, placed), [session.overlays, placed]);
  const length = editLength(placed);
  const transition = session.transition ?? DEFAULT_TRANSITION;
  // Uzbek captions use the new Latin alphabet; text typed with o‘ / sh etc. is converted too.
  const uzbek = isUzbek(job.detectedLanguage) || isUzbek(job.language);
  const style = useMemo(() => resolveStyle(getStyle(styleId), overrides), [styleId, overrides]);
  const sweeps = useMemo(
    () => transitionTimes(phrases, transition.mode, length),
    [phrases, length, transition.mode],
  );

  const player = useVideoPlayer(videoUri, (p) => {
    p.loop = true;
    p.currentTime = session.clips[0]?.start ?? 0;
    p.play();
  });
  const clock = useEditClock(player, placed);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const musicPlayer = useMusic(clock, session.music, length);
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const duration = job.duration ?? player.duration ?? 0;

  // Functional updates, so async callbacks (uploads, gestures) never overwrite newer edits.
  const update = (patch: Partial<EditorSession> | ((s: EditorSession) => Partial<EditorSession>)) =>
    setSession((s) => (s ? { ...s, ...(typeof patch === 'function' ? patch(s) : patch) } : s));
  const override = (patch: StyleOverrides) => update((s) => ({ overrides: { ...s.overrides, ...patch } }));
  const updateOverlay = (id: string, patch: Partial<Overlay>) =>
    update((s) => ({ overlays: s.overlays.map((o) => (o.id === id ? { ...o, ...patch } : o)) }));
  // Times picked in the editor are edit times; overlays are stored in source time.
  const changeOverlay = (id: string, patch: Partial<Overlay>) =>
    updateOverlay(id, {
      ...patch,
      ...(patch.start !== undefined ? { start: toSource(placed, patch.start) } : {}),
      ...(patch.end !== undefined ? { end: toSource(placed, patch.end) } : {}),
    });

  // ---------- montage ----------

  function setClips(clips: Clip[], patch: Partial<EditorSession> = { pace: null, templateId: null }) {
    if (clips === session.clips) return;
    setHistory((h) => [...h.slice(-29), { clips: session.clips, pace: session.pace, templateId: session.templateId }]);
    update({ clips, ...patch });
  }
  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setSelectedClip(null);
    update(last);
  }
  function applyPace(pace: PaceId | 'off') {
    // Same zooms and cut effect as now, whatever they came from.
    const transition = (session.clips.find((c) => c.transition && c.transition !== 'none')?.transition ?? 'none') as EffectId;
    setSelectedClip(null);
    setClips(autoClips(job, pace, { zooms: session.clips.some((c) => c.zoom === 'punch'), transition }), { pace });
    player.pause();
  }
  function applyTemplate(t: Template) {
    setSelectedClip(null);
    setClips(autoClips(job, t.pace, t), {
      pace: t.pace, templateId: t.id, styleId: t.styleId, overrides: {}, effects: { intro: t.intro, outro: t.outro },
    });
    clock.currentTime = 0;
    player.play();
  }
  function resize(id: string, edge: 'start' | 'end', t: number) {
    const clips = resizeClip(session.clips, id, edge, t, duration);
    setClips(clips);
    const clip = clips.find((c) => c.id === id);
    if (clip) player.currentTime = edge === 'start' ? clip.start + 0.01 : Math.max(clip.start, clip.end - 0.05);
  }
  function split() {
    const clips = splitClip(session.clips, toSource(placed, clock.currentTime));
    if (clips.length === session.clips.length) return Alert.alert('Bu yerdan bo‘lib bo‘lmaydi', 'Oq chiziqni bo‘lakning o‘rtasiga suring.');
    setSelectedClip(null);
    setClips(clips);
  }
  function removeClip(id: string) {
    const at = placed.find((c) => c.id === id)?.at ?? 0;
    player.pause();
    player.currentTime = toSource(placed.filter((c) => c.id !== id), at);
    setSelectedClip(null);
    setClips(session.clips.filter((c) => c.id !== id));
  }

  // ---------- effects ----------

  // The chosen cut may be gone after a change of the montage.
  const shownTarget = target === 'intro' || target === 'outro' || (placed.length > 1 && (target === 'all' || placed.slice(1).some((c) => c.id === target))) ? target : 'intro';
  const cutEffects = new Set(placed.slice(1).map((c) => c.transition ?? 'none'));
  const effectValue = shownTarget === 'intro' ? effects.intro ?? 'none' : shownTarget === 'outro' ? effects.outro ?? 'none'
    : shownTarget === 'all' ? (cutEffects.size === 1 ? [...cutEffects][0] : null) : placed.find((c) => c.id === shownTarget)?.transition ?? 'none';

  // Plays the moment of the effect, so the choice is seen at once.
  function showEffect(t: EffectTarget) {
    const at = t === 'intro' ? 0 : t === 'outro' ? length - 1.3 : (t === 'all' ? placed[1]?.at ?? 0 : placed.find((c) => c.id === t)?.at ?? 0) - 0.7;
    clock.currentTime = Math.max(0, at);
    player.play();
  }
  function pickEffect(id: EffectId) {
    const t = shownTarget;
    if (t === 'intro' || t === 'outro') update((s) => ({ effects: { ...s.effects, [t]: id } }));
    else update((s) => ({ clips: s.clips.map((c, i) => (i > 0 && (t === 'all' || c.id === t) ? { ...c, transition: id } : c)) }));
    showEffect(t);
  }

  // Fit the video frame inside the preview area.
  const aspect = (job.width ?? 9) / (job.height ?? 16);
  const frame = box.w / box.h > aspect ? { w: box.h * aspect, h: box.h } : { w: box.w, h: box.w / aspect };

  // Tap toggles playback; vertical drag moves the captions.
  const drag = useRef({ startY: 0 });
  const live = useRef({ style, frame, isPlaying, override });
  live.current = { style, frame, isPlaying, override };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          drag.current.startY = live.current.style.y;
          setSelectedOverlay(null);
        },
        onPanResponderMove: (_, g) => {
          if (Math.abs(g.dy) < 6) return;
          const y = drag.current.startY + g.dy / live.current.frame.h;
          live.current.override({ y: Math.min(0.92, Math.max(0.08, y)) });
        },
        onPanResponderRelease: (_, g) => {
          if (Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6) (live.current.isPlaying ? player.pause() : player.play());
        },
      }),
    [player],
  );

  function addPhrase() {
    const t = clock.currentTime;
    const clip = placed.find((c) => t < c.at + c.end - c.start) ?? placed[placed.length - 1];
    const next = phrases.find((p) => p.start > t);
    // A caption stays within its clip.
    const end = Math.min(t + 1.5, next ? Math.max(next.start, t + 0.3) : t + 1.5, clip.at + clip.end - clip.start);
    const start = Math.max(clip.at, Math.min(t, end - 0.3));
    const phrase = phraseToSource({ id: newId(), start, end, words: [{ word: 'Matn', start, end }] }, placed);
    update((s) => ({ phrases: [...s.phrases, phrase].sort((a, b) => a.start - b.start) }));
    player.pause();
  }

  function selectOverlay(id: string) {
    setSelectedOverlay(id);
    setTab('add');
  }

  function addOverlay(o: Omit<Overlay, 'id' | 'start' | 'end' | 'x' | 'y' | 'rotation' | 'animation'> & { length: number }) {
    const videoLength = editLength(placed);
    const { length, ...rest } = o;
    // Near the end of the video, start earlier so the element still gets its full length.
    const start = Math.max(0, Math.min(clock.currentTime, videoLength - length));
    const overlay: Overlay = {
      ...rest, id: newId(), start: toSource(placed, start), end: toSource(placed, Math.min(start + length, videoLength)), x: 0.5, y: 0.35, rotation: 0, animation: 'pop',
    };
    update((s) => ({ overlays: [...s.overlays, overlay] }));
    setSelectedOverlay(overlay.id);
    return overlay.id;
  }

  async function addMedia(kind: 'image' | 'video') {
    player.pause();
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: [kind === 'image' ? 'images' : 'videos'],
      quality: 0.9,
      videoExportPreset: ImagePicker.VideoExportPreset.H264_1280x720,
      // iOS photos are HEIC; "Compatible" hands us a JPEG the export renderer (Chrome) can draw.
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    const a = res.assets?.[0];
    if (res.canceled || !a) return;
    const id = addOverlay({
      type: kind,
      uri: a.uri,
      aspect: a.width && a.height ? a.width / a.height : 1,
      width: 0.55,
      length: kind === 'video' && a.duration ? a.duration / 1000 : 3,
    });
    try {
      const src = await uploadAsset(job.id, a.uri, a.mimeType);
      updateOverlay(id, { src });
    } catch (e: any) {
      Alert.alert("Media yuklanmadi", e?.message ?? String(e));
      update((s) => ({ overlays: s.overlays.filter((o) => o.id !== id) }));
    }
  }

  // Throws when the song can't be added; the library shows why and stays open.
  async function pickTrack(t: Track) {
    const { src, start } = await addTrack(job.id, t.id);
    update((s) => ({ music: { name: t.title, src, volume: s.music?.volume ?? DEFAULT_MUSIC_VOLUME, start } }));
    setLibraryOpen(false);
    clock.currentTime = 0;
    player.play();
  }

  async function pickMusic() {
    setLibraryOpen(false);
    player.pause();
    const res = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true });
    const a = res.assets?.[0];
    if (res.canceled || !a) return;
    const mine = (m: Music | null) => m?.uri === a.uri; // another song may have been picked meanwhile
    update((s) => ({ music: { name: a.name.replace(/\.[^.]+$/, ''), uri: a.uri, volume: s.music?.volume ?? DEFAULT_MUSIC_VOLUME, start: 0 } }));
    try {
      const src = await uploadAsset(job.id, a.uri, a.mimeType);
      update((s) => ({ music: s.music && mine(s.music) ? { ...s.music, src } : s.music }));
    } catch (e: any) {
      Alert.alert('Musiqa yuklanmadi', e?.message ?? String(e));
      update((s) => ({ music: mine(s.music) ? null : s.music }));
    }
  }

  const selected = overlays.find((o) => o.id === selectedOverlay) ?? null;

  return (
    <KeyboardAvoidingView style={s.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.topBar}>
        <Pressable onPress={onBack} hitSlop={12} style={s.roundBtn}>
          <Ionicons name="close" size={22} color={colors.text} />
        </Pressable>
        <Text style={s.title}>Tahrirlash</Text>
        <Pressable onPress={() => { player.pause(); onExport(); }} style={({ pressed }) => [s.exportWrap, pressed && { opacity: 0.85 }]}>
          <LinearGradient colors={BRAND_GRADIENT} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={s.exportBtn}>
            <Ionicons name="arrow-up-circle" size={18} color="#fff" />
            <Text style={s.exportText}>Eksport</Text>
          </LinearGradient>
        </Pressable>
      </View>

      <View style={s.preview} onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {frame.w > 0 && (
          <View style={[s.frameGlow, { width: frame.w, height: frame.h }]}>
          <View style={{ width: frame.w, height: frame.h, borderRadius: 18, overflow: 'hidden' }} {...pan.panHandlers}>
            <FxVideo player={player} clock={clock} clips={placed} effects={effects} width={frame.w} height={frame.h} />
            <OverlaysLayer
              player={clock}
              playing={isPlaying}
              overlays={overlays}
              selectedId={selectedOverlay}
              width={frame.w}
              height={frame.h}
              onSelect={selectOverlay}
              onChange={changeOverlay}
            />
            {sweeps.length > 0 && <LiveGlass player={clock} times={sweeps} width={frame.w} height={frame.h} />}
            <LiveCaptions player={clock} phrases={phrases} style={style} width={frame.w} height={frame.h} />
            <FxBlack clock={clock} clips={placed} effects={effects} />
            {!isPlaying && (
              <View style={s.playOverlay} pointerEvents="none">
                <View style={s.bigPlay}>
                  <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
                  <Ionicons name="play" size={30} color="#fff" style={{ marginLeft: 4 }} />
                </View>
              </View>
            )}
          </View>
          </View>
        )}
      </View>

      <View style={s.transport}>
        <Pressable onPress={() => (isPlaying ? player.pause() : player.play())} style={s.playBtnWrap}>
          <LinearGradient colors={BRAND_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.playBtn}>
            <Ionicons name={isPlaying ? 'pause' : 'play'} size={20} color="#fff" style={isPlaying ? undefined : { marginLeft: 2 }} />
          </LinearGradient>
        </Pressable>
        <TimeLabel player={clock} duration={length} />
      </View>

      <Timeline
        player={player}
        clock={clock}
        duration={duration}
        clips={placed}
        selectedClip={selectedClip}
        onSelectClip={(id) => {
          setSelectedClip(id);
          if (id) setTab('montage');
        }}
        onResizeClip={resize}
        onSelectCut={(id) => {
          setTarget(id);
          setTab('effects');
          showEffect(id);
        }}
        phrases={phrases}
        overlays={overlays}
        selectedOverlay={selectedOverlay}
        onSelectOverlay={selectOverlay}
        onSelectPhrase={(id) => {
          const p = phrases.find((x) => x.id === id);
          if (p) clock.currentTime = p.start + 0.01;
          setTab('text');
        }}
      />

      <View style={s.sheet}>
        <BlurView intensity={50} tint="dark" style={StyleSheet.absoluteFill} />
        <LinearGradient colors={['rgba(255,255,255,0.10)', 'rgba(255,255,255,0.02)']} style={StyleSheet.absoluteFill} />
        <View style={s.handle} />
        {(
          <ScrollView style={s.panel} contentContainerStyle={{ paddingVertical: 14 }} keyboardShouldPersistTaps="handled">
            {tab === 'style' && (
              <StylePanel selected={styleId} onSelect={(id) => update((s) => ({ styleId: id, overrides: s.overrides.y !== undefined ? { y: s.overrides.y } : {} }))} />
            )}
            {tab === 'text' && (
              <TextPanel
                phrases={phrases}
                player={clock}
                onChangeText={(id, text) => {
                  const shown = phrases.find((p) => p.id === id);
                  if (!shown) return;
                  const next = phraseToSource(setPhraseText(shown, text), placed);
                  update((s) => ({ phrases: s.phrases.map((p) => (p.id === id ? next : p)).filter((p) => p.words.length) }));
                }}
                onDelete={(id) => update((s) => ({ phrases: s.phrases.filter((p) => p.id !== id) }))}
                onAdd={addPhrase}
                onSeek={(t) => { clock.currentTime = t; }}
                normalize={uzbek ? toNewUzbekLatin : undefined}
              />
            )}
            {tab === 'add' && (
              <AddPanel
                player={clock}
                selected={selected}
                onAddMedia={addMedia}
                onChange={changeOverlay}
                onDelete={(id) => {
                  update((s) => ({ overlays: s.overlays.filter((o) => o.id !== id) }));
                  setSelectedOverlay(null);
                }}
                onDeselect={() => setSelectedOverlay(null)}
              />
            )}
            {tab === 'font' && (
              <FontPanel
                style={style}
                onFont={(fontFamily) => override({ fontFamily })}
                onSize={(size) => override({ size })}
                onUppercase={(uppercase) => override({ uppercase })}
              />
            )}
            {tab === 'color' && (
              <ColorPanel
                style={style}
                onColor={(color) => override({ color })}
                onHighlightColor={(highlightColor) => override({ highlightColor })}
                onHighlightMode={(highlightMode) => override({ highlightMode })}
              />
            )}
            {tab === 'animation' && <AnimationPanel value={style.animation.type} onPick={(animation) => override({ animation })} />}
            {tab === 'template' && <TemplatePanel selected={session.templateId} onSelect={applyTemplate} />}
            {tab === 'montage' && (
              <MontagePanel
                clip={placed.find((c) => c.id === selectedClip) ?? null}
                index={placed.findIndex((c) => c.id === selectedClip)}
                count={placed.length}
                pace={session.pace}
                before={duration}
                after={length}
                canUndo={history.length > 0}
                onPace={applyPace}
                onResize={(edge, by) => {
                  const clip = session.clips.find((c) => c.id === selectedClip);
                  if (clip) resize(clip.id, edge, clip[edge] + by);
                }}
                onZoom={(zoom) => setClips(session.clips.map((c) => (c.id === selectedClip ? { ...c, zoom } : c)))}
                onSplit={split}
                onDelete={() => selectedClip && removeClip(selectedClip)}
                onUndo={undo}
                onDone={() => setSelectedClip(null)}
              />
            )}
            {tab === 'music' && (
              <MusicPanel
                music={session.music}
                songLength={musicPlayer.duration}
                onLibrary={() => {
                  player.pause();
                  setLibraryOpen(true);
                }}
                onPick={pickMusic}
                onChange={(patch) => {
                  update((s) => ({ music: s.music && { ...s.music, ...patch } }));
                  if (patch.start !== undefined) {
                    clock.currentTime = 0; // hear the new start at once
                    player.play();
                  }
                }}
                onRemove={() => {
                  musicPlayer.pause();
                  update({ music: null });
                }}
              />
            )}
            {tab === 'effects' && (
              <View style={{ gap: 20 }}>
                <EffectsPanel
                  clips={placed}
                  target={shownTarget}
                  value={effectValue}
                  onTarget={(t) => {
                    setTarget(t);
                    showEffect(t);
                  }}
                  onPick={pickEffect}
                />
                <TransitionPanel value={transition} onChange={(t) => update({ transition: t })} />
              </View>
            )}
          </ScrollView>
        )}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.toolbarScroll} contentContainerStyle={s.toolbar}>
          {TABS.map((t) => (
            <Pressable
              key={t.id}
              onPress={() => {
                setTab(t.id);
                if (t.id !== 'montage') setSelectedClip(null);
              }}
              style={s.tool}
            >
              <View style={s.toolIcon}>
                {tab === t.id && (
                  <LinearGradient colors={BRAND_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 12 }]} />
                )}
                <Ionicons name={t.icon} size={20} color={tab === t.id ? '#fff' : colors.muted} />
              </View>
              <Text style={[s.toolText, tab === t.id && { color: colors.text }]}>{t.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
      <MusicLibrary visible={libraryOpen} onPick={pickTrack} onClose={() => setLibraryOpen(false)} />
    </KeyboardAvoidingView>
  );
}

// Only these re-render with playback time; the rest of the editor stays still.
function LiveCaptions({ player, ...rest }: { player: EditClock; phrases: Phrase[]; style: CaptionStyle; width: number; height: number }) {
  const time = usePlayerTime(player);
  return <CaptionOverlay {...rest} time={time} />;
}

function LiveGlass({ player, ...rest }: { player: EditClock; times: number[]; width: number; height: number }) {
  const time = usePlayerTime(player);
  return <GlassPreview {...rest} time={time} />;
}

function TimeLabel({ player, duration }: { player: EditClock; duration: number }) {
  const time = usePlayerTime(player, 250);
  return (
    <Text style={s.time}>
      {fmt(time)} <Text style={{ color: colors.muted }}>/ {fmt(duration)}</Text>
    </Text>
  );
}

const s = StyleSheet.create({
  container: { flex: 1 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 6 },
  roundBtn: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center',
  },
  title: { color: colors.text, fontFamily: 'Outfit_700Bold', fontSize: 17 },
  exportWrap: { borderRadius: 999, shadowColor: '#FF3D9A', shadowOpacity: 0.5, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  exportBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999 },
  exportText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  frameGlow: {
    borderRadius: 18, shadowColor: '#8B5CFF', shadowOpacity: 0.45, shadowRadius: 24, shadowOffset: { width: 0, height: 8 },
  },
  bigPlay: {
    width: 64, height: 64, borderRadius: 32, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)',
  },
  playBtnWrap: { borderRadius: 20, shadowColor: '#FF3D9A', shadowOpacity: 0.4, shadowRadius: 10, shadowOffset: { width: 0, height: 3 } },
  playBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)', marginTop: 8 },
  toolIcon: { width: 40, height: 32, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  preview: { flex: 1, alignItems: 'center', justifyContent: 'center', marginHorizontal: 16 },
  playOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  transport: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 6 },
  time: { color: colors.text, fontVariant: ['tabular-nums'], fontWeight: '600' },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  panel: { height: 210 },
  toolbarScroll: { borderTopWidth: 1, borderColor: colors.border, flexGrow: 0 },
  toolbar: { paddingHorizontal: 8, paddingTop: 6, paddingBottom: 4, gap: 4 },
  tool: { alignItems: 'center', gap: 3, paddingHorizontal: 10, paddingVertical: 4, minWidth: 62 },
  toolText: { color: colors.muted, fontSize: 11, fontWeight: '600' },
});
