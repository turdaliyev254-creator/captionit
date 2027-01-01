const { execFile } = require('child_process');
// In Docker the system ffmpeg/ffprobe are used (FFMPEG_PATH / FFPROBE_PATH); locally the npm binaries.
const ffmpegPath = process.env.FFMPEG_PATH || require('ffmpeg-static');
const ffprobePath = process.env.FFPROBE_PATH || require('ffprobe-static').path;

function run(bin, args) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { maxBuffer: 1024 * 1024 * 20 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`${err.message}\n${stderr.slice(-2000)}`));
      resolve(stdout);
    });
  });
}

// Runs ffmpeg and returns its log, where analysis filters (silencedetect, ebur128) print their results.
function ffmpeg(args) {
  return new Promise((resolve, reject) => {
    execFile(ffmpegPath, ['-hide_banner', '-nostats', ...args], { maxBuffer: 1024 * 1024 * 50 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`ffmpeg: ${stderr.trim().split('\n').pop() || err.code}\n${stderr.slice(-2000)}`));
      resolve(stderr);
    });
  });
}

async function probe(file) {
  const out = await run(ffprobePath, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]);
  const data = JSON.parse(out);
  const s = data.streams.find((x) => x.codec_type === 'video') || {};
  let { width, height } = s;
  // Phone videos are often stored landscape with a rotation flag.
  const sideRotation = (s.side_data_list || []).find((d) => d.rotation !== undefined)?.rotation;
  const rotation = Math.abs(Number(sideRotation ?? s.tags?.rotate ?? 0)) % 360;
  if (rotation === 90 || rotation === 270) [width, height] = [height, width];
  const [num, den] = String(s.avg_frame_rate || s.r_frame_rate || '30/1').split('/').map(Number);
  const fps = Math.min(30, Math.max(1, Math.round(num / (den || 1)) || 30));
  return { width, height, fps, duration: Number(data.format?.duration || 0), hasAudio: data.streams.some((x) => x.codec_type === 'audio') };
}

// 16 kHz mono mp3 keeps uploads to the transcription API small.
function extractAudio(input, output) {
  return run(ffmpegPath, ['-y', '-i', input, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', output]);
}

// Small cover image for the profile's video list.
function makeThumbnail(video, output) {
  return run(ffmpegPath, ['-y', '-ss', '1', '-i', video, '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '4', output]);
}

// Square 512px JPEG avatar (center crop), from any image ffmpeg can read.
function makeAvatar(input, output) {
  return run(ffmpegPath, ['-y', '-i', input, '-frames:v', '1', '-vf', "crop='min(iw,ih)':'min(iw,ih)',scale=512:512", '-q:v', '3', output]);
}

module.exports = { ffmpeg, probe, extractAudio, makeThumbnail, makeAvatar };
