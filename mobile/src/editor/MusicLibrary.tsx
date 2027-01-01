import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useVideoPlayer } from 'expo-video';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getMusicCollections, getTracks, previewTrack, type Track } from '../api';
import { Chip } from '../components';
import { colors } from '../theme';

const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const text = (e: any) => e?.message ?? String(e);

type Props = { visible: boolean; onPick: (t: Track) => Promise<void>; onClose: () => void };

export function MusicLibrary(props: Props) {
  return (
    <Modal visible={props.visible} animationType="slide" onRequestClose={props.onClose}>
      {props.visible && <Library {...props} />}
    </Modal>
  );
}

function Library({ onPick, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const player = useVideoPlayer(null, (p) => {
    p.loop = true;
    p.showNowPlayingNotification = false;
  });
  const [collections, setCollections] = useState<{ id: string; name: string }[] | null>(null);
  const [collection, setCollection] = useState<string | null>(null);
  const [term, setTerm] = useState('');
  const [query, setQuery] = useState(''); // the submitted search
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const wanted = useRef<string | null>(null); // the song tapped last; slower answers are ignored

  useEffect(() => {
    let live = true;
    setError('');
    getMusicCollections().then((c) => {
      if (!live) return;
      setCollections(c);
      setCollection((now) => now ?? c[0]?.id ?? null);
    }, (e) => live && setError(text(e)));
    return () => {
      live = false;
    };
  }, [tries]);

  useEffect(() => {
    if (!query && !collection) return;
    let live = true;
    setTracks(null);
    setError('');
    getTracks(query ? { term: query } : { collection: collection! }).then((t) => live && setTracks(t), (e) => live && setError(text(e)));
    return () => {
      live = false;
    };
  }, [query, collection, tries]);

  function stop() {
    wanted.current = null;
    player.pause();
    setPlaying(null);
  }

  async function toggle(t: Track) {
    if (playing === t.id) return stop();
    wanted.current = t.id;
    player.pause();
    setPlaying(t.id);
    setError('');
    try {
      const url = await previewTrack(t.id);
      if (wanted.current !== t.id) return;
      await player.replaceAsync({ uri: url, contentType: 'hls' });
      if (wanted.current === t.id) player.play();
    } catch (e) {
      if (wanted.current !== t.id) return;
      setPlaying(null);
      setError(text(e));
    }
  }

  async function pick(t: Track) {
    if (adding) return;
    stop();
    setAdding(t.id);
    setError('');
    try {
      await onPick(t);
    } catch (e) {
      setError(text(e));
      setAdding(null);
    }
  }

  const off = collections?.length === 0;
  return (
    <View style={[s.screen, { paddingTop: insets.top + 12 }]}>
      <View style={s.head}>
        <Text style={s.title}>Musiqa kutubxonasi</Text>
        <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Yopish">
          <Ionicons name="close" size={26} color={colors.text} />
        </Pressable>
      </View>
      {off ? (
        <Text style={s.note}>Kutubxona hozircha ulanmagan. Telefondan musiqa tanlashingiz mumkin.</Text>
      ) : (
        <>
          <View style={s.search}>
            <Ionicons name="search" size={18} color={colors.muted} />
            <TextInput
              style={s.input}
              value={term}
              onChangeText={(v) => {
                setTerm(v);
                if (!v) setQuery('');
              }}
              onSubmitEditing={() => setQuery(term.trim())}
              placeholder="Inglizcha yozing: happy, sport, piano"
              placeholderTextColor={colors.muted}
              returnKeyType="search"
              autoCorrect={false}
              maxLength={200}
              clearButtonMode="while-editing"
            />
          </View>
          <View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips} keyboardShouldPersistTaps="handled">
              {(collections ?? []).map((c) => (
                <Chip
                  key={c.id}
                  label={c.name}
                  active={!query && collection === c.id}
                  onPress={() => {
                    setTerm('');
                    setQuery('');
                    setCollection(c.id);
                  }}
                />
              ))}
            </ScrollView>
          </View>
          {!!error && (
            <View style={s.error}>
              <Text style={s.errorText}>{error}</Text>
              {!tracks && (
                <Pressable onPress={() => setTries((n) => n + 1)} hitSlop={10}>
                  <Text style={s.link}>Qayta urinish</Text>
                </Pressable>
              )}
            </View>
          )}
          {!tracks && !error && <ActivityIndicator style={{ marginTop: 40 }} color={colors.accent} />}
          <FlatList
            data={tracks ?? []}
            keyExtractor={(t) => t.id}
            extraData={[playing, adding]}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}
            ListEmptyComponent={tracks ? <Text style={s.note}>Hech narsa topilmadi.</Text> : null}
            renderItem={({ item: t }) => (
              <View style={s.row}>
                <Pressable style={s.song} onPress={() => toggle(t)} accessibilityRole="button" accessibilityLabel={`${t.title}: tinglash`}>
                  <View style={s.cover}>
                    {t.image && <Image source={t.image} style={StyleSheet.absoluteFill} />}
                    <View style={s.play}>
                      <Ionicons name={playing === t.id ? 'pause' : 'play'} size={18} color="#fff" />
                    </View>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={[s.name, playing === t.id && { color: colors.accent }]}>{t.title}</Text>
                    <Text numberOfLines={1} style={s.artist}>{t.artist} · {fmt(t.length)}</Text>
                  </View>
                </Pressable>
                <Pressable style={s.add} onPress={() => pick(t)} disabled={!!adding} accessibilityRole="button" accessibilityLabel={`${t.title}: tanlash`}>
                  {adding === t.id ? <ActivityIndicator size="small" color="#fff" /> : <Text style={s.addText}>Tanlash</Text>}
                </Pressable>
              </View>
            )}
          />
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 14 },
  title: { color: colors.text, fontWeight: '800', fontSize: 22 },
  note: { color: colors.muted, fontSize: 15, lineHeight: 21, padding: 16 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, paddingHorizontal: 14, height: 46, borderRadius: 14, backgroundColor: colors.surface },
  input: { flex: 1, color: colors.text, fontSize: 16, height: 46 },
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  error: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingHorizontal: 16, paddingBottom: 10 },
  errorText: { flex: 1, color: colors.danger, fontSize: 14, lineHeight: 19 },
  link: { color: colors.accent, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  song: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  cover: { width: 52, height: 52, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.surface },
  play: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  name: { color: colors.text, fontWeight: '700', fontSize: 15 },
  artist: { color: colors.muted, fontSize: 13, marginTop: 2 },
  add: { minWidth: 84, height: 38, paddingHorizontal: 14, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  addText: { color: '#fff', fontWeight: '700' },
});
