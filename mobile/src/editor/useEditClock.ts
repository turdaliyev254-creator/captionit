import { useEffect, useMemo, useRef } from 'react';
import type { VideoPlayer } from 'expo-video';
import { editLength, Placed, toEdit, toSource } from '../../../shared/edit';

// The player runs through the full recording; this clock shows it as the finished video:
// its time is edit time, and playback jumps over everything that was cut out.
export type EditClock = { currentTime: number; play: () => void; pause: () => void; readonly playing: boolean };

export function useEditClock(player: VideoPlayer, placed: Placed[]): EditClock {
  const live = useRef(placed);
  live.current = placed;
  const jump = useRef({ to: -1, at: 0 });

  useEffect(() => {
    let raf = 0;
    const seek = (t: number) => {
      jump.current = { to: t, at: Date.now() };
      player.currentTime = t;
    };
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const clips = live.current;
      // Paused: the user may look at any moment, also one that is cut out (while dragging an edge).
      if (!player.playing || !clips.length) return;
      const t = player.currentTime;
      // A jump takes a moment; until it lands the player still reports the old time.
      const { to, at } = jump.current;
      if (to >= 0) {
        if (Math.abs(t - to) < 0.2) jump.current.to = -1;
        else if (Date.now() - at < 500) return;
      }
      const inside = clips.findIndex((c) => t >= c.start - 0.05 && t < c.end - 0.012);
      if (inside >= 0) return;
      const next = clips.find((c) => c.start > t - 0.02);
      if (!next) seek(clips[0].start);
      else if (next.start - t > 0.03) seek(next.start); // clips that touch simply play on
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [player]);

  return useMemo(
    () => ({
      get currentTime() {
        return toEdit(live.current, player.currentTime);
      },
      set currentTime(t: number) {
        jump.current.to = -1;
        player.currentTime = toSource(live.current, Math.min(Math.max(0, t), editLength(live.current) - 0.01));
      },
      get playing() {
        return player.playing;
      },
      play: () => player.play(),
      pause: () => player.pause(),
    }),
    [player],
  );
}
