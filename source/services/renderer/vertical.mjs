import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeBeat } from './beat.mjs';

const clean = (text) =>
  text
    .replace(/[^A-Za-z0-9 .,!?'’&%:–—-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const speech = (text) =>
  clean(text)
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
const number = (v) => +v.toFixed(5);
const stamp = (t) => {
  const cs = Math.round(t * 100);
  return (
    '0:' +
    String(Math.floor(cs / 6000)).padStart(2, '0') +
    ':' +
    String(Math.floor(cs / 100) % 60).padStart(2, '0') +
    '.' +
    String(cs % 100).padStart(2, '0')
  );
};
export function timeline(segments) {
  let frame = 0;
  return segments.map((s) => {
    const start = frame / 30,
      frames = Math.max(3, Math.round(((s.end - s.start) * 30) / (s.speed || 1)));
    frame += frames;
    return { start, end: frame / 30, frames, text: clean(s.caption), role: s.role };
  });
}

export function subtitles(lines) {
  const font = process.platform === 'win32' ? 'Arial' : 'Montserrat';
  let doc =
    '[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\nScaledBorderAndShadow: yes\nWrapStyle: 2\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\nStyle: Talk,' +
    font +
    ',95,&H00FFFFFF,&H00FFFFFF,&H00101419,&H88000000,-1,0,0,0,100,100,-2,0,1,6,4,5,0,0,0,1\n[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n';
  for (const cue of lines) {
    if (!cue.text) continue;
    const chunks = [];
    for (const word of cue.text.match(/\S{1,17}/g) || []) {
      const last = chunks.at(-1);
      if (!last || last.length + word.length >= 20) chunks.push(word);
      else chunks[chunks.length - 1] += ' ' + word;
    }
    const pages = Math.ceil(chunks.length / 2);
    for (let p = 0; p < pages; p++) {
      const pair = chunks.slice(p * 2, p * 2 + 2);
      const start = cue.start + ((cue.end - cue.start) * p) / pages;
      const end = cue.start + ((cue.end - cue.start) * (p + 1)) / pages;
      const size = Math.min(
        cue.role === 'hook' ? 124 : 108,
        Math.floor(1550 / Math.max(...pair.map((t) => t.length))),
      );
      const words = pair.join(' ').split(' ');
      const key = words.reduce(
        (best, v) => (v.replace(/[^a-z]/gi, '').length >= best.replace(/[^a-z]/gi, '').length ? v : best),
        '',
      );
      const phrase = pair
        .map((t) =>
          t
            .split(' ')
            .map((v) => (v === key ? '{\\c&H4ADEFF&}' + v + '{\\c&HFFFFFF&}' : v))
            .join(' '),
        )
        .join('\\N');
      doc +=
        'Dialogue: 0,' +
        stamp(start) +
        ',' +
        stamp(end) +
        ',Talk,,0,0,0,,{\\pos(500,1240)\\fs' +
        size +
        '\\fscx90\\fscy90\\t(0,75,\\fscx104\\fscy104)\\t(75,150,\\fscx100\\fscy100)}' +
        phrase +
        '\n';
    }
  }
  return doc;
}

async function narration(vo, cues, duration, work, logs, tools) {
  if (!vo) return null;
  const lines = cues.filter((c) => c.text);
  const same = speech(lines.map((l) => l.text).join(' ')) === speech(vo.text || '');
  if (
    !vo.audioId &&
    same &&
    lines.length &&
    /^kokoro:(af_heart|af_bella|am_michael|bf_emma)$/.test(vo.voice || '')
  ) {
    const script = fileURLToPath(new URL('../../scripts/kokoro_cues.py', import.meta.url));
    const speaker = vo.voice.slice(7);
    const speed = Math.max(0.8, Math.min(1.35, 1.045 + (parseInt(vo.rate, 10) || 0) / 100));
    const timed = lines.map((l, i) => ({
      text: l.text,
      start: l.start + 0.035,
      end: Math.min(l.end + 0.4, lines[i + 1]?.start ?? duration, duration) - 0.018,
    }));
    const input = JSON.stringify({ lines: timed, seconds: duration, speed, speaker });
    // A matching timeline can reuse the bundled Kokoro narration on a fresh offline install.
    const sample = new URL('../../demo-media/luosifen/', import.meta.url);
    try {
      const preset = await readFile(new URL('cues.json', sample), 'utf8');
      if (preset.trim() === input && lines.map((l) => l.text).join(' ') === vo.text) {
        await copyFile(new URL('timed.wav', sample), resolve(work, 'timed.wav'));
        logs.push('已载入示例时间线对应的 Kokoro 英文口播');
        return { file: 'timed.wav', speed: 1, timed: true };
      }
    } catch {
      // The demo track is optional for standalone renderers.
    }
    try {
      await writeFile(resolve(work, 'cues.json'), input);
      await tools.run(
        process.env.TIKTOK_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
        [script],
        work,
        { PYTHONUTF8: '1' },
      );
      logs.push('Kokoro 按镜头分句配音完成');
      return { file: 'timed.wav', speed: 1, timed: true };
    } catch {
      logs.push('分句配音不可用或超时长，尝试整条口播');
    }
  }
  const file = await tools.resolveVoiceoverMp3(vo, work, logs);
  if (!file) {
    logs.push('口播配音暂未连通，已保留原声成片');
    return null;
  }
  const seconds = await tools.audioSeconds(file, work);
  const speed = Math.max(1, seconds / (duration - 0.04));
  if (!(seconds > 0) || !Number.isFinite(speed) || speed > 1.5) {
    logs.push('口播长 ' + seconds.toFixed(1) + ' 秒，请缩短口播或延长镜头。已保留原声成片');
    return null;
  }
  return { file, speed, timed: false };
}

export async function renderVertical(plan, files, work, tools) {
  const { run, ffmpeg, probe } = tools;
  const ff = (args) => run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], work);
  const shots = plan.segments,
    cues = timeline(shots),
    duration = cues.at(-1).end;
  const logs = [],
    clips = [],
    meta = new Map();
  const hasASS = (await run(ffmpeg, ['-hide_banner', '-filters'], work)).includes(' ass ');
  if (!hasASS && cues.some((c) => c.text))
    throw Error('精剪字幕需要带 libass 的 FFmpeg，请安装完整版或改用经典模式');
  for (const [i, s] of shots.entries()) {
    const src = files[s.assetId];
    if (!src || s.end - s.start < 0.2 - 1e-8 || s.end - s.start > 30) throw Error('精剪镜头无效');
    if (!meta.has(src)) meta.set(src, await probe(src));
    const m = meta.get(src);
    if (s.end > m.duration + 0.02) throw Error('镜头超出原片时长');
    const z = s.zoom ?? 1,
      rate = s.speed ?? 1,
      d = cues[i].frames / 30;
    const filters = [
      'crop=trunc(min(iw\\,ih*9/16)/' +
        z +
        '/2)*2:trunc(min(ih\\,iw*16/9)/' +
        z +
        '/2)*2:iw*' +
        (s.x ?? 0.5) +
        '-ow/2:ih*' +
        (s.y ?? 0.5) +
        '-oh/2',
      'scale=1080:1920:flags=lanczos',
      'setsar=1',
      'eq=contrast=1.044:saturation=1.105',
      'setpts=(PTS-STARTPTS)/' + rate,
      'fps=30',
      'tpad=stop_mode=clone:stop_duration=0.15',
      'trim=end_frame=' + cues[i].frames,
      'format=yuv420p',
    ];
    const args = [
      '-threads',
      '3',
      '-filter_threads',
      '2',
      '-ss',
      String(s.start),
      '-t',
      String(s.end - s.start),
      '-i',
      src,
    ];
    if (!m.audio) args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
    const dst = 'part-' + i + '.mov';
    await ff([
      ...args,
      '-map',
      '0:v:0',
      '-map',
      m.audio ? '0:a:0' : '1:a:0',
      '-vf',
      filters.join(','),
      '-af',
      'aresample=48000,asetpts=PTS-STARTPTS,atempo=' +
        rate +
        ',apad,atrim=end_sample=' +
        cues[i].frames * 1600 +
        ',afade=t=in:d=0.016,afade=t=out:st=' +
        number(d - 0.03) +
        ':d=0.03',
      '-t',
      String(d),
      '-c:v',
      'libx264',
      '-threads',
      '4',
      '-preset',
      'veryfast',
      '-crf',
      '15',
      '-video_track_timescale',
      '30000',
      '-c:a',
      'pcm_s16le',
      '-ar',
      '48000',
      '-ac',
      '2',
      dst,
    ]);
    clips.push('file ' + dst);
  }
  logs.push(shots.length + ' 个镜头已按动作切点裁切、变速并重构为竖屏');
  await writeFile(resolve(work, 'parts.txt'), clips.join('\n') + '\n');
  await writeFile(resolve(work, 'en.ass'), subtitles(cues));
  // Finish the audio pass separately. A corrupt voice track must not discard the video.
  let vo = null;
  if (plan.voiceover) {
    try {
      vo = await narration(plan.voiceover, cues, duration, work, logs, tools);
    } catch {
      logs.push('口播文件无法读取，已保留原声成片');
    }
  }
  if (plan.music !== false) await writeBeat(resolve(work, 'beat.pcm'));
  async function mix(voice) {
    const args = ['-f', 'concat', '-safe', '1', '-i', 'parts.txt'];
    const inputs = ['[room]'],
      fx = [];
    const windows = (role) =>
      cues
        .filter((c) => c.role === role)
        .map((c) => 'between(t,' + number(c.start) + ',' + number(c.end) + ')')
        .join('+') || '0';
    fx.push(
      "[0:a]highpass=f=130,volume='if(" +
        windows('live') +
        ',0.69,' +
        (voice ? 0.14 : 0.55) +
        ")':eval=frame,apad,atrim=duration=" +
        duration +
        '[room]',
    );
    if (voice) {
      args.push('-i', voice.file);
      fx.push(
        '[1:a]aresample=48000,atempo=' +
          number(voice.speed) +
          ',loudnorm=I=-16:TP=-2:LRA=10,aresample=48000[voice]',
      );
      inputs.push('[voice]');
    }
    if (plan.music !== false) {
      args.push('-stream_loop', '-1', '-f', 's16le', '-ar', '48000', '-ac', '1', '-i', 'beat.pcm');
      const reaction = cues.find((c) => c.role === 'reaction');
      const pause = reaction
        ? 'between(t,' +
          number(reaction.start) +
          ',' +
          number(Math.min(reaction.start + 1.5, duration - 0.55)) +
          ')'
        : '0';
      fx.push(
        '[' +
          inputs.length +
          ':a]atrim=duration=' +
          duration +
          ",volume='if(" +
          pause +
          ',0.08,if(' +
          windows('live') +
          ",0.26,0.76))':eval=frame,afade=t=out:st=" +
          number(Math.max(0, duration - 0.17)) +
          ':d=0.17[beat]',
      );
      inputs.push('[beat]');
    }
    fx.push(
      inputs.join('') +
        'amix=inputs=' +
        inputs.length +
        ':duration=first:normalize=0,alimiter=limit=0.90:latency=1[a]',
    );

    await ff([
      ...args,
      '-filter_complex',
      fx.join(';'),
      '-map',
      '[a]',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-t',
      String(duration),
      '-c:a',
      'pcm_s16le',
      'mix.wav',
    ]);
  }
  try {
    await mix(vo);
    if (vo) logs.push('英文口播混音完成，已降低现场音量');
  } catch (err) {
    if (!vo) throw err;
    await mix(null);
    logs.push('英文口播混音失败，已保留原声成片');
  }
  if (plan.music !== false) logs.push('120 BPM 原创节奏，现场声与反应段让位');
  const out = resolve(work, 'final-output.mp4');
  await ff([
    '-f',
    'concat',
    '-safe',
    '1',
    '-i',
    'parts.txt',
    '-i',
    'mix.wav',
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    ...(hasASS ? ['-vf', 'ass=en.ass'] : []),
    '-c:v',
    'libx264',
    '-threads',
    '6',
    '-preset',
    'veryfast',
    '-crf',
    '17',
    '-r',
    '30',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-b:a',
    '224k',
    '-t',
    String(duration),
    '-movflags',
    '+faststart',
    out,
  ]);
  if (cues.some((c) => c.text)) logs.push('英文动态字幕已合成');
  return { path: out, logs };
}
