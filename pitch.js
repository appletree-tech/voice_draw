(() => {
  "use strict";

  let difference = new Float32Array(0);
  let cmnd = new Float32Array(0);

  function ensure(size) {
    if (difference.length < size + 1) {
      difference = new Float32Array(size + 1);
      cmnd = new Float32Array(size + 1);
    }
  }

  function rms(buffer) {
    let sum = 0;
    for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
    return Math.sqrt(sum / buffer.length);
  }

  function detect(buffer, sampleRate) {
    const level = rms(buffer);
    if (level < 0.008) return { pitch: null, clarity: 0, rms: level };

    const minFreq = 70;
    const maxFreq = 1000;
    const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
    const maxTau = Math.min(Math.floor(buffer.length / 2), Math.floor(sampleRate / minFreq));
    const windowLength = buffer.length - maxTau;
    ensure(maxTau);

    // 지연 tau의 누적 평균 정규화 값은 tau 이하의 지연만 쓴다. 그래서 지연을 차례로 계산하다가
    // 절대 문턱 아래 첫 골의 바닥을 찾으면 멈춘다. 찾지 못하면 전처럼 끝까지 계산하므로 결과는 같다.
    const threshold = 0.15;
    let running = 0;
    let dipTau = -1;
    let bestTau = -1;
    for (let tau = 1; tau <= maxTau; tau++) {
      let sum = 0;
      for (let i = 0; i < windowLength; i++) {
        const delta = buffer[i] - buffer[i + tau];
        sum += delta * delta;
      }
      difference[tau] = sum;
      running += difference[tau];
      cmnd[tau] = difference[tau] * tau / (running + 1e-12);

      if (dipTau >= 0) {
        if (cmnd[tau] < cmnd[dipTau]) {
          dipTau = tau;
        } else {
          bestTau = dipTau;
          break;
        }
      } else if (tau >= minTau && tau < maxTau && cmnd[tau] < threshold) {
        dipTau = tau;
      }
    }
    if (bestTau < 0 && dipTau >= 0) bestTau = dipTau;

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

  function createMedian(windowSize = 3) {
    let values = [];
    return {
      push(value) {
        if (!Number.isFinite(value)) {
          values = [];
          return null;
        }
        values.push(value);
        if (values.length > windowSize) values.shift();
        const sorted = [...values].sort((a, b) => a - b);
        const middle = Math.floor(sorted.length / 2);
        return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
      },
      reset() { values = []; }
    };
  }

  window.PitchDetector = { detect, rms, createMedian };
})();
