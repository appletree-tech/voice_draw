// 기준 구현: 2026-12-30 main(bf78f05)의 pitch.js detect를 그대로 옮긴 것.
// pitch.js를 빠르게 고쳐도 결과가 비트 단위로 같은지 비교하는 데만 쓴다. 바꾸지 마세요.
let difference = new Float32Array(0);
let cmnd = new Float32Array(0);

function ensure(size) {
  if (difference.length < size + 1) {
    difference = new Float32Array(size + 1);
    cmnd = new Float32Array(size + 1);
  }
}

export function rms(buffer) {
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
  return Math.sqrt(sum / buffer.length);
}

export function detect(buffer, sampleRate) {
  const level = rms(buffer);
  if (level < 0.008) return { pitch: null, clarity: 0, rms: level };

  const minFreq = 70;
  const maxFreq = 1000;
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
  const maxTau = Math.min(Math.floor(buffer.length / 2), Math.floor(sampleRate / minFreq));
  const windowLength = buffer.length - maxTau;
  ensure(maxTau);
  difference.fill(0, 0, maxTau + 1);
  cmnd.fill(1, 0, maxTau + 1);

  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < windowLength; i++) {
      const delta = buffer[i] - buffer[i + tau];
      sum += delta * delta;
    }
    difference[tau] = sum;
  }

  let running = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    running += difference[tau];
    cmnd[tau] = difference[tau] * tau / (running + 1e-12);
  }

  const threshold = 0.15;
  let bestTau = -1;
  for (let tau = minTau; tau < maxTau; tau++) {
    if (cmnd[tau] < threshold) {
      while (tau + 1 <= maxTau && cmnd[tau + 1] < cmnd[tau]) tau++;
      bestTau = tau;
      break;
    }
  }

  if (bestTau < 0) {
    let best = Infinity;
    for (let tau = minTau; tau <= maxTau; tau++) {
      if (cmnd[tau] < best) {
        best = cmnd[tau];
        bestTau = tau;
      }
    }
    if (best > 0.32) return { pitch: null, clarity: Math.max(0, 1 - best), rms: level };
  }

  let refined = bestTau;
  if (bestTau > minTau && bestTau < maxTau) {
    const left = cmnd[bestTau - 1];
    const center = cmnd[bestTau];
    const right = cmnd[bestTau + 1];
    const denominator = 2 * (2 * center - right - left);
    if (Math.abs(denominator) > 1e-12) refined += (right - left) / denominator;
  }

  const pitch = sampleRate / refined;
  const clarity = Math.max(0, Math.min(1, 1 - cmnd[bestTau]));
  return { pitch, clarity, rms: level };
}
