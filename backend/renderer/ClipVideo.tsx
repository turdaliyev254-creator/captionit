import React from 'react';
import { OffthreadVideo, Sequence, useVideoConfig } from 'remotion';
import type { Placed } from '../../shared/edit';

// The picture of the finished video: the clips one after another. `offset` is the frame of the
// video at which the surrounding Sequence starts.
export const ClipVideo: React.FC<{ src: string; clips: Placed[]; offset?: number }> = ({ src, clips, offset = 0 }) => {
  const { fps, width, height } = useVideoConfig();
  return (
    <>
      {clips.map((c) => (
        <Sequence key={c.id} from={Math.round(c.at * fps) - offset} durationInFrames={Math.round((c.end - c.start) * fps)} layout="none">
          <OffthreadVideo src={src} muted trimBefore={Math.round(c.start * fps)} style={{ position: 'absolute', left: 0, top: 0, width, height }} />
        </Sequence>
      ))}
    </>
  );
};
