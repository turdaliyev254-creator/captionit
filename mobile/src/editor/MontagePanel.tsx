import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Clip, ClipZoom, PaceId, PACES } from '../../../shared/edit';
import { Chip } from '../components';
import { colors } from '../theme';

const STEP = 0.1; // seconds per tap on + / -
const ZOOMS: { id: ClipZoom; label: string }[] = [
  { id: 'none', label: 'Zoomsiz' },
  { id: 'punch', label: 'Yaqin' },
  { id: 'slow', label: 'Sekin zoom' },
];

type Props = {
  clip: Clip | null;
  index: number;
  count: number;
  pace: PaceId | 'off' | null; // null: changed by hand
  before: number; // seconds of video
  after: number;
  canUndo: boolean;
  onPace: (p: PaceId | 'off') => void;
  onResize: (edge: 'start' | 'end', by: number) => void;
  onZoom: (z: ClipZoom) => void;
  onSplit: () => void;
  onDelete: () => void;
  onUndo: () => void;
  onDone: () => void;
};

export function MontagePanel(p: Props) {
  const { clip } = p;
  return (
    <View style={{ gap: 14, paddingHorizontal: 16 }}>
      <View style={s.head}>
        <Text style={s.title}>{clip ? `${p.index + 1}-bo‘lak · ${(clip.end - clip.start).toFixed(1)} s` : 'Avto montaj'}</Text>
        {p.canUndo && (
          <Pressable onPress={p.onUndo} hitSlop={10} style={s.undo} accessibilityLabel="Ortga qaytarish">
            <Ionicons name="arrow-undo" size={16} color={colors.accent} />
            <Text style={s.link}>Ortga</Text>
          </Pressable>
        )}
        {clip && (
          <Pressable onPress={p.onDone} hitSlop={10}>
            <Text style={s.link}>Tayyor</Text>
          </Pressable>
        )}
      </View>

      {clip ? (
        <>
          <View style={s.row}>
            <Edge label="Boshi" onLess={() => p.onResize('start', STEP)} onMore={() => p.onResize('start', -STEP)} />
            <Edge label="Oxiri" onLess={() => p.onResize('end', -STEP)} onMore={() => p.onResize('end', STEP)} />
          </View>
          <View style={s.row}>
            {ZOOMS.map((z) => (
              <Chip key={z.id} label={z.label} active={(clip.zoom ?? 'none') === z.id} onPress={() => p.onZoom(z.id)} />
            ))}
          </View>
          <View style={s.row}>
            <Action icon="cut-outline" label="Shu joydan bo‘lish" onPress={p.onSplit} />
            {p.count > 1 && <Action icon="trash-outline" label="O‘chirish" danger onPress={p.onDelete} />}
          </View>
        </>
      ) : (
        <>
          <View style={s.row}>
            {(Object.keys(PACES) as PaceId[]).map((id) => (
              <Chip key={id} label={PACES[id].label} active={p.pace === id} onPress={() => p.onPace(id)} />
            ))}
            <Chip label="Kesilmasin" active={p.pace === 'off'} onPress={() => p.onPace('off')} />
          </View>
          <Text style={s.hint}>
            {p.before - p.after > 0.1
              ? `${p.before.toFixed(1)} s dan ${p.after.toFixed(1)} s qoldi. Pauza va takror gaplar olib tashlandi.`
              : 'Hech narsa kesilmagan.'}
          </Text>
          <Text style={s.hint}>Bo‘lakni bosing va chetidan suring: qisqaradi yoki cho‘ziladi.</Text>
          <View style={s.row}>
            <Action icon="cut-outline" label="Shu joydan bo‘lish" onPress={p.onSplit} />
          </View>
        </>
      )}
    </View>
  );
}

function Edge({ label, onLess, onMore }: { label: string; onLess: () => void; onMore: () => void }) {
  return (
    <View style={s.edge}>
      <Pressable onPress={onLess} style={s.step} accessibilityLabel={`${label}: qisqartirish`}>
        <Ionicons name="remove" size={20} color={colors.text} />
      </Pressable>
      <Text style={s.edgeText}>{label}</Text>
      <Pressable onPress={onMore} style={s.step} accessibilityLabel={`${label}: cho‘zish`}>
        <Ionicons name="add" size={20} color={colors.text} />
      </Pressable>
    </View>
  );
}

function Action({ icon, label, onPress, danger }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; danger?: boolean }) {
  const color = danger ? colors.danger : colors.text;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.action, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={18} color={color} />
      <Text style={[s.actionText, { color }]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  title: { flex: 1, color: colors.text, fontWeight: '700', fontSize: 15 },
  undo: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  link: { color: colors.accent, fontWeight: '700' },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  edge: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.surface, borderRadius: 14 },
  edgeText: { color: colors.text, fontWeight: '700' },
  step: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
  action: { flex: 1, height: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.surface, borderRadius: 14 },
  actionText: { fontWeight: '700' },
});
