"""One ONNX session per cut. Place each English line on its video cue."""
import json
import sys
from pathlib import Path
import numpy as np
from kokoro_tts import ensure_models, write_wav_pcm16, VOICE_LANG
from kokoro_onnx import Kokoro

def synthesize():
    data = json.loads(Path('cues.json').read_text(encoding='utf-8'))
    directory = Path(__file__).resolve().parents[1] / '.local-studio' / 'models' / 'kokoro'
    model, voices = ensure_models(directory)
    speaker = data['speaker']
    kokoro = Kokoro(str(model), str(voices))
    track = np.zeros(round(data['seconds'] * 24000), dtype=np.float32)
    for cue in data['lines']:
        if not cue['text']:
            continue
        samples, rate = kokoro.create(cue['text'], voice=speaker,
                                      speed=data['speed'], lang=VOICE_LANG[speaker])
        active = np.flatnonzero(np.abs(samples) > .006)
        if not len(active) or rate != 24000:
            raise ValueError('No usable voice')
        samples = samples[max(0, active[0]-380):active[-1]+600]
        # Use spare time in the next silent shot. Preserve pitch when fitting
        # slightly longer lines by re-synthesizing at the requested pace.
        limit = round((cue['end']-cue['start'])*rate)
        if len(samples) > limit:
            faster = data['speed'] * len(samples)/limit * 1.04
            if faster > 1.48:
                raise ValueError('Line longer than shot')
            samples, _ = kokoro.create(cue['text'], voice=speaker, speed=faster, lang=VOICE_LANG[speaker])
            active = np.flatnonzero(np.abs(samples) > .006)
            samples = samples[max(0, active[0]-240):active[-1]+360]
            if len(samples)>limit:
                raise ValueError('Line longer than shot')
        start = round(cue['start']*rate)
        samples = np.tanh(samples * .24 / max(.001,np.sqrt(np.mean(samples**2))))
        track[start:start+len(samples)] = samples * .79
    write_wav_pcm16(Path('timed.wav'), track, 24000)

if __name__ == '__main__':
    synthesize()
