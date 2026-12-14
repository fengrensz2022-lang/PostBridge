// Isolate the WebSocket so timeouts can close it when a provider stops responding.
import { parentPort, workerData } from 'node:worker_threads';
import { EdgeTTS } from 'edge-tts-universal';

async function synthesize() {
  const { text, voice, rate } = workerData;
  const response = await new EdgeTTS(text, voice, { rate }).synthesize();
  const audio = await response.audio.arrayBuffer();
  parentPort.postMessage({ audio, subtitle: response.subtitle }, [audio]);
}

// A network failure or a closed socket with no result is handled by the parent's exit listener.
void synthesize().catch(() => { process.exitCode = 1; });
