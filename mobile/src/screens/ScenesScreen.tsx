import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { isRecordable, keepTake, MAX_SCENES, newSceneId, Scene, takeUri } from '../scenes/store';
import { colors } from '../theme';
import { GlassButton, GradientButton } from '../ui/Gradient';
import { SceneThumb } from '../ui/SceneThumb';
import { SceneTextModal } from '../ui/SceneTextModal';
import { TopBar } from '../ui/TopBar';
import { PickingOverlay, VIDEO_PICKER_OPTIONS } from './HomeScreen';

type Props = {
  userId: string;
  scenes: Scene[];
  setScenes: (update: (scenes: Scene[]) => Scene[]) => void;
  onEditText: (id: string | null, text: string) => void; // null adds a new scene
  onScript: () => void;
  onRecord: (id: string) => void;
  onMake: () => void;
  onNew: () => void; // starts another project, this one stays in the profile
  onBack: () => void;
};

const fmt = (t: number) => `${Math.floor(Math.round(t) / 60)}:${String(Math.round(t) % 60).padStart(2, '0')}`;

// Scenes of the video in order: recorded with the teleprompter or picked from the gallery.
export function ScenesScreen({ userId, scenes, setScenes, onEditText, onScript, onRecord, onMake, onNew, onBack }: Props) {
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState<Scene | 'new' | null>(null);
  const list = useRef<ScrollView>(null);
  const added = useRef(false);
  const done = scenes.filter((s) => s.take);
  const total = done.reduce((sum, s) => sum + (s.take?.duration ?? 0), 0);
  const left = MAX_SCENES - scenes.length;
  const hasScript = scenes.some((s) => s.text);

  async function add() {
    if (picking) return;
    setPicking(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        ...VIDEO_PICKER_OPTIONS,
        allowsMultipleSelection: true,
        orderedSelection: true,
        selectionLimit: left,
      });
      if (result.canceled) return;
      const added: Scene[] = [];
      for (const a of result.assets.slice(0, left)) {
        added.push({ id: newSceneId(), take: await keepTake(userId, a.uri, a.mimeType, a.duration ? a.duration / 1000 : undefined) });
      }
      setScenes((list) => [...list, ...added]);
    } catch (e: any) {
      Alert.alert('Xatolik', e?.message ?? String(e));
    } finally {
      setPicking(false);
    }
  }

  const move = (index: number, by: number) =>
    setScenes((list) => {
      const next = [...list];
      const [scene] = next.splice(index, 1);
      next.splice(index + by, 0, scene);
      return next;
    });

  function remove(scene: Scene) {
    const drop = () => setScenes((list) => list.filter((x) => x.id !== scene.id));
    if (!scene.take) return drop();
    Alert.alert('Sahnani o‘chirish', 'Yozilgan video ham o‘chiriladi.', [
      { text: 'Bekor qilish', style: 'cancel' },
      { text: 'O‘chirish', style: 'destructive', onPress: drop },
    ]);
  }

  function make() {
    const missing = scenes.length - done.length;
    if (!missing) return onMake();
    Alert.alert(`${missing} ta sahna yozilmagan`, 'Video faqat yozilgan sahnalardan yasaladi.', [
      { text: 'Bekor qilish', style: 'cancel' },
      { text: 'Shundayligicha yasash', onPress: onMake },
    ]);
  }

  const textModal = editing && (
    <SceneTextModal
      title={editing === 'new' ? 'Yangi sahna' : 'Sahna matni'}
      initial={editing === 'new' ? '' : editing.text ?? ''}
      saveLabel={editing === 'new' ? 'Qo‘shish' : 'Saqlash'}
      onClose={() => setEditing(null)}
      onSave={(text) => {
        added.current = editing === 'new';
        onEditText(editing === 'new' ? null : editing.id, text);
        setEditing(null);
      }}
    />
  );

  if (!scenes.length) {
    return (
      <View style={s.container}>
        <TopBar title="Sahnalar" onBack={onBack} />
        <View style={s.empty}>
          <Ionicons name="film-outline" size={44} color={colors.muted} />
          <Text style={s.emptyTitle}>Sahnama-sahna Reels</Text>
          <Text style={s.emptyText}>
            Ssenariy yozing va har bir sahnani teleprompterdan o‘qib yozib oling yoki tayyor videolarni tanlang. Jimliklar kesilib, hammasi bitta videoga ulanadi.
          </Text>
        </View>
        <View style={s.actions}>
          <GradientButton title="Ssenariy yozish" icon={<Ionicons name="create" size={20} color="#fff" />} onPress={onScript} />
          <GlassButton title="Galereyadan tanlash" icon={<Ionicons name="images" size={20} color="#fff" />} onPress={add} />
          <GlassButton title="Bittalab qo‘shish" icon={<Ionicons name="add" size={22} color="#fff" />} onPress={() => setEditing('new')} />
        </View>
        {textModal}
        {picking && <PickingOverlay />}
      </View>
    );
  }

  return (
    <View style={s.container}>
      <TopBar title="Sahnalar" onBack={onBack} right={{ label: 'Yangi', onPress: onNew }} />
      <ScrollView
        ref={list}
        style={{ flex: 1 }}
        contentContainerStyle={s.list}
        onContentSizeChange={() => {
          if (added.current) list.current?.scrollToEnd();
          added.current = false;
        }}
      >
        {scenes.map((scene, i) => (
          <View key={scene.id} style={s.row}>
            <View style={s.rowTop}>
              {scene.take ? (
                <SceneThumb key={scene.take.file} uri={takeUri(userId, scene.take)} style={s.thumb} />
              ) : (
                <View style={[s.thumb, s.thumbEmpty]}>
                  <Ionicons name="videocam-outline" size={20} color={colors.muted} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle}>{i + 1}-sahna</Text>
                {scene.text ? <Text style={s.rowText} numberOfLines={2}>{scene.text}</Text> : null}
                <Text style={[s.status, scene.take && { color: '#7CFFB2' }]}>
                  {scene.take ? `${isRecordable(scene) ? 'Yozildi' : 'Galereyadan'}${scene.take.duration ? ` · ${fmt(scene.take.duration)}` : ''}` : 'Yozilmagan'}
                </Text>
              </View>
            </View>
            <View style={s.rowActions}>
              {isRecordable(scene) ? (
                <Pressable onPress={() => onRecord(scene.id)} style={[s.record, !scene.take && s.recordNew]} accessibilityRole="button">
                  <Ionicons name={scene.take ? 'refresh' : 'radio-button-on'} size={16} color="#fff" />
                  <Text style={s.recordText}>{scene.take ? 'Qayta olish' : 'Yozish'}</Text>
                </Pressable>
              ) : null}
              <View style={{ flex: 1 }} />
              {isRecordable(scene) && <IconButton icon="create-outline" label="Matnni tahrirlash" onPress={() => setEditing(scene)} />}
              <IconButton icon="arrow-up" label="Yuqoriga" disabled={i === 0} onPress={() => move(i, -1)} />
              <IconButton icon="arrow-down" label="Pastga" disabled={i === scenes.length - 1} onPress={() => move(i, 1)} />
              <IconButton icon="trash-outline" label="O‘chirish" color={colors.danger} onPress={() => remove(scene)} />
            </View>
          </View>
        ))}
        {left > 0 && (
          <Pressable onPress={() => setEditing('new')} style={s.addScene} accessibilityRole="button">
            <Ionicons name="add" size={24} color={colors.text} />
            <Text style={s.addText}>Sahna qo‘shish</Text>
          </Pressable>
        )}
      </ScrollView>
      {textModal}

      <View style={s.actions}>
        <Text style={s.total}>
          {done.length}/{scenes.length} sahna tayyor{total > 0 ? ` · jami ${fmt(total)}` : ''}
        </Text>
        <View style={s.actionRow}>
          <GlassButton style={{ flex: 1 }} title={hasScript ? 'Matn' : 'Ssenariy'} icon={<Ionicons name="create" size={19} color="#fff" />} onPress={onScript} />
          {left > 0 && <GlassButton style={{ flex: 1 }} title="Galereya" icon={<Ionicons name="images" size={19} color="#fff" />} onPress={add} />}
        </View>
        {done.length > 0 && <GradientButton title="Video yasash" icon={<Ionicons name="sparkles" size={20} color="#fff" />} onPress={make} />}
      </View>
      {picking && <PickingOverlay />}
    </View>
  );
}

