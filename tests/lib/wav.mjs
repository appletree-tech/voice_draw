// 실제 음성 없이 합성 소리만 만든다. 48 kHz, 모노, 16비트 PCM WAV.
// Chromium의 --use-file-for-fake-audio-capture 입력과 단위 테스트에 쓴다.
// 파일은 tests/.tmp/에 실행할 때마다 만들며 저장소에 커밋하지 않는다.
import fs from "node:fs";
import path from "node:path";

export const SAMPLE_RATE = 48000;

export function harmonicTone(freq, seconds, { amp = 0.1, weights = [1, .5, .33, .25, .2], sampleRate = SAMPLE_RATE } = {}) {
  const length = Math.round(seconds * sampleRate);
  const samples = new Float32Array(length);
  const norm = weights.reduce((sum, weight) => sum + weight, 0);
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    let value = 0;
    for (let k = 0; k < weights.length; k++) value += weights[k] * Math.sin(2 * Math.PI * freq * (k + 1) * t);
    samples[i] = amp * value / norm;
  }
  return fadeEdges(samples, sampleRate);
}

export function fadeEdges(samples, sampleRate = SAMPLE_RATE, ms = 10) {
  const n = Math.min(samples.length, Math.round(sampleRate * ms / 1000));
  for (let i = 0; i < n; i++) {
    const gain = i / n;
    samples[i] *= gain;
    samples[samples.length - 1 - i] *= gain;
  }
  return samples;
}

export function encodeWav(samples, sampleRate = SAMPLE_RATE) {
  const buffer = Buffer.alloc(44 + samples.length * 2);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + samples.length * 2, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
  }
  return buffer;
}

export const WAV_FILES = {
  // 기본 가짜 마이크 장치 입력: 220 Hz 배음 톤 30초(반복 재생됨).
  // 앱이 소음 억제를 켜서 요청하므로 크게 만든다(소음 억제가 이어지는 톤을 줄인다).
  "tone-220.wav": () => harmonicTone(220, 30, { amp: 0.6 })
};

export function writeWavFiles(directory) {
  fs.mkdirSync(directory, { recursive: true });
  const written = [];
  for (const [name, make] of Object.entries(WAV_FILES)) {
    const file = path.join(directory, name);
    fs.writeFileSync(file, encodeWav(make()));
    written.push(file);
  }
  return written;
}
