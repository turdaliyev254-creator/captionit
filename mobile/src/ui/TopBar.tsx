import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme';

export function TopBar({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <View style={s.bar}>
      <Pressable onPress={onBack} hitSlop={12} style={s.back} accessibilityRole="button" accessibilityLabel="Orqaga">
        <Ionicons name="chevron-back" size={22} color={colors.text} />
      </Pressable>
      <Text style={s.title} numberOfLines={1}>{title}</Text>
      <View style={{ width: 40 }} />
    </View>
  );
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  title: { flex: 1, color: colors.text, fontFamily: 'Outfit_700Bold', fontSize: 18, textAlign: 'center' },
  back: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center',
  },
});
