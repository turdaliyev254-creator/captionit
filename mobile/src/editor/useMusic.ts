import { useEffect, useRef } from 'react';
import { useVideoPlayer } from 'expo-video';
import { mediaUrl } from '../api';
import { Music, musicGain, songTime } from '../../../shared/music';
import type { EditClock } from './useEditClock';

// Plays the chosen song along with the preview. The video library plays plain sound files too,
// and two of its players share the phone's sound without getting in each other's way.
export function useMusic(clock: EditClock, music: Music | null, length: number) {
  const player = useVideoPlayer(music ? music.uri ?? (music.src ? mediaUrl(music.src) : null) : null, (p) => {
    p.loop = true;
    p.showNowPlayingNotification = false;
  });
  const live = useRef({ music, length });
  live.current = { music, length };

  useEffect(() => {
    const id = setInterval(() => {
      const { music, length } = live.current;
      if (!music) return;
      const t = clock.currentTime;
      player.volume = musicGain(music, t, length);
      if (!clock.playing) {
        if (player.playing) player.pause();
        return;
      }
      const want = songTime(music, t, player.duration);
      // Cuts take the preview a moment, which shifts the song a little; only real jumps are followed.
      if (Math.abs(player.currentTime - want) > 0.4) player.currentTime = want;
      if (!player.playing) player.play();
    }, 80);
    return () => {
      clearInterval(id);
    };
  }, [clock, player]);
  return player;
}
