import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import type { Phrase } from '../../../shared/captions';
import { placeClips } from '../../../shared/edit';
import { frameFx } from '../../../shared/effects';
import { getStyle } from '../../../shared/styles';
import type { Template } from '../../../shared/templates';
import { CaptionOverlay } from '../captions/CaptionOverlay';

export const PREVIEW_LENGTH = 3.6;
const SAMPLE: Phrase[] = ['Salom do‘stlar', 'Bugun boshlaymiz'].map((text, n) => ({
  id: `t${n}`,
  start: n * 1.8 + 0.15,
  end: n * 1.8 + 1.6,
  words: text.split(' ').map((word, i) => ({ word, start: n * 1.8 + 0.2 + i * 0.6, end: n * 1.8 + 0.75 + i * 0.6 })),
}));

// A tiny running demo of the template itself: its start, its cut, its end and its captions.
export function TemplateCard({ template: t, time, selected, width, height, onPress }: {
  template: Template; time: number; selected: boolean; width: number; height: number; onPress: () => void;
}) {
  const clips = placeClips([{ id: 'a', start: 0, end: 1.8 }, { id: 'b', start: 2, end: 3.8, transition: t.transition }]);
  const fx = frameFx(clips, t, time);
  const second = time >= 1.8;
  const style = getStyle(t.styleId);
  return (
    <Pressable onPress={onPress} style={{ width }} accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`${t.label} shabloni`}>
      <View style={[s.frame, { height }, selected && s.selected]}>
        <View style={[StyleSheet.absoluteFill, { transform: [{ translateX: fx.x * width }, { translateY: fx.y * height }, { rotate: `${fx.rotate}deg` }, { scale: fx.scale }] }]}>
          <LinearGradient colors={second ? [t.colors[1], t.colors[0]] : t.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          {/* A speaker, in two framings. */}
          <View style={[s.person, { left: second ? '8%' : '20%' }]}>
            <View style={s.head} />
            <View style={s.body} />
          </View>
        </View>
        {fx.white > 0 && <View style={[StyleSheet.absoluteFill, { backgroundColor: '#fff', opacity: fx.white }]} />}
        <CaptionOverlay phrases={SAMPLE} style={{ ...style, y: 0.74, maxWidth: 0.94, font: { ...style.font, size: Math.min(style.font.size, 92) } }} time={time} width={width} height={height} scale={width / 860} />
        {fx.black > 0 && <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: fx.black }]} />}
        {selected && (
          <View style={s.check}>
            <Ionicons name="checkmark" size={14} color="#1A1026" />
          </View>
        )}
      </View>
      <Text style={s.label}>{t.label}</Text>
      <Text style={s.hint} numberOfLines={2}>{t.hint}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  frame: { borderRadius: 18, overflow: 'hidden', borderWidth: 2, borderColor: 'rgba(255,255,255,0.14)' },
  selected: { borderColor: '#fff' },
  person: { position: 'absolute', bottom: 0, width: '68%', height: '76%', alignItems: 'center' },
  head: { width: '44%', aspectRatio: 0.85, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.3)' },
  body: { flex: 1, marginTop: 6, width: '100%', borderTopLeftRadius: 40, borderTopRightRadius: 40, backgroundColor: 'rgba(255,255,255,0.22)' },
  check: { position: 'absolute', top: 8, right: 8, width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  label: { color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 15, marginTop: 8 },
  hint: { color: 'rgba(255,255,255,0.65)', fontSize: 12, lineHeight: 16, marginTop: 1 },
});
