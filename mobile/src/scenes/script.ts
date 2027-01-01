// Speaking speed of the teleprompter, words per minute. Uzbek words are long, so these are lower than for English.
export const SPEEDS = [
  { id: 'slow', label: 'Sekin', wpm: 95 },
  { id: 'normal', label: 'O‘rtacha', wpm: 120 },
  { id: 'fast', label: 'Tez', wpm: 150 },
] as const;
export type SpeedId = (typeof SPEEDS)[number]['id'];

// One scene per paragraph (paragraphs are separated by an empty line; without any, every line is a scene).
export function splitParagraphs(script: string): string[] {
  const clean = script.replace(/\r\n?/g, '\n');
  const separator = /\n[ \t]*\n/.test(clean) ? /\n[ \t]*\n+/ : /\n/;
  return clean.split(separator).map((p) => p.trim()).filter(Boolean);
}

// Keeps the script in step with a scene whose text was added or edited in the list, so that
// splitting the script again finds the same scenes.
export function editScript(script: string, before: string, after: string): string {
  if (before && script.includes(before)) return script.replace(before, () => after);
  if (!after) return script;
  // A script split by single lines needs empty lines once a longer scene may join it.
  const spaced = /\n[ \t]*\n/.test(script) ? script : script.replace(/\n/g, '\n\n');
  return [spaced.trim(), after].filter(Boolean).join('\n\n');
}

export function readingSeconds(text: string, speed: SpeedId) {
  const words = text.split(/\s+/).filter(Boolean).length;
  const { wpm } = SPEEDS.find((s) => s.id === speed)!;
  return Math.max(2, (words / wpm) * 60);
}
