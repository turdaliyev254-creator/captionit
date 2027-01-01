import React from 'react';
import { AbsoluteFill, Audio, Composition, useCurrentFrame } from 'remotion';
import type { CaptionStyle, Phrase } from '../../shared/captions';
import type { Placed } from '../../shared/edit';
import { EdgeEffects, frameFx } from '../../shared/effects';
import type { Overlay } from '../../shared/overlays';
import type { TransitionSettings } from '../../shared/transitions';
import { CaptionLayer } from './CaptionLayer';
import { ClipVideo } from './ClipVideo';
import { GlassLayer } from './GlassLayer';
import { OverlayLayer } from './OverlayLayer';

export type CaptionedProps = {
  videoSrc: string;
  width: number;
  height: number;
  fps: number;
  duration: number; // seconds, of the finished video
  audioSrc?: string; // the sound, already cut
  clips: Placed[];
  effects: EdgeEffects;
  phrases: Phrase[]; // on the edit timeline
  overlays: Overlay[]; // on the edit timeline
  style: CaptionStyle;
  transition?: TransitionSettings;
};

const Captioned: React.FC<CaptionedProps> = ({ videoSrc, audioSrc, fps, width, height, clips, effects, phrases, overlays, style, transition }) => {
  const fx = frameFx(clips, effects, useCurrentFrame() / fps);
  return (
    <AbsoluteFill style={{ backgroundColor: 'black' }}>
      {/* Effects move the picture only: captions and added media stay readable. */}
      <AbsoluteFill
        style={{
          transform: `translate(${fx.x * width}px, ${fx.y * height}px) rotate(${fx.rotate}deg) scale(${fx.scale})`,
          filter: fx.blur > 0.01 ? `blur(${(fx.blur * 22 * width) / 1080}px)` : undefined,
        }}
      >
        <ClipVideo src={videoSrc} clips={clips} />
      </AbsoluteFill>
      {audioSrc && <Audio src={audioSrc} />}
      <OverlayLayer overlays={overlays ?? []} />
      <GlassLayer videoSrc={videoSrc} clips={clips} phrases={phrases} transition={transition} />
      {fx.white > 0 && <AbsoluteFill style={{ backgroundColor: 'white', opacity: fx.white }} />}
      <CaptionLayer phrases={phrases} style={style} />
      {fx.black > 0 && <AbsoluteFill style={{ backgroundColor: 'black', opacity: fx.black }} />}
    </AbsoluteFill>
  );
};

export const Root: React.FC = () => (
  <Composition
    id="Captioned"
    component={Captioned as React.FC<any>}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={30}
    defaultProps={{} as CaptionedProps}
    calculateMetadata={({ props }) => {
      const p = props as unknown as CaptionedProps;
      return {
        width: p.width,
        height: p.height,
        fps: p.fps,
        durationInFrames: Math.max(1, Math.round(p.duration * p.fps)),
      };
    }}
  />
);
