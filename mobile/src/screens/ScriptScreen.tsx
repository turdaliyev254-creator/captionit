import { useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { splitScriptWithAi } from '../api';
import { splitParagraphs } from '../scenes/script';
import { applyScript, MAX_SCENES, Scene, SceneProject } from '../scenes/store';
import { colors } from '../theme';
import { GlassButton, GradientButton } from '../ui/Gradient';
import { TopBar } from '../ui/TopBar';

const MAX_CHARS = 6000; // same limit as the server

type Props = {
  project: SceneProject;
  onScript: (script: string) => void;
  onSplit: (scenes: Scene[]) => void;
  withScriptConsent: (run: () => void) => void;
  onBack: () => void;
};

export function ScriptScreen({ project, onScript, onSplit, withScriptConsent, onBack }: Props) {
  const [busy, setBusy] = useState(false);
  const { script } = project;

  function apply(texts: string[]) {
    const scenes = applyScript(project.scenes, texts);
    if (scenes.length > MAX_SCENES) {
      Alert.alert('Sahnalar juda ko‘p', `Ko‘pi bilan ${MAX_SCENES} ta sahna bo‘lishi mumkin, hozir ${scenes.length} ta chiqdi. Paragraflarni birlashtiring yoki matnni qisqartiring.`);
      return;
    }
    const kept = new Set(scenes.map((s) => s.id));
    const lost = project.scenes.filter((s) => s.take && !kept.has(s.id)).length;
    if (!lost) return onSplit(scenes);
    Alert.alert('Yozilgan sahnalar o‘chadi', `Matni o‘zgargan ${lost} ta sahnaning videosi o‘chiriladi.`, [
      { text: 'Bekor qilish', style: 'cancel' },
      { text: 'Davom etish', style: 'destructive', onPress: () => onSplit(scenes) },
    ]);
  }

  async function splitWithAi() {
    setBusy(true);
    try {
      apply(await splitScriptWithAi(script.trim()));
    } catch (e: any) {
      Alert.alert('Xatolik', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  const ready = script.trim().length > 0 && !busy;
  return (
    <KeyboardAvoidingView style={s.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <TopBar title="Ssenariy" onBack={() => !busy && onBack()} />
      <TextInput
        style={s.input}
        value={script}
        onChangeText={onScript}
        editable={!busy}
        multiline
        // iOS has no Uzbek dictionary and would "correct" words into another language.
        autoCorrect={false}
        spellCheck={false}
        maxLength={MAX_CHARS}
        placeholder={'Matnni shu yerga yozing yoki joylang.\n\nHar bir sahnani bo‘sh qator bilan ajrating yoki AI o‘zi bo‘lib bersin.'}
        placeholderTextColor={colors.muted}
        textAlignVertical="top"
      />
      <View style={[s.actions, !ready && { opacity: 0.5 }]} pointerEvents={ready ? 'auto' : 'none'}>
        <GradientButton
          title={busy ? 'AI o‘qiyapti…' : 'AI bilan bo‘lish'}
          icon={busy ? <ActivityIndicator color="#fff" /> : <Ionicons name="sparkles" size={20} color="#fff" />}
          onPress={() => withScriptConsent(splitWithAi)}
        />
        <GlassButton
          title="Paragraf bo‘yicha bo‘lish"
          icon={<Ionicons name="reorder-four" size={20} color="#fff" />}
          onPress={() => apply(splitParagraphs(script))}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 18, paddingBottom: 12 },
  input: {
    flex: 1, marginTop: 8, padding: 16, borderRadius: 20, color: colors.text, fontSize: 17, lineHeight: 25,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
  },
  actions: { gap: 12, paddingTop: 12 },
});
