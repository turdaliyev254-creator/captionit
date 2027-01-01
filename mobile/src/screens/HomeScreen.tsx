import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { getTemplate, TEMPLATES } from '../../../shared/templates';
import type { User } from '../api';
import { useLoopClock } from '../captions/usePlayerTime';
import { Avatar } from '../ui/Avatar';
import { BRAND_GRADIENT, GlassCard } from '../ui/Gradient';
import { PREVIEW_LENGTH, TemplateCard } from '../ui/TemplateCard';

export type PickedVideo = { uri: string; mimeType?: string };

export const VIDEO_PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ['videos'],
  quality: 1,
  videoMaxDuration: 180,
  // iOS: re-encode 4K/HEVC to 1080p H.264 so uploads stay small; captions don't need more.
  videoExportPreset: ImagePicker.VideoExportPreset.H264_1920x1080,
};

// Auto-detect tends to mistake Uzbek for Azerbaijani/Turkish, so Uzbek is the explicit default.
const LANGUAGES = [
  { id: 'uz', label: "O'zbek" },
  { id: 'ru', label: 'Русский' },
  { id: 'en', label: 'English' },
  { id: 'auto', label: 'Avto' },
];

type Props = {
  user: User;
  templateId: string; // the look the next video gets
  onTemplate: (id: string) => void;
  onPicked: (video: PickedVideo, language: string) => void;
  onScenes: (language: string) => void;
  onProfile: () => void;
};

export function HomeScreen({ user, templateId, onTemplate, onPicked, onScenes, onProfile }: Props) {
  const [language, setLanguage] = useState('uz');
  // True from the tap until the picked video is handed over: iOS may spend several seconds
  // compressing the video after the picker closes, and repeated taps would start duplicate uploads.
  const [picking, setPicking] = useState(false);

  async function pick(fromCamera: boolean) {
    if (picking) return;
    setPicking(true);
    try {
      await pickInner(fromCamera);
    } finally {
      setPicking(false);
    }
  }

  async function pickInner(fromCamera: boolean) {
    if (fromCamera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return Alert.alert('Ruxsat kerak', 'Kameraga ruxsat bering.');
    }
    const result = fromCamera
      ? await ImagePicker.launchCameraAsync(VIDEO_PICKER_OPTIONS)
      : await ImagePicker.launchImageLibraryAsync(VIDEO_PICKER_OPTIONS);
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    onPicked({ uri: asset.uri, mimeType: asset.mimeType }, language);
  }

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={s.container} showsVerticalScrollIndicator={false}>
        <View style={s.brandRow}>
          <LinearGradient colors={BRAND_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.logo}>
            <Ionicons name="text" size={18} color="#fff" />
          </LinearGradient>
          <Text style={s.brand}>Captionit</Text>
          <View style={{ flex: 1 }} />
          <Pressable onPress={onProfile} hitSlop={8} style={s.avatarBtn} accessibilityLabel="Profil">
            <Avatar user={user} size={36} />
          </Pressable>
        </View>

        <Text style={s.title}>Bugun nima suratga olamiz?</Text>

        <Pressable onPress={() => onScenes(language)} style={({ pressed }) => [s.mainShadow, pressed && s.pressed]} accessibilityRole="button">
          <LinearGradient colors={BRAND_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.main}>
            <View style={{ flex: 1 }}>
              <Text style={s.mainTitle}>Sahnalardan Reels</Text>
              <Text style={s.mainText}>Sahnalarni yozing, montajini ilova qiladi</Text>
            </View>
            <View style={s.mainIcon}>
              <Ionicons name="film" size={26} color="#fff" />
            </View>
          </LinearGradient>
        </Pressable>
        <View style={s.row}>
          <Source icon="images" title="Galereya" text="Tayyor video" onPress={() => pick(false)} />
          <Source icon="videocam" title="Kamera" text="Hozir yozish" onPress={() => pick(true)} />
        </View>

        <Text style={s.section}>Tayyor shablonlar</Text>
        <Text style={s.sectionText}>Keyingi video «{getTemplate(templateId).label}» uslubida montaj qilinadi.</Text>
        <Templates selected={templateId} onSelect={onTemplate} />

        <Text style={[s.section, { marginBottom: 10 }]}>Video tili</Text>
        <GlassCard style={s.segment} radius={16}>
          {LANGUAGES.map((l) => {
            const active = language === l.id;
            return (
              <Pressable key={l.id} onPress={() => setLanguage(l.id)} style={[s.segmentItem, active && s.segmentActive]} accessibilityState={{ selected: active }}>
                <Text style={[s.segmentText, active && s.segmentTextActive]}>{l.label}</Text>
              </Pressable>
            );
          })}
        </GlassCard>
      </ScrollView>

      {picking && <PickingOverlay />}
    </View>
  );
}

