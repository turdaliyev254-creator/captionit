import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors } from '../theme';
import { GradientButton } from './Gradient';

type Props = { title: string; initial: string; saveLabel: string; onSave: (text: string) => void; onClose: () => void };

// Teleprompter text of one scene. It may stay empty: the scene is then recorded without a prompt.
export function SceneTextModal({ title, initial, saveLabel, onSave, onClose }: Props) {
  const [text, setText] = useState(initial);
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={s.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
        <View style={s.card}>
          <Text style={s.title}>{title}</Text>
          <TextInput
            style={s.input}
            value={text}
            onChangeText={setText}
            multiline
            autoFocus
            autoCorrect={false}
            spellCheck={false}
            maxLength={2000}
            placeholder="Kamerada o‘qiladigan matn. Bo‘sh qoldirsangiz, matnsiz yozasiz."
            placeholderTextColor={colors.muted}
            textAlignVertical="top"
          />
          {/* An empty line would mean a new scene in the script. */}
          <GradientButton title={saveLabel} onPress={() => onSave(text.trim().replace(/\n\s*\n/g, '\n'))} />
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button">
            <Text style={s.cancel}>Bekor qilish</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: 20, backgroundColor: 'rgba(0,0,0,0.7)' },
  card: { gap: 14, padding: 20, borderRadius: 24, backgroundColor: '#1B1A22', borderWidth: 1, borderColor: colors.border },
  title: { color: colors.text, fontFamily: 'Outfit_700Bold', fontSize: 20, textAlign: 'center' },
  input: {
    height: 150, padding: 14, borderRadius: 16, color: colors.text, fontSize: 17, lineHeight: 24,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
  },
  cancel: { color: colors.muted, fontWeight: '600', textAlign: 'center', paddingVertical: 4 },
});
