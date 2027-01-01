import { useEffect, useRef, useState } from 'react';
import { Alert, Animated, Easing, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { useKeepAwake } from 'expo-keep-awake';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { readingSeconds, SpeedId, SPEEDS } from '../scenes/script';
import { discardFile } from '../scenes/store';
import { colors } from '../theme';
import { GlassButton, GradientButton } from '../ui/Gradient';
import { TopBar } from '../ui/TopBar';

const MAX_SECONDS = 180;
const LINE = 38;
const PROMPT_H = LINE * 6;

type Props = {
  title: string;
  text: string;
  hasNext: boolean;
  speed: SpeedId;
  onSpeed: (speed: SpeedId) => void;
  onSave: (uri: string, seconds: number) => Promise<void>; // keeps the take and moves on
  onBack: () => void;
};

// Teleprompter over the front camera: countdown, record while the text scrolls, then keep or retake.
// Mounted with a key per scene, so every scene starts clean.
export function RecordScreen({ title, text, hasNext, speed, onSpeed, onSave, onBack }: Props) {
  useKeepAwake();
  const [camera, requestCamera] = useCameraPermissions();
  const [mic, requestMic] = useMicrophonePermissions();
  const [ready, setReady] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'countdown' | 'recording'>('idle');
  const [count, setCount] = useState(3);
  const [seconds, setSeconds] = useState(0);
  const [take, setTake] = useState<{ uri: string; seconds: number } | null>(null);
  const cameraRef = useRef<CameraView>(null);
  const mounted = useRef(true);
  const scroll = useRef(new Animated.Value(0)).current;
  const [textH, setTextH] = useState(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (phase !== 'countdown') return;
    if (count === 0) {
      record();
      return;
    }
    const id = setTimeout(() => setCount((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [phase, count]);

  useEffect(() => {
    if (phase !== 'recording') return;
    const started = Date.now();
    const id = setInterval(() => setSeconds((Date.now() - started) / 1000), 200);
    return () => clearInterval(id);
  }, [phase]);

  function start() {
    scroll.setValue(0);
    setSeconds(0);
    setCount(3);
    setPhase('countdown');
  }

  async function record() {
    setPhase('recording');
    // The last line ends up where the first one started, so the eyes stay near the lens.
    Animated.timing(scroll, {
      toValue: -Math.max(0, textH - LINE),
      duration: readingSeconds(text, speed) * 1000,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start();
    const started = Date.now();
    try {
      const video = await cameraRef.current?.recordAsync({
        maxDuration: MAX_SECONDS,
        // H.264 (not HEVC/HDR), so every take has the same colours after joining.
        ...(Platform.OS === 'ios' ? { codec: 'avc1' as const } : {}),
      });
      if (!video) throw new Error('Video yozilmadi, qaytadan urinib ko‘ring.');
      if (mounted.current) setTake({ uri: video.uri, seconds: (Date.now() - started) / 1000 });
      else discardFile(video.uri);
    } catch (e: any) {
      if (mounted.current) Alert.alert('Yozib bo‘lmadi', e?.message ?? String(e));
    } finally {
      scroll.stopAnimation();
      scroll.setValue(0);
      if (mounted.current) setPhase('idle');
    }
  }

  if (!camera || !mic) return <View style={{ flex: 1 }} />;
  if (!camera.granted || !mic.granted) {
    const blocked = (!camera.granted && !camera.canAskAgain) || (!mic.granted && !mic.canAskAgain);
    return (
      <View style={s.padded}>
        <TopBar title={title} onBack={onBack} />
        <View style={s.permission}>
          <Ionicons name="videocam-outline" size={44} color={colors.muted} />
          <Text style={s.permissionTitle}>Kamera va mikrofon kerak</Text>
          <Text style={s.permissionText}>Sahnani ilovaning o‘zida yozish uchun ruxsat bering.</Text>
          <GradientButton
            style={{ alignSelf: 'stretch', marginTop: 8 }}
            title={blocked ? 'Sozlamalarni ochish' : 'Davom etish'}
            onPress={async () => {
              if (blocked) return Linking.openSettings();
              if (!camera.granted && !(await requestCamera()).granted) return;
              if (!mic.granted) await requestMic();
            }}
          />
        </View>
      </View>
    );
  }

  if (take) {
    return (
      <Review
        title={title}
        uri={take.uri}
        saveLabel={hasNext ? 'Saqlash, keyingisi' : 'Saqlash'}
        onRetake={() => {
          discardFile(take.uri);
          setTake(null);
          setReady(false); // the camera view is mounted again
        }}
        onSave={() => onSave(take.uri, take.seconds)}
        onBack={() => {
          discardFile(take.uri);
          onBack();
        }}
      />
    );
  }

  const recording = phase === 'recording';
  return (
    <View style={s.camera}>
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing="front"
        mode="video"
        videoQuality="1080p"
        onCameraReady={() => setReady(true)}
        onMountError={(e) => Alert.alert('Kamera ochilmadi', e.message)}
      />
      <LinearGradient colors={['rgba(0,0,0,0.85)', 'rgba(0,0,0,0.6)', 'rgba(0,0,0,0)']} style={s.shade} pointerEvents="none" />
      <View style={s.padded}>
        {recording ? (
          <View style={s.recBar}>
            <View style={s.recDot} />
            <Text style={s.recTime}>{`${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`}</Text>
          </View>
        ) : (
          <TopBar title={title} onBack={onBack} />
        )}
        <View style={s.prompt} pointerEvents="none">
          <Animated.View style={{ transform: [{ translateY: scroll }] }}>
            {/* Measured inside a tall box: the visible window must not clip the text's height. */}
            <View style={s.promptInner}>
              <Text style={s.promptText} onLayout={(e) => setTextH(e.nativeEvent.layout.height)}>{text}</Text>
            </View>
          </Animated.View>
        </View>

        <View style={s.middle} pointerEvents="none">
          {phase === 'countdown' && count > 0 && <Text style={s.count}>{count}</Text>}
        </View>

        {phase === 'idle' && !!text && (
          <View style={s.speeds}>
            {SPEEDS.map((x) => (
              <Pressable key={x.id} onPress={() => onSpeed(x.id)} style={[s.speed, speed === x.id && s.speedOn]} accessibilityState={{ selected: speed === x.id }}>
                <Text style={s.speedText}>{x.label}</Text>
              </Pressable>
            ))}
          </View>
        )}
        <Pressable
          onPress={() => {
            if (recording) {
              // Stopping in the first moment gives an empty file on some phones.
              if (seconds >= 1) cameraRef.current?.stopRecording();
            } else if (phase === 'countdown') setPhase('idle');
            else start();
          }}
          disabled={!ready}
          style={[s.shutter, !ready && { opacity: 0.4 }]}
          accessibilityRole="button"
          accessibilityLabel={recording ? 'To‘xtatish' : phase === 'countdown' ? 'Bekor qilish' : 'Yozish'}
        >
          <View style={phase === 'idle' ? s.shutterDot : s.shutterStop} />
        </Pressable>
      </View>
    </View>
  );
}

function Review({ title, uri, saveLabel, onRetake, onSave, onBack }: {
  title: string; uri: string; saveLabel: string; onRetake: () => void; onSave: () => Promise<void>; onBack: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.play();
  });
  async function save() {
    if (saving) return;
    setSaving(true);
    player.pause();
    try {
      await onSave();
    } catch (e: any) {
      setSaving(false);
      Alert.alert('Saqlab bo‘lmadi', e?.message ?? String(e));
    }
  }
  return (
    <View style={s.padded}>
      <TopBar title={title} onBack={onBack} />
      <VideoView player={player} style={s.review} contentFit="contain" nativeControls={false} />
      <View style={s.reviewActions}>
        <GlassButton style={{ flex: 1 }} title="Qayta olish" icon={<Ionicons name="refresh" size={20} color="#fff" />} onPress={onRetake} />
        <GradientButton style={{ flex: 1.3 }} title={saveLabel} onPress={save} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  camera: { flex: 1, backgroundColor: '#000' },
  padded: { flex: 1, paddingHorizontal: 18, paddingBottom: 12 },
  shade: { position: 'absolute', top: 0, left: 0, right: 0, height: PROMPT_H + 130 },
  prompt: { height: PROMPT_H, marginTop: 4, overflow: 'hidden' },
  promptInner: { height: 10000 },
  promptText: { color: '#fff', fontSize: 28, lineHeight: LINE, fontWeight: '700', textAlign: 'center' },
  recBar: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF3D6E' },
  recTime: { color: '#fff', fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'] },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  count: { color: '#fff', fontFamily: 'Outfit_800ExtraBold', fontSize: 120 },
  speeds: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 16 },
  speed: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.5)' },
  speedOn: { backgroundColor: colors.accent },
  speedText: { color: '#fff', fontWeight: '700' },
  shutter: {
    alignSelf: 'center', width: 78, height: 78, borderRadius: 39, borderWidth: 5, borderColor: '#fff',
    alignItems: 'center', justifyContent: 'center', marginBottom: 6,
  },
  shutterDot: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#FF3D6E' },
  shutterStop: { width: 30, height: 30, borderRadius: 7, backgroundColor: '#FF3D6E' },
  permission: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 12 },
  permissionTitle: { color: colors.text, fontFamily: 'Outfit_700Bold', fontSize: 20 },
  permissionText: { color: colors.muted, fontSize: 15, textAlign: 'center' },
  review: { flex: 1, marginVertical: 8 },
  reviewActions: { flexDirection: 'row', gap: 12, paddingTop: 6 },
});
