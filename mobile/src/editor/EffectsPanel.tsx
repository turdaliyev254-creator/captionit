import { ScrollView, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Placed } from '../../../shared/edit';
import { EffectId, TRANSITIONS } from '../../../shared/effects';
import { Chip } from '../components';
import { colors } from '../theme';

// Where an effect goes: the start, the end, every cut, or the cut into one clip (its id).
export type EffectTarget = 'intro' | 'outro' | 'all' | (string & {});

type Props = {
  clips: Placed[];
  target: EffectTarget;
  value: string | null; // null: the cuts have different effects
  onTarget: (t: EffectTarget) => void;
  onPick: (id: EffectId) => void;
};

export function EffectsPanel({ clips, target, value, onTarget, onPick }: Props) {
  const cuts = clips.slice(1);
  return (
    <View style={{ gap: 14 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.targets}>
        <Chip label="Video boshi" active={target === 'intro'} onPress={() => onTarget('intro')} />
        {cuts.length > 0 && <Chip label="Hamma ulanish" active={target === 'all'} onPress={() => onTarget('all')} />}
        {cuts.map((c, i) => (
          <Chip key={c.id} label={`${i + 1}-ulanish`} active={target === c.id} onPress={() => onTarget(c.id)} />
        ))}
        <Chip label="Video oxiri" active={target === 'outro'} onPress={() => onTarget('outro')} />
      </ScrollView>
      <View style={s.grid}>
        {TRANSITIONS.map((t) => {
          const active = value === t.id;
          return (
            <Pressable key={t.id} onPress={() => onPick(t.id)} style={[s.item, active && s.itemActive]} accessibilityState={{ selected: active }}>
              <Ionicons name={t.icon as keyof typeof Ionicons.glyphMap} size={20} color={active ? colors.text : colors.muted} />
              <Text numberOfLines={1} style={[s.text, active && { color: colors.text }]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  targets: { gap: 8, paddingHorizontal: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16 },
  item: {
    flexBasis: '22%', flexGrow: 1, height: 62, borderRadius: 14, backgroundColor: colors.surface, gap: 5,
    alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent',
  },
  itemActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  text: { color: colors.muted, fontSize: 12, fontWeight: '700' },
});