function IconButton({ icon, label, color = colors.text, disabled, onPress }: {
  icon: keyof typeof Ionicons.glyphMap; label: string; color?: string; disabled?: boolean; onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} style={[s.iconBtn, disabled && { opacity: 0.25 }]}>
      <Ionicons name={icon} size={20} color={color} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 18, paddingBottom: 12 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 16 },
  emptyTitle: { color: colors.text, fontFamily: 'Outfit_700Bold', fontSize: 20, textAlign: 'center' },
  emptyText: { color: colors.muted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  list: { gap: 10, paddingVertical: 12 },
  row: { gap: 8, padding: 12, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  rowTop: { flexDirection: 'row', gap: 12 },
  rowActions: { flexDirection: 'row', alignItems: 'center' },
  thumb: { width: 50, height: 74, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.surfaceHigh },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  rowTitle: { color: colors.text, fontWeight: '700', fontSize: 16 },
  rowText: { color: 'rgba(255,255,255,0.8)', fontSize: 14, lineHeight: 19, marginTop: 2 },
  status: { color: colors.muted, fontSize: 13, fontWeight: '600', marginTop: 3 },
  record: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 14, borderRadius: 999, backgroundColor: colors.surfaceHigh },
  recordNew: { backgroundColor: '#E0265A' },
  recordText: { color: '#fff', fontWeight: '700' },
  addScene: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 60,
    borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.35)',
  },
  addText: { color: colors.text, fontWeight: '700', fontSize: 16 },
  iconBtn: { width: 42, height: 44, alignItems: 'center', justifyContent: 'center' },
  actions: { gap: 12, paddingTop: 10 },
  actionRow: { flexDirection: 'row', gap: 12 },
  total: { color: colors.muted, textAlign: 'center', fontWeight: '600' },
});
