import { ScrollView } from 'react-native';
import { TEMPLATES, Template } from '../../../shared/templates';
import { useLoopClock } from '../captions/usePlayerTime';
import { PREVIEW_LENGTH, TemplateCard } from '../ui/TemplateCard';

export function TemplatePanel({ selected, onSelect }: { selected: string | null; onSelect: (t: Template) => void }) {
  const time = useLoopClock(PREVIEW_LENGTH);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: 16 }}>
      {TEMPLATES.map((t) => (
        <TemplateCard key={t.id} template={t} time={time} selected={t.id === selected} width={84} height={124} onPress={() => onSelect(t)} />
      ))}
    </ScrollView>
  );
}
