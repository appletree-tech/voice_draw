import './style.css';

const $ = id => document.getElementById(id);
const els = {
  start: $('start'), stop: $('stop'), status: $('status'), permission: $('permission'),
  audioState: $('audioState'), sampleRate: $('sampleRate'), rms: $('rms'), dbfs: $('dbfs'),
  pitch: $('pitch'), note: $('note'), cents: $('cents'), clarity: $('clarity'), fps: $('fps'),
  trackSettings: $('trackSettings'), touchPad: $('touchPad'), touchState: $('touchState'), touchAudio: $('touchAudio')
};

let stream = null;
let audioContext = null;
let analyser = null;
let timeDomain = null;
let rafId = 0;
let lastFrameAt = 0;
let fpsWindow = [];
let pointerActive = false;

function rms(buffer) {
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
  return Math.sqrt(sum / buffer.length);
}

function detectPitch(buffer, sampleRate) {
  const level = rms(buffer);
  if (level < 0.008) return { pitch: null, clarity: 0, rms: level };

  const minFreq = 70;
  const maxFreq = 1000;
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
  const maxTau = Math.min(Math.floor(buffer.length / 2), Math.floor(sampleRate / minFreq));
  const windowLength = buffer.length - maxTau;
  const difference = new Float32Array(maxTau + 1);
  const cmnd = new Float32Array(maxTau + 1);
  cmnd.fill(1);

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

  let bestTau = -1;
  for (let tau = minTau; tau < maxTau; tau++) {
    if (cmnd[tau] < 0.15) {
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

  return {
    pitch: sampleRate / refined,
    clarity: Math.max(0, Math.min(1, 1 - cmnd[bestTau])),
    rms: level
  };
}

function noteFromFrequency(frequency) {
  if (!Number.isFinite(frequency) || frequency <= 0) return null;
  const midiFloat = 69 + 12 * Math.log2(frequency / 440);
  const midi = Math.round(midiFloat);
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const name = names[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return { midi, label: `${name}${octave}`, cents: (midiFloat - midi) * 100 };
}

function renderTrackSettings(track) {
  const settings = track.getSettings?.() || {};
  const capabilities = track.getCapabilities?.() || {};
  const rows = [
    ['deviceId', settings.deviceId ? '제공됨' : '-'],
    ['sampleRate', settings.sampleRate ?? '-'],
    ['channelCount', settings.channelCount ?? '-'],
    ['autoGainControl', settings.autoGainControl ?? capabilities.autoGainControl ?? '알 수 없음'],
    ['noiseSuppression', settings.noiseSuppression ?? capabilities.noiseSuppression ?? '알 수 없음'],
    ['echoCancellation', settings.echoCancellation ?? capabilities.echoCancellation ?? '알 수 없음'],
    ['latency', settings.latency ?? '-']
  ];
  els.trackSettings.replaceChildren(...rows.map(([key, value]) => {
    const wrap = document.createElement('div');
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = key;
    dd.textContent = String(value);
    wrap.append(dt, dd);
    return wrap;
  }));
}

function updateFrame(now) {
  if (!analyser || !audioContext) return;
  analyser.getFloatTimeDomainData(timeDomain);
  const result = detectPitch(timeDomain, audioContext.sampleRate);
  const db = result.rms > 0 ? 20 * Math.log10(result.rms) : -Infinity;
  const note = noteFromFrequency(result.pitch);

  els.audioState.textContent = audioContext.state;
  els.rms.textContent = result.rms.toFixed(4);
  els.dbfs.textContent = Number.isFinite(db) ? `${db.toFixed(1)} dBFS` : '-∞ dBFS';
  els.pitch.textContent = result.pitch ? `${result.pitch.toFixed(1)} Hz` : '-';
  els.note.textContent = note?.label ?? '-';
  els.cents.textContent = note ? `${note.cents >= 0 ? '+' : ''}${note.cents.toFixed(1)} ¢` : '-';
  els.clarity.textContent = `${Math.round(result.clarity * 100)}%`;

  if (lastFrameAt) {
    const dt = now - lastFrameAt;
    if (dt > 0) fpsWindow.push(1000 / dt);
    if (fpsWindow.length > 30) fpsWindow.shift();
    const avg = fpsWindow.reduce((a, b) => a + b, 0) / fpsWindow.length;
    els.fps.textContent = avg ? avg.toFixed(1) : '-';
  }
  lastFrameAt = now;

  els.touchAudio.textContent = `음량 ${Number.isFinite(db) ? db.toFixed(1) + ' dBFS' : '-'} · 음계 ${note?.label ?? '-'}`;
  els.touchPad.classList.toggle('active', pointerActive && result.rms >= 0.008);
  rafId = requestAnimationFrame(updateFrame);
}

async function startProbe() {
  els.start.disabled = true;
  els.status.textContent = '마이크 권한을 요청하는 중…';
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1
      },
      video: false
    });

    const [track] = stream.getAudioTracks();
    els.permission.textContent = 'OK';
    renderTrackSettings(track);

    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    audioContext = new AudioContextCtor({ latencyHint: 'interactive' });
    await audioContext.resume();
    const source = audioContext.createMediaStreamSource(stream);
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0;
    timeDomain = new Float32Array(analyser.fftSize);
    source.connect(analyser);

    els.sampleRate.textContent = `${audioContext.sampleRate} Hz`;
    els.audioState.textContent = audioContext.state;
    els.status.textContent = '분석 중 — 터치 영역을 누른 채 여러 발성을 시험하세요.';
    els.stop.disabled = false;
    lastFrameAt = 0;
    fpsWindow = [];
    rafId = requestAnimationFrame(updateFrame);
  } catch (error) {
    console.error(error);
    els.permission.textContent = 'FAIL';
    els.status.textContent = `${error.name || 'Error'}: ${error.message || '마이크를 열지 못했습니다.'}`;
    els.start.disabled = false;
  }
}

async function stopProbe() {
  cancelAnimationFrame(rafId);
  rafId = 0;
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  if (audioContext && audioContext.state !== 'closed') await audioContext.close();
  audioContext = null;
  analyser = null;
  timeDomain = null;
  els.audioState.textContent = 'closed';
  els.status.textContent = '중지됨';
  els.stop.disabled = true;
  els.start.disabled = false;
}

els.start.addEventListener('click', startProbe);
els.stop.addEventListener('click', stopProbe);

const pointerOn = event => {
  event.preventDefault();
  pointerActive = true;
  els.touchState.textContent = '터치 중';
};
const pointerOff = event => {
  event?.preventDefault?.();
  pointerActive = false;
  els.touchState.textContent = '터치 안 함';
  els.touchPad.classList.remove('active');
};
els.touchPad.addEventListener('pointerdown', pointerOn);
els.touchPad.addEventListener('pointerup', pointerOff);
els.touchPad.addEventListener('pointercancel', pointerOff);
els.touchPad.addEventListener('pointerleave', pointerOff);

addEventListener('visibilitychange', async () => {
  if (!audioContext) return;
  if (document.hidden) {
    await audioContext.suspend();
    els.status.textContent = '백그라운드: AudioContext suspend';
  } else {
    await audioContext.resume();
    els.status.textContent = '복귀: AudioContext resume';
  }
});
