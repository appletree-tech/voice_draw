(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const stage = $("stage");
  const courseCanvas = $("courseCanvas");
  const canvas = $("canvas");
  const ctx = canvas.getContext("2d", { alpha: true, desynchronized: true });
  const cursor = $("cursor");
  const previewCircle = document.querySelector("#preview i");
  const status = $("status");
  const startLayer = $("startLayer");
  const errorBox = $("error");
  const threshold = $("threshold");
  const minSize = $("minSize");
  const maxSize = $("maxSize");
  const demoVolume = $("demoVolume");
  const demoPitch = $("demoPitch");
  const colorMode = $("colorMode");
  const colorModeOutput = $("colorModeOutput");
  const micResume = $("micResume");
  const median = PitchDetector.createMedian(5);

  const TOUCH_OFFSET_Y = 60;
  const COLOR_MODE_CONTINUOUS = "continuous";
  const COLOR_MODE_SIMPLE = "simple";
  const COLOR_SMOOTHING = .20;
  const GOLD_ENTER_HZ = 750;
  const GOLD_EXIT_HZ = 720;
  const OCTAVE_CONFIRMATIONS = 3;
  const COLOR_MIN_HZ = 80;
  const COLOR_WHITE_HZ = 750;
  const COLOR_MAX_HZ = 800;
  const COLOR_STOPS = [
    { t: 0.00, rgb: [8, 8, 8] },
    { t: 0.17, rgb: [23, 59, 143] },
    { t: 0.34, rgb: [0, 167, 199] },
    { t: 0.50, rgb: [34, 166, 91] },
    { t: 0.66, rgb: [243, 211, 59] },
    { t: 0.80, rgb: [230, 75, 60] },
    { t: 0.91, rgb: [217, 108, 203] },
    { t: 1.00, rgb: [255, 255, 255] }
  ];
  const SIMPLE_COLOR_BANDS = [
    { max: 96, color: "rgb(8 8 8)" },
    { max: 141, color: "rgb(23 59 143)" },
    { max: 204, color: "rgb(0 167 199)" },
    { max: 293, color: "rgb(34 166 91)" },
    { max: 410, color: "rgb(243 211 59)" },
    { max: 542, color: "rgb(230 75 60)" },
    { max: 678, color: "rgb(217 108 203)" },
    { max: 749, color: "rgb(255 255 255)" }
  ];

  // 소리·조작 설정(settings.js). 랜덤 미로는 랭킹 기록이 공정하도록 기본 소리 설정을 쓴다.
  let settings = window.SoundDrawSettings?.get() || null;
  let voiceOverride = null;

  let dpr = 1;
  let audioContext = null;
  let audioSource = null;
  let stream = null;
  let analyser = null;
  let samples = null;
  let micRunning = false;
  // 마이크가 켜진 채 화면을 떠났으면 돌아왔을 때 "다시 켜기" 버튼을 보인다.
  let micResumeNeeded = false;
  let demoMode = false;
  let lastPitchAt = 0;
  let activeColorMode = COLOR_MODE_CONTINUOUS;

  let touching = false;
  let touchPoint = { x: 0, y: 0 };
  let previousPoint = null;
  let segmentActive = false;
  let voiceActive = false;
  let previousVoiceActive = false;
  let currentRms = 0;
  let currentPitch = null;
  let currentClarity = 0;
  let brushSize = 12;
  let brushColor = "rgb(23 59 143)";
  let brushIsGold = false;
  let colorPitch = null;
  let goldActive = false;
  let octaveCandidate = null;
  let octaveCandidateCount = 0;
  let goldPattern = null;
  // 화면 크기가 줄어 잘려 나간 부분까지 담아 두는 그림 사본: { canvas, width, height }(CSS 픽셀)
  let preserved = null;
  const undoStack = [];

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  // 문턱(gate) 아래는 소리 없음, base~base+range를 붓 크기 0~100%로 쓴다.
  function activeVoice() {
    if (voiceOverride) return voiceOverride;
    const profile = settings?.voice;
    if (!profile || document.body.classList.contains("mazeMode")) {
      return { gate: Number(threshold.value) / 1000, base: .012, range: .22 };
    }
    const base = Math.max(profile.floor, profile.soft * .5);
    return { gate: profile.floor, base, range: Math.max(.01, profile.loud - base) };
  }

  // 내 음역 색: 맞춘 낮은 음~높은 음을 팔레트 앞쪽(검정~분홍)에 나눠 쓴다. 금색은 그대로 750 Hz 이상.
  function colorPitchFor(pitch) {
    const voice = settings?.voice;
    if (!settings?.personalPitch || !voice?.lowHz || !voice?.highHz) return pitch;
    const t = clamp(Math.log(pitch / voice.lowHz) / Math.log(voice.highHz / voice.lowHz), 0, 1) * .91;
    return COLOR_MIN_HZ * Math.pow(COLOR_WHITE_HZ / COLOR_MIN_HZ, t);
  }

  function map(value, inMin, inMax, outMin, outMax) {
    const t = clamp((value - inMin) / (inMax - inMin), 0, 1);
    return outMin + (outMax - outMin) * t;
  }

  function createGoldPattern() {
    const tile = document.createElement("canvas");
    const size = 128;
    tile.width = size;
    tile.height = size;
    const tileCtx = tile.getContext("2d");
    const gradient = tileCtx.createLinearGradient(0, 0, size, size);
    gradient.addColorStop(0, "#8f6711");
    gradient.addColorStop(.20, "#d4af37");
    gradient.addColorStop(.43, "#f6da72");
    gradient.addColorStop(.62, "#b8871b");
    gradient.addColorStop(.82, "#f4cf54");
    gradient.addColorStop(1, "#9f7412");
    tileCtx.fillStyle = gradient;
    tileCtx.fillRect(0, 0, size, size);

    let seed = 14827;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const flecks = ["#fff8d8", "#ffe993", "#f7ca45", "#c59018", "#7c5507"];
    for (let i = 0; i < 210; i++) {
      tileCtx.fillStyle = flecks[Math.floor(random() * flecks.length)];
      tileCtx.beginPath();
      tileCtx.arc(random() * size, random() * size, .35 + random() * 1.45, 0, Math.PI * 2);
      tileCtx.fill();
    }
    tileCtx.strokeStyle = "rgba(255,255,245,.92)";
    tileCtx.lineWidth = 1;
    for (let i = 0; i < 10; i++) {
      const x = 5 + random() * (size - 10);
      const y = 5 + random() * (size - 10);
      const arm = 2 + random() * 3;
      tileCtx.beginPath();
      tileCtx.moveTo(x - arm, y);
      tileCtx.lineTo(x + arm, y);
      tileCtx.moveTo(x, y - arm);
      tileCtx.lineTo(x, y + arm);
      tileCtx.stroke();
    }
    return ctx.createPattern(tile, "repeat");
  }

  function resetStroke() {
    previousPoint = null;
    segmentActive = false;
  }

  function drawingCopy(width, height, scale) {
    const copy = document.createElement("canvas");
    copy.width = Math.round(width * scale);
    copy.height = Math.round(height * scale);
    const copyCtx = copy.getContext("2d");
    copyCtx.setTransform(scale, 0, 0, scale, 0, 0);
    return { canvas: copy, ctx: copyCtx, width, height };
  }

  // 지금 그림을 preserved 위에 덮어 쓴다. preserved에는 화면 밖으로 잘린 부분이 남아 있다.
  function preserveDrawing() {
    const width = canvas.width / dpr;
    const height = canvas.height / dpr;
    const next = drawingCopy(Math.max(width, preserved?.width || 0), Math.max(height, preserved?.height || 0), dpr);
    if (preserved) next.ctx.drawImage(preserved.canvas, 0, 0, preserved.width, preserved.height);
    next.ctx.clearRect(0, 0, width, height);
    next.ctx.drawImage(canvas, 0, 0, width, height);
    preserved = { canvas: next.canvas, width: next.width, height: next.height };
  }

  // 회전·창 크기 변경 때 그림을 늘리지 않고 원래 크기 그대로 둔다(작아지면 잘리고, 커지면 되살아남).
  function resizeDrawingCanvas(preserve = true) {
    const rect = stage.getBoundingClientRect();
    if (preserve && canvas.width) preserveDrawing();
    else preserved = null;

    dpr = Math.max(1, Math.min(devicePixelRatio || 1, 2));
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    canvas.style.width = rect.width + "px";
    canvas.style.height = rect.height + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    if (preserved) ctx.drawImage(preserved.canvas, 0, 0, preserved.width, preserved.height);
    goldPattern = createGoldPattern();
    dispatchEvent(new CustomEvent("sounddraw:resize", {
      detail: { width: rect.width, height: rect.height, dpr }
    }));
  }

  // 실행 취소용 스냅숏. toBlob은 지금 그림을 바로 복사하고 PNG 인코딩은 주 스레드 밖에서 하므로
  // toDataURL처럼 획을 시작할 때마다 화면이 멈추지 않는다. 게임 중에는 실행 취소가 없으므로 찍지 않는다.
  function snapshot() {
    if (window.SoundDrawGame?.active) return;
    const blob = new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    undoStack.push({ blob, dpr });
    if (undoStack.length > 18) undoStack.shift();
  }

  // 스냅숏을 찍은 때의 CSS 크기로 되돌린다(화면 크기가 바뀌었어도 늘리지 않음).
  async function drawSnapshot(entry) {
    const blob = await entry.blob;
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const rect = stage.getBoundingClientRect();
      const width = image.width / entry.dpr;
      const height = image.height / entry.dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);
      ctx.drawImage(image, 0, 0, width, height);
      preserved = null;
      // 더 큰 화면에서 찍은 스냅숏이면 지금 화면 밖 부분도 남겨 둔다.
      if (width > rect.width + 1 || height > rect.height + 1) {
        const copy = drawingCopy(width, height, entry.dpr);
        copy.ctx.drawImage(image, 0, 0, width, height);
        preserved = { canvas: copy.canvas, width, height };
      }
      resetStroke();
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // 실행 취소를 연달아 눌러도 누른 순서대로 되돌린다.
  let restoring = Promise.resolve();
  function restore(entry) {
    restoring = restoring.then(() => drawSnapshot(entry)).catch(error => console.error("Undo failed", error));
  }

  function clearCanvas(push = true) {
    if (push) snapshot();
    const rect = stage.getBoundingClientRect();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    preserved = null;
    resetStroke();
  }

  function interpolateRgb(from, to, t) {
    return from.map((value, index) => Math.round(value + (to[index] - value) * t));
  }

  function colorAt(t) {
    const safeT = clamp(t, 0, 1);
    for (let i = 0; i < COLOR_STOPS.length - 1; i++) {
      const left = COLOR_STOPS[i];
      const right = COLOR_STOPS[i + 1];
      if (safeT <= right.t) {
        const local = (safeT - left.t) / (right.t - left.t);
        const [r, g, b] = interpolateRgb(left.rgb, right.rgb, local);
        return `rgb(${r} ${g} ${b})`;
      }
    }
    return "rgb(255 255 255)";
  }

  function simpleColorAt(pitch) {
    const safe = clamp(pitch || COLOR_MIN_HZ, COLOR_MIN_HZ, COLOR_WHITE_HZ - 1);
    return SIMPLE_COLOR_BANDS.find(item => safe <= item.max)?.color || "rgb(255 255 255)";
  }

  function pitchStyle(pitch, isGold = false) {
    if (isGold) return { color: "#d4af37", isGold: true };
    const safe = clamp(colorPitchFor(pitch || COLOR_MIN_HZ), COLOR_MIN_HZ, COLOR_WHITE_HZ);
    if (activeColorMode === COLOR_MODE_SIMPLE) {
      return { color: simpleColorAt(safe), isGold: false };
    }
    const t = Math.log(safe / COLOR_MIN_HZ) / Math.log(COLOR_WHITE_HZ / COLOR_MIN_HZ);
    return { color: colorAt(t), isGold: false };
  }

  function resetColorTracking() {
    colorPitch = null;
    goldActive = false;
    octaveCandidate = null;
    octaveCandidateCount = 0;
  }

  function isOctaveLikeJump(from, to) {
    if (!from || !to) return false;
    const ratio = to / from;
    return (ratio >= 1.8 && ratio <= 2.2) || (ratio >= .45 && ratio <= .56);
  }

  function stabilizeColorPitch(pitch) {
    const safe = clamp(pitch || COLOR_MIN_HZ, COLOR_MIN_HZ, COLOR_MAX_HZ);
    if (colorPitch === null) {
      colorPitch = safe;
      return colorPitch;
    }
    if (isOctaveLikeJump(colorPitch, safe)) {
      const sameCandidate = octaveCandidate !== null && Math.abs(safe - octaveCandidate) / octaveCandidate < .08;
      octaveCandidate = safe;
      octaveCandidateCount = sameCandidate ? octaveCandidateCount + 1 : 1;
      if (octaveCandidateCount < OCTAVE_CONFIRMATIONS) return colorPitch;
    } else {
      octaveCandidate = null;
      octaveCandidateCount = 0;
    }
    colorPitch += (safe - colorPitch) * COLOR_SMOOTHING;
    return colorPitch;
  }

  function setBrushStyleFromPitch(pitch) {
    const stablePitch = stabilizeColorPitch(pitch);
    if (goldActive) {
      if (stablePitch <= GOLD_EXIT_HZ) goldActive = false;
    } else if (stablePitch >= GOLD_ENTER_HZ) {
      goldActive = true;
    }
    const style = pitchStyle(stablePitch, goldActive);
    brushColor = style.color;
    brushIsGold = style.isGold;
  }

  function setColorMode(mode) {
    activeColorMode = mode === COLOR_MODE_SIMPLE ? COLOR_MODE_SIMPLE : COLOR_MODE_CONTINUOUS;
    colorMode.value = activeColorMode;
    colorModeOutput.textContent = activeColorMode === COLOR_MODE_SIMPLE ? "단순" : "다채로움";
    resetColorTracking();
    setBrushStyleFromPitch(currentPitch || 220);
  }

  function setPreviewStyle(element, active) {
    if (!active) {
      element.style.background = "transparent";
      return;
    }
    if (brushIsGold) {
      element.style.background = [
        "radial-gradient(circle at 28% 24%, rgba(255,255,245,.96) 0 2%, transparent 3%)",
        "radial-gradient(circle at 68% 62%, rgba(255,244,172,.95) 0 3%, transparent 4%)",
        "radial-gradient(circle at 42% 78%, rgba(124,85,7,.85) 0 2%, transparent 3%)",
        "linear-gradient(135deg, #8f6711, #f6da72 38%, #b8871b 65%, #f4cf54)"
      ].join(",");
    } else {
      element.style.background = brushColor;
    }
  }

  function updateVisuals() {
    const voice = activeVoice();
    const volume = clamp((currentRms - voice.base) / voice.range, 0, 1);
    if (voiceActive) {
      const targetSize = map(Math.pow(volume, 1.5), 0, 1, Number(minSize.value), Number(maxSize.value));
      brushSize += (targetSize - brushSize) * .25;
      if (currentPitch && currentClarity >= .48) setBrushStyleFromPitch(currentPitch);
    }

    for (const element of [previewCircle, cursor]) {
      element.style.width = brushSize + "px";
      element.style.height = brushSize + "px";
    }
    setPreviewStyle(previewCircle, true);
    previewCircle.style.opacity = voiceActive ? "1" : ".62";
    setPreviewStyle(cursor, voiceActive);
    cursor.style.borderColor = voiceActive ? "rgba(0,0,0,.45)" : brushColor;

    const volumePct = Math.round(volume * 100);
    $("volumeBar").value = volumePct;
    $("volumeText").textContent = volumePct + "%";
    if (currentPitch) {
      $("pitchBar").value = clamp(map(Math.log(currentPitch), Math.log(80), Math.log(800), 0, 100), 0, 100);
      $("pitchText").textContent = Math.round(currentPitch) + "Hz";
    } else {
      $("pitchBar").value = 0;
      $("pitchText").textContent = "—";
    }

    const modeText = activeColorMode === COLOR_MODE_SIMPLE ? "단순" : "다채로운";
    status.textContent = voiceActive
      ? `${modeText} · 소리 감지 · ${Math.round(brushSize)}px`
      : micRunning
        ? `${modeText} · 소리 없음`
        : demoMode
          ? `${modeText} · 수동 테스트`
          : `${modeText} · 마이크 대기`;
  }

  function likelyVoice(level, pitch, clarity) {
    return level >= activeVoice().gate && pitch >= 70 && pitch <= 1000 && clarity >= .48;
  }

  function teardownAudioGraph() {
    try { audioSource?.disconnect(); } catch (_) {}
    try { analyser?.disconnect(); } catch (_) {}
    audioSource = null;
    analyser = null;
    samples = null;
  }

  function showMicResume(message) {
    micResume.textContent = message;
    micResume.classList.remove("hidden");
  }

  function hideMicResume() {
    micResume.classList.add("hidden");
  }

  // 다른 앱이 마이크를 가져가거나 장치가 빠지면 트랙이 끝난다.
  function handleTrackEnded(track) {
    if (!micRunning || !stream?.getAudioTracks().includes(track)) return;
    stopMicrophone(true);
    showMicResume("마이크가 끊겼어요. 눌러서 다시 켜기");
  }

  // 전화 수신 등으로 오디오가 멈추면(iOS의 interrupted 포함) 다시 켜는 버튼을 보인다.
  function handleAudioStateChange(event) {
    if (event.target !== audioContext || !micRunning || audioContext.state === "running") return;
    stopMicrophone(false);
    showMicResume("마이크가 끊겼어요. 눌러서 다시 켜기");
  }

  function streamReusable() {
    const tracks = stream?.getAudioTracks?.() || [];
    return tracks.length > 0 && tracks.every(track => track.readyState === "live");
  }

  async function startMicrophone() {
    errorBox.style.display = "none";
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("HTTPS 주소의 Chrome 또는 Safari에서 실행해 주세요.");
      }

      demoMode = false;
      updateDemoUi();
      if (!streamReusable()) {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: true,
            autoGainControl: false,
            channelCount: 1
          },
          video: false
        });
        stream.getAudioTracks().forEach(track => {
          track.addEventListener("ended", () => handleTrackEnded(track), { once: true });
        });
      }
      stream.getAudioTracks().forEach(track => { track.enabled = true; });

      if (!audioContext || audioContext.state === "closed") {
        audioContext = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" });
        audioContext.addEventListener("statechange", handleAudioStateChange);
      }
      if (audioContext.state !== "running") await audioContext.resume();
      teardownAudioGraph();
      audioSource = audioContext.createMediaStreamSource(stream);
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;
      audioSource.connect(analyser);
      samples = new Float32Array(analyser.fftSize);
      micRunning = true;
      micResumeNeeded = false;
      hideMicResume();
      $("mic").textContent = "마이크 중지";
      startLayer.classList.add("hidden");
      return true;
    } catch (error) {
      errorBox.textContent = error?.message || String(error);
      errorBox.style.setProperty("display", "block", "important");
      startLayer.classList.remove("hidden");
      return false;
    }
  }

  function stopMicrophone(release = false) {
    hideMicResume();
    teardownAudioGraph();
    if (release) {
      stream?.getTracks().forEach(track => track.stop());
      stream = null;
      audioContext?.close().catch(() => {});
      audioContext = null;
    } else {
      stream?.getAudioTracks().forEach(track => { track.enabled = false; });
      audioContext?.suspend().catch(() => {});
    }
    micRunning = false;
    voiceActive = false;
    currentPitch = null;
    currentClarity = 0;
    median.reset();
    resetColorTracking();
    resetStroke();
    $("mic").textContent = "마이크 시작";
  }

  function setDemo(enabled) {
    stopMicrophone(false);
    demoMode = enabled;
    updateDemoUi();
    startLayer.classList.add("hidden");
  }

  function updateDemoUi() {
    document.querySelectorAll(".demo").forEach(element => element.classList.toggle("hidden", !demoMode));
    $("demoToggle").textContent = demoMode ? "수동 테스트 끄기" : "컴퓨터용 수동 테스트 켜기";
  }

  function point(event) {
    const rect = stage.getBoundingClientRect();
    const offsetY = event.pointerType === "touch" ? settings?.offsetY ?? TOUCH_OFFSET_Y : 0;
    return {
      x: clamp(event.clientX - rect.left, 0, rect.width),
      y: clamp(event.clientY - rect.top - offsetY, 0, rect.height)
    };
  }

  function showCursor(p) {
    cursor.style.left = p.x + "px";
    cursor.style.top = p.y + "px";
    cursor.style.opacity = "1";
  }

  function stamp(p) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = brushIsGold && goldPattern ? goldPattern : brushColor;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1, brushSize / 2), 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBetween(from, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const distance = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(distance / Math.max(1.2, brushSize * .14)));
    for (let i = 1; i <= steps; i++) {
      stamp({ x: from.x + dx * i / steps, y: from.y + dy * i / steps });
    }
  }

  function gameAllowsDraw(p) {
    const game = window.SoundDrawGame;
    return !game?.active || game.canDraw(p, brushSize) !== false;
  }

  function beginSegment(p) {
    if (segmentActive) return true;
    if (!gameAllowsDraw(p)) return false;
    snapshot();
    stamp(p);
    previousPoint = { ...p };
    segmentActive = true;
    return true;
  }

  function audioLoop(now) {
    previousVoiceActive = voiceActive;
    if (demoMode) {
      const volume = Number(demoVolume.value) / 100;
      currentRms = volume * .22;
      currentPitch = Number(demoPitch.value);
      currentClarity = volume > .02 ? .95 : 0;
      voiceActive = volume > .02;
    } else if (micRunning && analyser && samples) {
      analyser.getFloatTimeDomainData(samples);
      currentRms = PitchDetector.rms(samples);
      const gate = activeVoice().gate;
      if (currentRms < gate) {
        currentPitch = null;
        currentClarity = 0;
        voiceActive = false;
        median.reset();
      } else if (now - lastPitchAt >= 24) {
        lastPitchAt = now;
        const result = PitchDetector.detect(samples, audioContext.sampleRate);
        currentRms = result.rms;
        currentClarity = result.clarity;
        if (likelyVoice(result.rms, result.pitch, result.clarity)) {
          currentPitch = median.push(result.pitch);
          voiceActive = Boolean(currentPitch);
        } else {
          currentPitch = null;
          voiceActive = false;
          median.reset();
        }
      }
    } else {
      voiceActive = false;
      currentPitch = null;
      median.reset();
    }

    if (!voiceActive && previousVoiceActive) resetColorTracking();
    updateVisuals();

    if (!voiceActive) {
      resetStroke();
    } else if (!previousVoiceActive && touching) {
      beginSegment(touchPoint);
    }
    requestAnimationFrame(audioLoop);
  }

  // 한 손가락만 따른다. 두 번째 손가락·손바닥(주 포인터가 아님)은 그림과 게임 진행에 끼어들지 않는다.
  stage.addEventListener("pointerdown", event => {
    if (!event.isPrimary) {
      event.preventDefault();
      return;
    }
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    const nextPoint = point(event);
    showCursor(nextPoint);
    if (window.SoundDrawGame?.active && window.SoundDrawGame.onPointerDown(nextPoint, brushSize) === false) {
      return;
    }
    stage.setPointerCapture?.(event.pointerId);
    touching = true;
    touchPoint = nextPoint;
    resetStroke();
    if (voiceActive) beginSegment(touchPoint);
  });

  stage.addEventListener("pointermove", event => {
    if (!touching || !event.isPrimary) return;
    event.preventDefault();
    touchPoint = point(event);
    showCursor(touchPoint);
    if (!voiceActive) {
      resetStroke();
      return;
    }
    if (!gameAllowsDraw(touchPoint)) {
      resetStroke();
      return;
    }
    if (!segmentActive || !previousPoint) {
      beginSegment(touchPoint);
    } else {
      drawBetween(previousPoint, touchPoint);
      previousPoint = { ...touchPoint };
    }
  });

  function endTouch(event) {
    if (!event.isPrimary) return;
    event.preventDefault();
    if (touching && window.SoundDrawGame?.active) {
      window.SoundDrawGame.onPointerUp(touchPoint, brushSize);
    }
    touching = false;
    resetStroke();
    cursor.style.opacity = "0";
    stage.releasePointerCapture?.(event.pointerId);
  }

  stage.addEventListener("pointerup", endTouch);
  stage.addEventListener("pointercancel", endTouch);
  stage.addEventListener("contextmenu", event => event.preventDefault());

  function saveImage() {
    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = canvas.width;
    exportCanvas.height = canvas.height;
    const exportCtx = exportCanvas.getContext("2d");
    exportCtx.fillStyle = "#f7f8fa";
    exportCtx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
    if (courseCanvas.width && courseCanvas.height) exportCtx.drawImage(courseCanvas, 0, 0);
    exportCtx.drawImage(canvas, 0, 0);
    const link = document.createElement("a");
    link.download = `sound-draw-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
    link.href = exportCanvas.toDataURL("image/png");
    link.click();
  }

  $("startMic").onclick = () => {
    window.SoundDrawGame?.deactivate();
    setColorMode(settings?.colorMode);
    startMicrophone();
  };
  $("startDemo").onclick = () => {
    window.SoundDrawGame?.deactivate();
    setColorMode(settings?.colorMode);
    setDemo(true);
  };
  $("mic").onclick = () => micRunning ? stopMicrophone(false) : startMicrophone();
  $("demoToggle").onclick = () => setDemo(!demoMode);
  $("undo").onclick = () => {
    const previous = undoStack.pop();
    if (previous) restore(previous);
  };
  $("clear").onclick = () => {
    clearCanvas(true);
    window.SoundDrawGame?.onClear?.();
  };
  $("save").onclick = saveImage;
  colorMode.addEventListener("change", () => setColorMode(colorMode.value));

  document.querySelectorAll(".settings label").forEach(label => {
    const input = label.querySelector('input[type="range"]');
    const output = label.querySelector("output");
    if (!input || !output) return;
    const update = () => { output.textContent = input.value; };
    input.addEventListener("input", update);
    update();
  });

  addEventListener("sounddraw:settings-change", event => {
    const colorChanged = event.detail.colorMode !== settings?.colorMode || event.detail.personalPitch !== settings?.personalPitch;
    settings = event.detail;
    if (colorChanged) setColorMode(settings.colorMode);
  });

  addEventListener("resize", () => resizeDrawingCanvas(true), { passive: true });
  addEventListener("orientationchange", () => setTimeout(() => resizeDrawingCanvas(true), 150));
  // 앱을 내리거나 다른 화면으로 가면 마이크를 완전히 끈다(휴대폰의 마이크 사용 표시도 꺼짐).
  // iOS는 사용자 동작이 있어야 다시 켤 수 있으므로 돌아오면 버튼으로 다시 켠다.
  function releaseMicrophoneInBackground() {
    if (micRunning) micResumeNeeded = true;
    if (micRunning || stream) stopMicrophone(true);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (touching && window.SoundDrawGame?.active) window.SoundDrawGame.onPointerUp(touchPoint, brushSize);
      touching = false;
      resetStroke();
      cursor.style.opacity = "0";
      releaseMicrophoneInBackground();
    } else if (micResumeNeeded) {
      micResumeNeeded = false;
      showMicResume("마이크 다시 켜기");
    }
  });
  addEventListener("pagehide", releaseMicrophoneInBackground);
  addEventListener("pageshow", event => {
    if (!event.persisted || !micResumeNeeded) return;
    micResumeNeeded = false;
    showMicResume("마이크 다시 켜기");
  });
  // 버튼 누름이 그리기 터치로 처리되지 않게 무대까지 전달하지 않는다.
  micResume.addEventListener("pointerdown", event => event.stopPropagation());
  micResume.addEventListener("pointerup", event => event.stopPropagation());
  micResume.addEventListener("click", () => startMicrophone());

  window.SoundDraw = {
    startMicrophone,
    stopMicrophone,
    setDemo,
    clearCanvas,
    saveImage,
    cancelStroke: resetStroke,
    // 목소리 맞추기 중에만 쓰는 임시 소리 설정({ gate, base, range }), null이면 해제
    setVoiceOverride: voice => { voiceOverride = voice || null; },
    getState: () => ({
      brushSize,
      voiceActive,
      micRunning,
      demoMode,
      touching,
      touchPoint: { ...touchPoint },
      rms: currentRms,
      pitch: currentPitch,
      clarity: currentClarity,
      brushColor,
      dpr
    }),
    getStageRect: () => stage.getBoundingClientRect(),
    getDpr: () => dpr
  };

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
  }
  resizeDrawingCanvas(false);
  setColorMode(settings?.colorMode);
  updateDemoUi();
  requestAnimationFrame(audioLoop);
  dispatchEvent(new Event("sounddraw:ready"));
})();
