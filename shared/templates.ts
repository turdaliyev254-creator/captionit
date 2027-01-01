import type { PaceId } from './edit';
import type { EffectId } from './effects';

// Ready-made looks: one tap sets the pace of the cuts, the effects and the caption style.
export type Template = {
  id: string;
  label: string;
  hint: string;
  styleId: string;
  pace: PaceId | 'off'; // off: the recording is left as it is
  zooms: boolean; // zoom in on important moments
  transition: EffectId; // between scenes
  intro: EffectId;
  outro: EffectId;
  colors: [string, string]; // preview background
};

export const TEMPLATES: Template[] = [
  { id: 'blogger', label: 'Bloger', hint: 'Whoosh va shisha subtitr', styleId: 'glass-pop', pace: 'normal', zooms: true, transition: 'whooshLeft', intro: 'zoomOut', outro: 'fade', colors: ['#5B3FD6', '#E0458F'] },
  { id: 'energy', label: 'Energiya', hint: 'Tez kesim, zoom in', styleId: 'hormozi', pace: 'fast', zooms: true, transition: 'zoomIn', intro: 'zoomIn', outro: 'zoomIn', colors: ['#B3261E', '#F2912B'] },
  { id: 'expert', label: 'Ekspert', hint: 'Sokin va ishonchli', styleId: 'liquid-glass', pace: 'normal', zooms: false, transition: 'blur', intro: 'fade', outro: 'fade', colors: ['#123A5C', '#2E8C9A'] },
  { id: 'sale', label: 'Sotuv', hint: 'Chaqnash va yorqin matn', styleId: 'karaoke-box', pace: 'fast', zooms: true, transition: 'flash', intro: 'flash', outro: 'zoomOut', colors: ['#0E6B4F', '#B8C93A'] },
  { id: 'cinema', label: 'Kino', hint: 'Qorayib almashadi', styleId: 'cinematic', pace: 'calm', zooms: false, transition: 'fade', intro: 'fade', outro: 'fade', colors: ['#1B1B2B', '#6B4A35'] },
  { id: 'trend', label: 'Trend', hint: 'Aylanish va silkinish', styleId: 'beast', pace: 'fast', zooms: true, transition: 'spin', intro: 'shake', outro: 'spin', colors: ['#7A1FA2', '#1FA2C9'] },
  { id: 'captions', label: 'Faqat subtitr', hint: 'Video kesilmaydi', styleId: 'clean', pace: 'off', zooms: false, transition: 'none', intro: 'none', outro: 'none', colors: ['#33363F', '#5B606E'] },
];

export const getTemplate = (id: string) => TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0];