// Its own component, because the previews re-render on every frame.
function Templates({ selected, onSelect }: { selected: string; onSelect: (id: string) => void }) {
  const time = useLoopClock(PREVIEW_LENGTH);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.carousel} contentContainerStyle={s.carouselContent}>
      {TEMPLATES.map((t) => (
        <TemplateCard key={t.id} template={t} time={time} selected={t.id === selected} width={124} height={190} onPress={() => onSelect(t.id)} />
      ))}
    </ScrollView>
  );
}

function Source({ icon, title, text, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; text: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ flex: 1 }, pressed && s.pressed]} accessibilityRole="button">
      <GlassCard style={s.source} radius={20}>
        <Ionicons name={icon} size={22} color="#fff" />
        <View>
          <Text style={s.sourceTitle}>{title}</Text>
          <Text style={s.sourceText}>{text}</Text>
        </View>
      </GlassCard>
    </Pressable>
  );
}

export function PickingOverlay() {
  return (
    <View style={s.pickingOverlay}>
      <GlassCard style={s.pickingCard} radius={22}>
        <ActivityIndicator color="#fff" size="large" />
        <Text style={s.pickingTitle}>Video tayyorlanmoqda…</Text>
        <Text style={s.pickingSub}>iPhone videoni siqyapti, bir necha soniya kuting</Text>
      </GlassCard>
    </View>
  );
}

const s = StyleSheet.create({
  container: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  brand: { color: '#fff', fontFamily: 'Outfit_800ExtraBold', fontSize: 20, letterSpacing: 0.3 },
  avatarBtn: { borderRadius: 20, borderWidth: 2, borderColor: 'rgba(255,255,255,0.35)' },
  title: { color: '#fff', fontFamily: 'Outfit_800ExtraBold', fontSize: 32, lineHeight: 37, letterSpacing: -0.4, marginTop: 24, marginBottom: 18 },
  pressed: { opacity: 0.88, transform: [{ scale: 0.985 }] },
  mainShadow: { borderRadius: 24, shadowColor: '#FF3D9A', shadowOpacity: 0.4, shadowRadius: 18, shadowOffset: { width: 0, height: 8 } },
  main: { minHeight: 104, borderRadius: 24, padding: 20, flexDirection: 'row', alignItems: 'center', gap: 14 },
  mainTitle: { color: '#fff', fontFamily: 'Outfit_800ExtraBold', fontSize: 22 },
  mainText: { color: '#fff', fontSize: 14, lineHeight: 19, marginTop: 4 },
  mainIcon: { width: 54, height: 54, borderRadius: 27, backgroundColor: 'rgba(0,0,0,0.22)', alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', gap: 12, marginTop: 12 },
  source: { height: 68, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  sourceTitle: { color: '#fff', fontWeight: '800', fontSize: 16 },
  sourceText: { color: 'rgba(255,255,255,0.68)', fontSize: 12, marginTop: 1 },
  section: { color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 20, marginTop: 28 },
  sectionText: { color: 'rgba(255,255,255,0.68)', fontSize: 14, marginTop: 3, marginBottom: 14 },
  carousel: { marginHorizontal: -20 },
  carouselContent: { gap: 12, paddingHorizontal: 20 },
  segment: { flexDirection: 'row', padding: 4 },
  segmentItem: { flex: 1, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  segmentActive: { backgroundColor: '#fff' },
  segmentText: { color: 'rgba(255,255,255,0.75)', fontWeight: '700', fontSize: 14 },
  segmentTextActive: { color: '#1A1026' },
  pickingOverlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center', justifyContent: 'center', padding: 30,
  },
  pickingCard: { alignItems: 'center', gap: 12, paddingVertical: 28, paddingHorizontal: 24, alignSelf: 'stretch' },
  pickingTitle: { color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 19 },
  pickingSub: { color: 'rgba(255,255,255,0.7)', textAlign: 'center' },
});
