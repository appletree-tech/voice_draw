(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const stage = $("stage");
  const canvas = $("canvas");
  const ctx = canvas.getContext("2d", { alpha: false, desynchronized: true });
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
  const median = PitchDetector.createMedian(3);

  let dpr = 1;
  let audioContext = null;
  let stream = null;
  let analyser = null;
  let samples = null;
  let micRunning = false;
  let demoMode = false;
  let lastPitchAt = 0;

  let touching = false;
  let touchPoint = { x: 0, y: 0 };
  let previousPoint = null;
  let segmentActive = false;
  let voiceActive = false;
  let previousVoiceActive = false;
  let currentRms = 0;
  let currentPitch = null;
  let currentClarity = 0;
  let brushSize = 18;
  let brushColor = "hsl(220 86% 54%)";
  const undoStack = [];

  function fitCanvas(preserve = true) {
    const old = preserve && canvas.width ? document.createElement("canvas") : null;
    if (old) {
      old.width = canvas.width;
      old.height = canvas.height;
      old.getContext("2d").drawImage(canvas, 0, 0);
    }
    const rect = stage.getBoundingClientRect();
    dpr = Math.max(1, Math.min(devicePixelRatio || 1, 2));
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    canvas.style.width = rect.width + "px";
    canvas.style.height = rect.height + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#f7f8fa";
    ctx.fillRect(0, 0, rect.width, rect.height);
    if (old) ctx.drawImage(old, 0, 0, old.width, old.height, 0, 0, rect.width, rect.height);
  }

  function snapshot() {
    undoStack.push(canvas.toDataURL("image/png"));
    if (undoStack.length > 18) undoStack.shift();
  }

  function restore(url) {
    const image = new Image();
    image.onload = () => {
      const rect = stage.getBoundingClientRect();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#f7f8fa";
      ctx.fillRect(0, 0, rect.width, rect.height);
      ctx.drawImage(image, 0, 0, rect.width, rect.height);
    };
    image.src = url;
  }

  function clearCanvas(push = true) {
    if (push) snapshot();
    const rect = stage.getBoundingClientRect();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#f7f8fa";
    ctx.fillRect(0, 0, rect.width, rect.height);
    previousPoint = null;
    segmentActive = false;
  }

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
  function map(value, inMin, inMax, outMin, outMax) {
    const t = clamp((value - inMin) / (inMax - inMin), 0, 1);
    return outMin + (outMax - outMin) * t;
  }

  function pitchColor(pitch) {
    const safe = clamp(pitch || 80, 80, 800);
    const t = Math.log(safe / 80) / Math.log(10);
    return `hsl(${(245 - 245 * t).toFixed(1)} 86% 54%)`;
  }

  function updateVisuals() {
    const volume = clamp((currentRms - .012) / .22, 0, 1);
    if (voiceActive) {
      brushSize = map(volume, 0, 1, Number(minSize.value), Number(maxSize.value));
      if (currentPitch && currentClarity >= .48) brushColor = pitchColor(currentPitch);
    }

    for (const element of [previewCircle, cursor]) {
      element.style.width = brushSize + "px";
      element.style.height = brushSize + "px";
    }
    previewCircle.style.background = brushColor;
    previewCircle.style.opacity = voiceActive ? "1" : ".62";
    cursor.style.background = voiceActive ? brushColor : "transparent";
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
    status.textContent = voiceActive ? `목소리 감지 · ${Math.round(brushSize)}px` : micRunning ? "목소리 없음" : demoMode ? "수동 테스트" : "마이크 대기";
  }

  function likelyVoice(level, pitch, clarity) {
    return level >= Number(threshold.value) / 1000 && pitch >= 70 && pitch <= 1000 && clarity >= .48;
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
      const gate = Number(threshold.value) / 1000;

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

    updateVisuals();

    if (!voiceActive) {
      previousPoint = null;
      segmentActive = false;
    } else if (!previousVoiceActive && touching) {
      beginSegment(touchPoint);
    }

    requestAnimationFrame(audioLoop);
  }

  async function startMicrophone() {
    errorBox.style.display = "none";
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("HTTPS 주소의 Chrome 또는 Safari에서 실행해 주세요.");
      stopMicrophone();
      demoMode = false;
      updateDemoUi();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: false, channelCount: 1 },
        video: false
      });
      audioContext = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" });
      if (audioContext.state === "suspended") await audioContext.resume();
      const source = audioContext.createMediaStreamSource(stream);
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;
      source.connect(analyser);
      samples = new Float32Array(analyser.fftSize);
      micRunning = true;
      $("mic").textContent = "마이크 중지";
      startLayer.classList.add("hidden");
    } catch (error) {
      errorBox.textContent = error?.message || String(error);
      errorBox.style.setProperty("display", "block", "important");
    }
  }

  function stopMicrophone() {
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    analyser = null;
    samples = null;
    micRunning = false;
    voiceActive = false;
    currentPitch = null;
    median.reset();
    audioContext?.close().catch(() => {});
    audioContext = null;
    $("mic").textContent = "마이크 시작";
  }

  function setDemo(enabled) {
    stopMicrophone();
    demoMode = enabled;
    updateDemoUi();
    startLayer.classList.add("hidden");
  }

  function updateDemoUi() {
    document.querySelectorAll(".demo").forEach(el => el.classList.toggle("hidden", !demoMode));
    $("demoToggle").textContent = demoMode ? "수동 테스트 끄기" : "컴퓨터용 수동 테스트 켜기";
  }

  function point(event) {
    const rect = stage.getBoundingClientRect();
    return { x: clamp(event.clientX - rect.left, 0, rect.width), y: clamp(event.clientY - rect.top, 0, rect.height) };
  }

  function showCursor(p) {
    cursor.style.left = p.x + "px";
    cursor.style.top = p.y + "px";
    cursor.style.opacity = "1";
  }

  function stamp(p) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = brushColor;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1, brushSize / 2), 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBetween(from, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const distance = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(distance / Math.max(1.2, brushSize * .14)));
    for (let i = 1; i <= steps; i++) stamp({ x: from.x + dx * i / steps, y: from.y + dy * i / steps });
  }

  function beginSegment(p) {
    if (segmentActive) return;
    snapshot();
    stamp(p);
    previousPoint = { ...p };
    segmentActive = true;
  }

  stage.addEventListener("pointerdown", event => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    stage.setPointerCapture?.(event.pointerId);
    touching = true;
    touchPoint = point(event);
    previousPoint = null;
    segmentActive = false;
    showCursor(touchPoint);
    if (voiceActive) beginSegment(touchPoint);
  });

  stage.addEventListener("pointermove", event => {
    if (!touching) return;
    event.preventDefault();
    touchPoint = point(event);
    showCursor(touchPoint);
    if (!voiceActive) {
      previousPoint = null;
      segmentActive = false;
      return;
    }
    if (!segmentActive || !previousPoint) beginSegment(touchPoint);
    else {
      drawBetween(previousPoint, touchPoint);
      previousPoint = { ...touchPoint };
    }
  });

  function endTouch(event) {
    event.preventDefault();
    touching = false;
    previousPoint = null;
    segmentActive = false;
    cursor.style.opacity = "0";
    stage.releasePointerCapture?.(event.pointerId);
  }
  stage.addEventListener("pointerup", endTouch);
  stage.addEventListener("pointercancel", endTouch);
  stage.addEventListener("contextmenu", event => event.preventDefault());

  $("startMic").onclick = startMicrophone;
  $("startDemo").onclick = () => setDemo(true);
  $("mic").onclick = () => micRunning ? stopMicrophone() : startLayer.classList.remove("hidden");
  $("demoToggle").onclick = () => setDemo(!demoMode);
  $("undo").onclick = () => { const previous = undoStack.pop(); if (previous) restore(previous); };
  $("clear").onclick = () => clearCanvas(true);
  $("save").onclick = () => {
    const link = document.createElement("a");
    link.download = `voice-circle-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  document.querySelectorAll(".settings label").forEach(label => {
    const input = label.querySelector("input");
    const output = label.querySelector("output");
    if (!input || !output) return;
    const update = () => output.textContent = input.value;
    input.addEventListener("input", update);
    update();
  });

  addEventListener("resize", () => fitCanvas(true), { passive: true });
  addEventListener("orientationchange", () => setTimeout(() => fitCanvas(true), 150));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      touching = false;
      previousPoint = null;
      segmentActive = false;
      cursor.style.opacity = "0";
    }
  });

  if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
  fitCanvas(false);
  updateDemoUi();
  requestAnimationFrame(audioLoop);
})();
