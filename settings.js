(() => {
  "use strict";

  // 소리·조작 설정. 이 기기 localStorage에만 저장하며 목소리 자체는 저장하지 않는다.
  // 목소리 맞춤은 숫자(조용할 때·편할 때·클 때의 크기, 낮은·높은 음 Hz, 맞춘 시각)만 남긴다.
  const STORAGE_KEY = "soundDrawSettings";
  const OFFSETS = [0, 30, 60, 90];
  const DEFAULT_OFFSET = 60;

  const isNumber = (value, min, max) => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function sanitizeVoice(voice) {
    if (!voice || typeof voice !== "object") return null;
    const { floor, soft, loud } = voice;
    if (!isNumber(floor, .001, .05) || !isNumber(soft, .002, .6) || !isNumber(loud, .003, 1) || loud <= soft) return null;
    const result = { floor, soft, loud, lowHz: null, highHz: null, at: isNumber(voice.at, 0, 1e14) ? voice.at : 0 };
    if (isNumber(voice.lowHz, 60, 1100) && isNumber(voice.highHz, 60, 1100) && voice.highHz >= voice.lowHz * 1.25) {
      result.lowHz = voice.lowHz;
      result.highHz = voice.highHz;
    }
    return result;
  }

  function sanitize(raw) {
    const source = raw && typeof raw === "object" && raw.v === 1 ? raw : {};
    return {
      v: 1,
      voice: sanitizeVoice(source.voice),
      colorMode: source.colorMode === "simple" ? "simple" : "continuous",
      personalPitch: source.personalPitch === true,
      offsetY: OFFSETS.includes(source.offsetY) ? source.offsetY : DEFAULT_OFFSET,
      wideCourses: source.wideCourses === true
    };
  }

  const copy = value => JSON.parse(JSON.stringify(value));
  const DEFAULTS = sanitize(null);
  let storageAvailable = true;

  function load() {
    try {
      const text = localStorage.getItem(STORAGE_KEY);
      return sanitize(text ? JSON.parse(text) : null);
    } catch (_) {
      return sanitize(null);
    }
  }

  function persist(settings) {
    try {
      if (JSON.stringify(settings) === JSON.stringify(DEFAULTS)) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
      storageAvailable = true;
    } catch (_) {
      storageAvailable = false;
    }
  }

  let current = load();

  function update(next) {
    current = sanitize(next);
    persist(current);
    dispatchEvent(new CustomEvent("sounddraw:settings-change", { detail: copy(current) }));
    return copy(current);
  }

  window.SoundDrawSettings = {
    get: () => copy(current),
    set: patch => update({ ...current, ...patch, v: 1 }),
    reset: () => update(null),
    get storageAvailable() { return storageAvailable; }
  };

  // ---- 설정 화면 ----
  const $ = id => document.getElementById(id);
  const layer = $("settingsLayer");
  if (!layer) return;
  const startLayer = $("startLayer");
  const profileStatus = $("voiceProfileStatus");
  const panel = $("calibrationPanel");
  const stepText = $("calibrationStep");
  const levelBar = $("calibrationLevel");
  const progressBar = $("calibrationProgress");
  const actionButton = $("calibrationAction");
  const retryButton = $("calibrationRetry");
  const rangeButton = $("calibrationRange");
  const saveButton = $("calibrationSave");
  const personalPitch = $("personalPitch");
  const wideCourses = $("wideCourses");
  const storageNote = $("settingsStorageNote");

  const STEPS = {
    quiet: { seconds: 2, text: "2초 동안 조용히 있어 주세요. 방의 소음을 잽니다." },
    soft: { seconds: 3, text: "편한 크기로 \u201C아\u2014\u201D 하고 3초 동안 소리 내 주세요." },
    loud: { seconds: 2, text: "이번에는 크게 \u201C아\u2014\u201D 하고 2초 동안 소리 내 주세요." },
    low: { seconds: 2, text: "가장 낮은 소리로 \u201C아\u2014\u201D 하고 2초 동안 소리 내 주세요." },
    high: { seconds: 2, text: "가장 높은 소리로 \u201C아\u2014\u201D 하고 2초 동안 소리 내 주세요." }
  };
  const NEXT_STEP = { quiet: "soft", soft: "loud", loud: null, low: "high", high: null };

  let calibration = null;

  const percentile = (values, fraction) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * fraction))];
  };
  const levelPercent = rms => Math.round(clamp(Math.log10(Math.max(rms, .001) / .001) / Math.log10(300), 0, 1) * 100);

  function formatDate(at) {
    if (!at) return "";
    const date = new Date(at);
    return `${date.getMonth() + 1}월 ${date.getDate()}일`;
  }

  function render() {
    const settings = current;
    profileStatus.textContent = settings.voice
      ? `내 목소리에 맞춘 설정을 쓰고 있어요${settings.voice.at ? ` (${formatDate(settings.voice.at)})` : ""}.`
      : "기본 소리 설정을 쓰고 있어요.";
    $("resetVoiceProfile").disabled = !settings.voice;
    layer.querySelectorAll("[data-color-mode]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.colorMode === settings.colorMode));
    });
    layer.querySelectorAll("[data-offset]").forEach(button => {
      button.setAttribute("aria-pressed", String(Number(button.dataset.offset) === settings.offsetY));
    });
    const hasRange = Boolean(settings.voice?.lowHz && settings.voice?.highHz);
    personalPitch.disabled = !hasRange;
    personalPitch.checked = hasRange && settings.personalPitch;
    $("personalPitchHint").textContent = hasRange
      ? `${Math.round(settings.voice.lowHz)}–${Math.round(settings.voice.highHz)} Hz를 모든 색에 나눠 써요.`
      : "목소리 맞추기에서 낮은·높은 소리까지 맞추면 쓸 수 있어요.";
    wideCourses.checked = settings.wideCourses;
    storageNote.classList.toggle("hidden", storageAvailable);
  }

  function setPanel(phase, step, text) {
    panel.dataset.phase = phase;
    panel.dataset.step = step || "";
    stepText.textContent = text;
    actionButton.classList.toggle("hidden", phase !== "ready");
    retryButton.classList.toggle("hidden", phase !== "retry" && phase !== "summary");
    rangeButton.classList.toggle("hidden", phase !== "summary" || Boolean(calibration?.lowHz));
    saveButton.classList.toggle("hidden", phase !== "summary");
  }

  async function beginCalibration() {
    const soundDraw = window.SoundDraw;
    if (!soundDraw) return;
    const state = soundDraw.getState();
    calibration = {
      restoreMic: !state.micRunning,
      restoreStart: !startLayer.classList.contains("hidden"),
      step: "quiet",
      lastStep: "quiet"
    };
    panel.classList.remove("hidden");
    $("startCalibration").classList.add("hidden");
    setPanel("ready", "quiet", STEPS.quiet.text);
  }

  function finishCalibration() {
    if (!calibration) return;
    const soundDraw = window.SoundDraw;
    cancelAnimationFrame(calibration.frame);
    calibration.stopRecording?.();
    soundDraw?.setVoiceOverride(null);
    if (calibration.restoreMic && soundDraw?.getState().micRunning) soundDraw.stopMicrophone(false);
    if (calibration.restoreStart) startLayer.classList.remove("hidden");
    calibration = null;
    panel.classList.add("hidden");
    $("startCalibration").classList.remove("hidden");
    levelBar.value = 0;
    progressBar.value = 0;
  }

  async function recordStep() {
    const soundDraw = window.SoundDraw;
    const step = calibration.step;
    if (!soundDraw.getState().micRunning) {
      const started = await soundDraw.startMicrophone();
      if (!started) {
        finishCalibration();
        return;
      }
      layer.classList.remove("hidden");
    }
    // 소리 단계에서는 방금 잰 소음 기준을 문턱으로 써서 작은 목소리도 잡는다.
    if (calibration.floor) soundDraw.setVoiceOverride({ gate: calibration.floor, base: calibration.floor, range: .22 });
    setPanel("recording", step, STEPS[step].text);
    const samples = [];
    const duration = STEPS[step].seconds * 1000;
    const startedAt = performance.now();
    await new Promise(resolve => {
      calibration.stopRecording = resolve;
      const frame = now => {
        if (!calibration) return resolve();
        const state = soundDraw.getState();
        samples.push({ rms: state.rms, pitch: state.voiceActive ? state.pitch : null });
        levelBar.value = levelPercent(state.rms);
        progressBar.value = Math.min(100, (now - startedAt) / duration * 100);
        if (now - startedAt >= duration) return resolve();
        calibration.frame = requestAnimationFrame(frame);
      };
      calibration.frame = requestAnimationFrame(frame);
    });
    if (calibration) evaluateStep(step, samples);
  }

  function evaluateStep(step, samples) {
    calibration.lastStep = step;
    if (step === "quiet") {
      calibration.floor = clamp(percentile(samples.map(sample => sample.rms), .9) * 2.5, .004, .03);
      return nextStep(step);
    }
    const voiced = samples.filter(sample => sample.pitch);
    if (voiced.length < samples.length * .3) {
      setPanel("retry", step, "소리가 잘 들리지 않았어요. 마이크 가까이에서 다시 해 볼까요?");
      return;
    }
    const levels = voiced.map(sample => sample.rms);
    const pitches = voiced.map(sample => sample.pitch);
    if (step === "soft") calibration.soft = percentile(levels, .5);
    if (step === "loud") {
      calibration.loud = Math.min(1, percentile(levels, .9));
      if (calibration.loud < calibration.soft * 1.5) calibration.loud = Math.min(1, calibration.soft * 3);
    }
    if (step === "low") calibration.lowHz = percentile(pitches, .1);
    if (step === "high") calibration.highHz = percentile(pitches, .9);
    nextStep(step);
  }

  function nextStep(step) {
    const next = NEXT_STEP[step];
    if (next) {
      calibration.step = next;
      setPanel("ready", next, STEPS[next].text);
      return;
    }
    if (step === "high" && !(calibration.highHz >= calibration.lowHz * 1.25)) {
      calibration.lowHz = null;
      calibration.highHz = null;
      setPanel("summary", step, "낮은 소리와 높은 소리 차이가 작아 음역은 맞추지 못했어요. 크기 맞춤은 저장할 수 있어요.");
      return;
    }
    setPanel("summary", step, calibration.lowHz
      ? "다 맞췄어요. 저장하면 내 목소리 크기와 음역에 맞춰 그려요."
      : "다 맞췄어요. 저장하면 내 목소리 크기에 맞춰 붓이 커져요.");
  }

  function saveCalibration() {
    const { floor, soft, loud, lowHz, highHz } = calibration;
    const hasRange = Boolean(lowHz && highHz);
    window.SoundDrawSettings.set({
      voice: { floor, soft, loud, lowHz: hasRange ? lowHz : null, highHz: hasRange ? highHz : null, at: Date.now() },
      personalPitch: hasRange ? true : current.personalPitch
    });
    finishCalibration();
  }

  function openSettings() {
    render();
    layer.classList.remove("hidden");
  }

  function closeSettings() {
    finishCalibration();
    layer.classList.add("hidden");
  }

  $("openSettings")?.addEventListener("click", openSettings);
  $("openSettingsFromStart")?.addEventListener("click", openSettings);
  $("closeSettings").addEventListener("click", closeSettings);
  $("startCalibration").addEventListener("click", beginCalibration);
  actionButton.addEventListener("click", () => recordStep());
  retryButton.addEventListener("click", () => {
    if (!calibration) return;
    if (panel.dataset.phase === "summary") {
      Object.assign(calibration, { step: "quiet", floor: 0, soft: 0, loud: 0, lowHz: null, highHz: null });
      setPanel("ready", "quiet", STEPS.quiet.text);
      return;
    }
    setPanel("ready", calibration.step, STEPS[calibration.step].text);
  });
  rangeButton.addEventListener("click", () => {
    calibration.step = "low";
    setPanel("ready", "low", STEPS.low.text);
  });
  saveButton.addEventListener("click", saveCalibration);
  $("calibrationCancel").addEventListener("click", finishCalibration);
  $("resetVoiceProfile").addEventListener("click", () => window.SoundDrawSettings.set({ voice: null, personalPitch: false }));
  $("resetAllSettings").addEventListener("click", () => window.SoundDrawSettings.reset());
  layer.querySelectorAll("[data-color-mode]").forEach(button => {
    button.addEventListener("click", () => window.SoundDrawSettings.set({ colorMode: button.dataset.colorMode }));
  });
  layer.querySelectorAll("[data-offset]").forEach(button => {
    button.addEventListener("click", () => window.SoundDrawSettings.set({ offsetY: Number(button.dataset.offset) }));
  });
  personalPitch.addEventListener("change", () => window.SoundDrawSettings.set({ personalPitch: personalPitch.checked }));
  wideCourses.addEventListener("change", () => window.SoundDrawSettings.set({ wideCourses: wideCourses.checked }));
  addEventListener("sounddraw:settings-change", render);
})();
