import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { Ionicons } from '@expo/vector-icons';
import type { Music } from '../../../shared/music';
import { colors } from '../theme';

const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

type Props = {
  music: Music | null;
  songLength: number;
  onLibrary: () => void;
  onPick: () => void;
  onChange: (patch: Partial<Music>) => void;
  onRemove: () => void;
};

export function MusicPanel({ music, songLength, onLibrary, onPick, onChange, onRemove }: Props) {
  if (!music) {
    return (
      <View style={{ gap: 12, paddingHorizontal: 16 }}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pick icon="musical-notes" label="Kutubxona" onPress={onLibrary} />
          <Pick icon="folder-open-outline" label="Telefondan" onPress={onPick} />
        </View>
        <Text style={s.hint}>Telefondan: Fayllar ilovasidagi MP3, M4A yoki WAV. Huquqi himoyalangan qo‘shiqni Instagram ovozsiz qilib qo‘yishi mumkin.</Text>
      </View>
    );
  }
  return (
    <View style={{ gap: 14, paddingHorizontal: 16 }}>
      <View style={s.head}>
        <Ionicons name="musical-notes" size={18} color={colors.accent} />
        <Text numberOfLines={1} style={s.name}>{music.name}</Text>
        {!music.src && <ActivityIndicator size="small" color={colors.accent} />}
        <Pressable onPress={onLibrary} hitSlop={10}>
          <Text style={s.link}>Almashtirish</Text>
        </Pressable>
        <Pressable onPress={onRemove} hitSlop={10} accessibilityLabel="Musiqani olib tashlash">
          <Ionicons name="trash-outline" size={19} color={colors.danger} />
        </Pressable>
      </View>
      <Line label="Balandlik" value={`${Math.round(music.volume * 100)}%`} current={music.volume} max={1} onChange={(volume) => onChange({ volume })} />
      {songLength > 3 && (
        <Line label="Boshlanishi" value={fmt(music.start)} current={music.start} max={songLength - 2} onDone={(start) => onChange({ start })} />
      )}
      <Text style={s.hint}>Gap aniq eshitilishi uchun 10–20% yetarli. Oxirida musiqa o‘zi sekin so‘nadi.</Text>
    </View>
  );
}

function Pick({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.pick, pressed && { opacity: 0.7 }]} accessibilityRole="button">
      <Ionicons name={icon} size={24} color={colors.text} />
      <Text style={s.pickText}>{label}</Text>
    </Pressable>
  );
}

function Line({ label, value, current, max, onChange, onDone }: {
  label: string; value: string; current: number; max: number; onChange?: (v: number) => void; onDone?: (v: number) => void;
}) {
  return (
    <View style={s.line}>
      <Text style={s.label}>{label}</Text>
      <Slider
        style={{ flex: 1, height: 40 }}
        minimumValue={0}
        maximumValue={max}
        value={current}
        onValueChange={onChange}
        onSlidingComplete={onDone}
        minimumTrackTintColor={colors.accent}
        maximumTrackTintColor={colors.border}
        thumbTintColor="#fff"
        accessibilityLabel={label}
      />
      <Text style={s.value}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  pick: { flex: 1, height: 84, borderRadius: 16, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', gap: 8 },
  pickText: { color: colors.text, fontWeight: '700' },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { flex: 1, color: colors.text, fontWeight: '700', fontSize: 15 },
  link: { color: colors.accent, fontWeight: '700' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { color: colors.text, fontWeight: '700', width: 86 },
  value: { color: colors.muted, width: 44, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
