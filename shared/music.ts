// Background music under the whole finished video. Shared by the preview and the server's mix.
export type Music = {
  name: string;
  uri?: string; // file on the phone; songs from the library have only src
  src?: string; // path on the backend after upload
  volume: number; // 0..1
  start: number; // where in the song the video begins, seconds
};

export const DEFAULT_MUSIC_VOLUME = 0.15;
export const MUSIC_FADE_IN = 0.3;
export const MUSIC_FADE_OUT = 1.5;

// Loudness of the music at edit time t.
export function musicGain(m: Pick<Music, 'volume'>, t: number, length: number) {
  const fade = Math.min(1, t / MUSIC_FADE_IN, (length - t) / Math.min(MUSIC_FADE_OUT, length / 2));
  return m.volume * Math.max(0, fade);
}

// The song starts over when it is shorter than the video.
export const songTime = (m: Pick<Music, 'start'>, t: number, songLength: number) =>
  songLength > 0 ? (m.start + t) % songLength : m.start + t;
