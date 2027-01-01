import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme';

type Props = { title: string; onBack: () => void; right?: { label: string; onPress: () => void } };

export function TopBar({ title, onBack, right }: Props) {
  return (
    <View style={s.bar}>
      <Pressable onPress={onBack} hitSlop={12} style={s.back} accessibilityRole="button" accessibilityLabel="Orqaga">
        <Ionicons name="chevron-back" size={22} color={colors.text} />
      </Pressable>
      <Text style={s.title} numberOfLines={1}>{title}</Text>
      {right ? (
        <Pressable onPress={right.onPress} hitSlop={12} style={s.right} accessibilityRole="button">
          <Text style={s.rightText}>{right.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52 },
  // Centered on the bar whatever stands on its sides.
  title: { position: 'absolute', left: 70, right: 70, color: colors.text, fontFamily: 'Outfit_700Bold', fontSize: 18, textAlign: 'center' },
  right: { height: 40, paddingHorizontal: 4, justifyContent: 'center' },
  rightText: { color: colors.accent, fontWeight: '700', fontSize: 16 },
  back: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center',
  },
});
