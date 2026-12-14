// Original 120 BPM four-bar loop. Synthesize offline, no music download.
import { writeFile } from 'node:fs/promises';

const sr = 48000,
  hz = (n) => 440 * 2 ** ((n - 69) / 12);
const sine = (t) => Math.sin(2 * Math.PI * t);

export async function writeBeat(path) {
  const pcm = new Float32Array(sr * 8);
  let seed = 731;
  const noise = () => (seed = (seed * 16807) % 2147483647) / 1073741824 - 1;
  function add(start, seconds, volume, decay, wave) {
    const count = Math.round(seconds * sr);
    for (let i = 0; i < count; i++) {
      const t = i / sr;
      const e = Math.min(1, i / 92, (count - i) / 330) * Math.exp(-t / decay);
      pcm[(Math.round(start * sr) + i) % pcm.length] += volume * e * wave(t);
    }
  }
  const keys = (note, start, gain) =>
    add(start, 0.63, gain, 0.21, (t) => {
      const p = hz(note) * t;
      return sine(p + 0.13 * Math.exp(-20 * t) * sine(2 * p)) + 0.23 * sine(2.003 * p) + 0.08 * sine(3 * p);
    });
  const chords = [
    [29, [57, 60, 64, 67], [76, 79, 81]],
    [33, [55, 60, 64, 71], [79, 76, 72]],
    [26, [57, 60, 65, 69], [77, 76, 72]],
    [31, [53, 59, 64, 69], [71, 74, 76]],
  ];
  chords.forEach(([root, notes, melody], b) => {
    const start = 2 * b;
    for (const p of [0, 6, 10, 13])
      add(start + p / 8, 0.37, p === 13 ? 0.12 : 0.27, 0.098, (t) =>
        sine(51 * t + 2.18 * (1 - Math.exp(-50 * t))),
      );
    for (const p of [4, 12]) {
      for (let j = 0; j < 3; j++)
        add(start + p / 8 + j * 0.006, 0.2, 0.175 / (j + 1), 0.032, (t) => noise() + 0.4 * sine(191 * t));
      add(start + p / 8, 0.1, 0.08, 0.012, (t) => sine(824 * t) + 0.4 * sine(1248 * t));
    }
    for (const p of [0, 2, 3, 4, 6, 8, 10, 11, 12, 14, 15]) {
      let last = 0;
      add(start + p / 8 + 0.015 * (p % 2), 0.09, p % 2 ? 0.033 : 0.059, 0.017, () => {
        const n = noise(),
          v = n - last;
        last = n;
        return v;
      });
    }
    for (const [p, n, d] of [
      [0, root, 0.3],
      [3, root + 12, 0.13],
      [6, root + 7, 0.31],
      [10, root, 0.26],
      [13, root + 12, 0.17],
    ])
      add(start + p / 8 + 0.02, d, 0.125, 0.33, (t) =>
        Math.tanh(1.45 * (sine(hz(n) * t) + 0.35 * sine(2 * hz(n) * t))),
      );
    for (const [p, v] of [
      [0, 1],
      [3, 0.5],
      [7, 0.85],
      [12, 0.68],
    ])
      notes.forEach((n, j) => keys(n, start + p / 8 + 0.01 * j, 0.042 * v));
    melody.forEach((n, j) => {
      const t = start + [0.25, 1.27, 1.75][j];
      keys(n, t, 0.056);
      keys(n, t + 0.184, 0.016);
    });
  });
  const raw = Buffer.alloc(pcm.length * 2);
  pcm.forEach((v, i) => raw.writeInt16LE(Math.round(32767 * Math.tanh(v)), i * 2));
  await writeFile(path, raw);
}
