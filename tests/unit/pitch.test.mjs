// pitch.js(YIN) 단위 테스트: node --test unit/
// 합성 신호 54개(44.1/48 kHz × 80–950 Hz 9개 × 순음·2배음 미끼·잡음)로 정확도와,
// 기준 구현(yin-reference.mjs)과 비트 단위로 같은 결과를 내는지 확인한다.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as reference from "./yin-reference.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function loadPitchDetector() {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "pitch.js"), "utf8"), sandbox, { filename: "pitch.js" });
  return sandbox.window.PitchDetector;
}

function buffer(freq, sampleRate, { amp = 0.2, h2 = 0, noise = 0, seed = 1 } = {}) {
  const samples = new Float32Array(2048);
  let state = seed;
  const random = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  for (let i = 0; i < samples.length; i++) {
    const t = i / sampleRate;
    samples[i] = amp * (Math.sin(2 * Math.PI * freq * t) + h2 * Math.sin(2 * Math.PI * 2 * freq * t)) + noise * random();
  }
  return samples;
}

const CASES = [];
for (const sampleRate of [44100, 48000]) {
  for (const freq of [80, 110, 150, 220, 330, 440, 600, 770, 950]) {
    for (const [label, options] of [["순음", {}], ["2배음 미끼", { h2: 2.5 }], ["잡음", { noise: 0.05 }]]) {
      CASES.push({ sampleRate, freq, label, samples: buffer(freq, sampleRate, options) });
    }
  }
}

const PitchDetector = loadPitchDetector();

test("합성 버퍼 54개", () => {
  assert.equal(CASES.length, 54);
});

test("기준 구현과 pitch·clarity·rms가 비트 단위로 같다", () => {
  const mismatches = [];
  for (const item of CASES) {
    const actual = PitchDetector.detect(item.samples, item.sampleRate);
    const expected = reference.detect(item.samples, item.sampleRate);
    if (!Object.is(actual.pitch, expected.pitch) || !Object.is(actual.clarity, expected.clarity) || !Object.is(actual.rms, expected.rms)) {
      mismatches.push(`${item.sampleRate} Hz ${item.freq} Hz ${item.label}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
    }
  }
  assert.deepEqual(mismatches, []);
});

test("무작위 합성 신호 400개에서도 기준 구현과 결과가 같다", () => {
  let state = 12345;
  const random = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 4294967296);
  const mismatches = [];
  for (let n = 0; n < 400; n++) {
    const sampleRate = random() < .5 ? 44100 : 48000;
    const freq = 50 + random() * 1100;
    const samples = buffer(freq, sampleRate, {
      amp: random() * .3, h2: random() < .3 ? random() * 3 : 0, noise: random() < .5 ? random() * .2 : 0, seed: n + 1
    });
    const actual = PitchDetector.detect(samples, sampleRate);
    const expected = reference.detect(samples, sampleRate);
    if (!Object.is(actual.pitch, expected.pitch) || !Object.is(actual.clarity, expected.clarity)) mismatches.push(n);
  }
  assert.deepEqual(mismatches, []);
});

test("80–950 Hz에서 옥타브 오류 없이 찾는다(순음·2배음 미끼 1%, 잡음 섞임 6% 이내)", () => {
  for (const item of CASES) {
    const { pitch, clarity } = PitchDetector.detect(item.samples, item.sampleRate);
    const tolerance = item.label === "잡음" ? .06 : .01;
    assert.ok(pitch, `${item.freq} Hz ${item.label}: 음높이 없음`);
    assert.ok(Math.abs(Math.log2(pitch / item.freq)) < .5, `${item.freq} Hz ${item.label}: 옥타브 오류 ${pitch}`);
    assert.ok(Math.abs(pitch - item.freq) / item.freq < tolerance, `${item.freq} Hz ${item.label}: ${pitch}`);
    assert.ok(clarity >= .48, `${item.freq} Hz ${item.label}: clarity ${clarity}`);
  }
});

test("무음과 넓은 대역 잡음에는 음높이를 내지 않는다", () => {
  const silence = new Float32Array(2048);
  assert.equal(PitchDetector.detect(silence, 48000).pitch, null);
  const noise = buffer(220, 48000, { amp: 0, noise: 0.2, seed: 3 });
  const result = PitchDetector.detect(noise, 48000);
  assert.ok(result.pitch === null || result.clarity < .48, JSON.stringify(result));
  assert.deepEqual({ ...result }, reference.detect(noise, 48000));
});

test("중앙값 필터", () => {
  const median = PitchDetector.createMedian(5);
  assert.equal(median.push(220), 220);
  assert.equal(median.push(440), 330);
  assert.equal(median.push(221), 221);
  assert.equal(median.push(NaN), null);
  assert.equal(median.push(300), 300);
});
