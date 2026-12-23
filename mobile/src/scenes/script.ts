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

export function readingSeconds(text: string, speed: SpeedId) {
  const words = text.split(/\s+/).filter(Boolean).length;
  const { wpm } = SPEEDS.find((s) => s.id === speed)!;
  return Math.max(2, (words / wpm) * 60);
}
