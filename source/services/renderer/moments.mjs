import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const W = 160,
  H = 284,
  stride = W * H;
const clamp = (n) => Math.max(0, Math.min(1, n));

/** Score local motion, penalizing whips, black frames and lost focus. */
export function scoreFrames(bytes, fps, faces = []) {
  const moments = [];
  for (let i = 0; i + stride <= bytes.length; i += stride) {
    let detail = 0,
      delta = 0,
      light = 0,
      weight = 0,
      cx = 0,
      cy = 0,
      count = 0;
    for (let y = 10; y < H - 10; y += 2) {
      for (let x = 6; x < W - 6; x += 2) {
        const j = i + y * W + x,
          value = bytes[j];
        const edge = Math.abs(value - bytes[j - 1]) + Math.abs(value - bytes[j - W]);
        const diff = i ? Math.abs(value - bytes[j - stride]) : 0;
        const energy = Math.min(edge, 48) * (1 + Math.min(diff, 60) / 24);
        weight += energy;
        cx += x * energy;
        cy += y * energy;
        detail += edge;
        light += value;
        delta += diff;
        count++;
      }
    }
    const k = i / stride,
      diff = delta / count;
    const sharp = clamp(detail / count / 28);
    const exposed = clamp((light / count - 20) / 55) * clamp((242 - light / count) / 60);
    const motion = clamp(diff / 23) * clamp((68 - diff) / 35);
    const score = exposed * (0.43 * sharp + 0.57 * motion);
    const face = faces[k] && (faces[k - 1] || faces[k + 1]) ? faces[k] : null;
    moments.push({
      t: (k + 0.5) / fps,
      score,
      x: weight ? cx / weight / W : 0.5,
      y: weight ? cy / weight / H : 0.5,
      face: face?.[2] || 0,
    });
  }
  const picks = [];
  const choose = (list) => {
    for (const m of list) {
      if (picks.every((p) => Math.abs(m.t - p.t) >= 0.85)) picks.push(m);
      if (picks.length >= 6) break;
    }
  };
  choose(
    moments
      .filter((m) => m.face)
      .sort((a, b) => b.t - a.t)
      .slice(0, 1),
  );
  choose(moments.sort((a, b) => b.score - a.score));
  return picks.map((m) => Object.fromEntries(Object.entries(m).map(([key, v]) => [key, +v.toFixed(3)])));
}

export async function sampleMoments(run, ffmpeg, file, duration, work) {
  const fps = Math.min(3, 96 / duration);
  const path = resolve(work, 'samples.gray');
  await run(
    ffmpeg,
    [
      '-v',
      'error',
      '-y',
      '-threads',
      '3',
      '-i',
      file,
      '-an',
      '-filter_threads',
      '1',
      '-vf',
      'fps=' + fps + ',scale=160:284:flags=fast_bilinear,format=gray',
      '-frames:v',
      '96',
      '-f',
      'rawvideo',
      path,
    ],
    work,
  );
  let faces = [];
  try {
    const python = process.env.TIKTOK_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    faces = JSON.parse(
      await run(python, [fileURLToPath(new URL('./faces.py', import.meta.url)), path], work),
    );
  } catch {
    /* OpenCV is optional. Motion scoring needs only FFmpeg. */
  }
  return scoreFrames(await readFile(path), fps, faces);
}
