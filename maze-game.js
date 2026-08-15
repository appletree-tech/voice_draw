(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const stage = $("stage");
  const courseCanvas = $("courseCanvas");
  const courseCtx = courseCanvas.getContext("2d");
  const coursePicker = $("coursePicker");
  const courseGrid = $("courseGrid");
  const gameResult = $("gameResult");
  const gameResultText = $("gameResultText");
  const gameHint = $("gameHint");
  const courseMenu = $("courseMenu");
  const startLayer = $("startLayer");

  const line = (...points) => points;
  const circleCourse = () => {
    const points = [];
    const center = { x: 50, y: 53 };
    const radius = 38;
    const steps = 52;
    for (let i = 0; i <= steps; i++) {
      const degree = -130 - (280 * i / steps);
      const radian = degree * Math.PI / 180;
      points.push([
        center.x + Math.cos(radian) * radius,
        center.y + Math.sin(radian) * radius
      ]);
    }
    return points;
  };

  const COURSES = [
    { id: "ㄱ", level: "쉬움", width: .27, points: line([12,12],[88,12],[88,88]) },
    { id: "ㄴ", level: "쉬움", width: .26, points: line([12,12],[12,88],[88,88]) },
    { id: "ㄷ", level: "쉬움", width: .25, points: line([88,12],[12,12],[12,88],[88,88]) },
    { id: "ㄹ", level: "보통", width: .225, points: line([12,12],[88,12],[88,46],[14,46],[30,88],[88,88]) },
    { id: "ㅁ", level: "보통", width: .23, points: line([12,12],[88,12],[88,88],[12,88],[12,34]) },
    { id: "ㅂ", level: "어려움", width: .215, points: line([12,12],[12,88],[88,88],[88,12],[70,12],[70,50],[28,50]) },
    { id: "ㅅ", level: "어려움", width: .205, points: line([55,8],[12,90],[50,56],[90,90]) },
    { id: "ㅇ", level: "어려움", width: .215, points: circleCourse() }
  ];

  let activeCourse = null;
  let geometry = null;
  let runActive = false;
  let complete = false;
  let hintTimer = null;

  // 손가락을 뗀 뒤 이어서 시작할 마지막 색칠 지점.
  let hasProgress = false;
  let liftPaused = false;
  let resumePoint = null;

  // 소리가 끊긴 동안에는 실제 손가락 이동을 무시하고,
  // 마지막으로 칠한 가상 커서 위치를 보존한다.
  let resumeMode = false;
  let rawPointer = null;
  let virtualPoint = null;
  let previousVoiceActive = false;
  const syntheticPointerEvents = new WeakSet();

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function distanceToSegment(point, from, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const lengthSquared = dx * dx + dy * dy;
    if (!lengthSquared) return distance(point, from);
    const t = clamp(((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared, 0, 1);
    return Math.hypot(point.x - (from.x + t * dx), point.y - (from.y + t * dy));
  }

  function distanceToCourse(point) {
    if (!geometry?.points?.length) return Infinity;
    let minimum = Infinity;
    for (let i = 1; i < geometry.points.length; i++) {
      minimum = Math.min(minimum, distanceToSegment(point, geometry.points[i - 1], geometry.points[i]));
    }
    return minimum;
  }

  function transformedGeometry(course) {
    const rect = window.SoundDraw.getStageRect();
    const usableWidth = Math.max(180, rect.width - 42);
    const usableHeight = Math.max(180, rect.height - 118);
    const size = Math.min(usableWidth, usableHeight);
    const x = (rect.width - size) / 2;
    const y = (rect.height - size) / 2 + 14;
    const points = course.points.map(([px, py]) => ({
      x: x + px / 100 * size,
      y: y + py / 100 * size
    }));
    const corridorWidth = clamp(size * course.width, 62, 100);
    const markerRadius = clamp(corridorWidth * .32, 18, 28);
    return {
      width: rect.width,
      height: rect.height,
      dpr: window.SoundDraw.getDpr(),
      size,
      points,
      corridorWidth,
      markerRadius,
      start: points[0],
      goal: points[points.length - 1]
    };
  }

  function strokeCourse(ctx, points) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.stroke();
  }

  function resizeCourseCanvas() {
    const rect = window.SoundDraw.getStageRect();
    const dpr = window.SoundDraw.getDpr();
    courseCanvas.width = Math.round(rect.width * dpr);
    courseCanvas.height = Math.round(rect.height * dpr);
    courseCanvas.style.width = rect.width + "px";
    courseCanvas.style.height = rect.height + "px";
    courseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    courseCtx.clearRect(0, 0, rect.width, rect.height);
  }

  function drawCourse() {
    resizeCourseCanvas();
    if (!activeCourse) return;
    geometry = transformedGeometry(activeCourse);
    const { points, corridorWidth, markerRadius, start, goal } = geometry;

    courseCtx.save();
    courseCtx.lineCap = "round";
    courseCtx.lineJoin = "round";
    courseCtx.strokeStyle = "#27303d";
    courseCtx.lineWidth = corridorWidth + 10;
    strokeCourse(courseCtx, points);
    courseCtx.strokeStyle = "#edf0f4";
    courseCtx.lineWidth = corridorWidth;
    strokeCourse(courseCtx, points);
    courseCtx.setLineDash([9, 11]);
    courseCtx.strokeStyle = "rgba(89,99,113,.35)";
    courseCtx.lineWidth = 2;
    strokeCourse(courseCtx, points);
    courseCtx.setLineDash([]);

    courseCtx.fillStyle = "#78c442";
    courseCtx.beginPath();
    courseCtx.arc(start.x, start.y, markerRadius, 0, Math.PI * 2);
    courseCtx.fill();
    courseCtx.strokeStyle = "rgba(255,255,255,.95)";
    courseCtx.lineWidth = 3;
    courseCtx.stroke();

    courseCtx.fillStyle = "#ff5148";
    courseCtx.beginPath();
    courseCtx.arc(goal.x, goal.y, markerRadius, 0, Math.PI * 2);
    courseCtx.fill();
    courseCtx.stroke();
    courseCtx.restore();
  }

  function showHint(message, type = "", duration = 0) {
    clearTimeout(hintTimer);
    gameHint.textContent = message;
    gameHint.className = type || "";
    gameHint.classList.remove("hidden");
    if (duration) {
      hintTimer = setTimeout(() => gameHint.classList.add("hidden"), duration);
    }
  }

  function flashCourse() {
    courseCanvas.classList.remove("courseFlash");
    void courseCanvas.offsetWidth;
    courseCanvas.classList.add("courseFlash");
  }

  function resetResumeControl() {
    resumeMode = false;
    rawPointer = null;
    virtualPoint = null;
  }

  function resetProgress() {
    hasProgress = false;
    liftPaused = false;
    resumePoint = geometry?.start ? { ...geometry.start } : null;
  }

  function resetAttempt(clear = true) {
    runActive = false;
    complete = false;
    resetResumeControl();
    resetProgress();
    if (clear) window.SoundDraw.clearCanvas(false);
    showHint("커서를 초록점에 맞추세요");
  }

  async function selectCourse(courseId) {
    activeCourse = COURSES.find(course => course.id === courseId) || COURSES[0];
    runActive = false;
    complete = false;
    resetResumeControl();
    document.body.classList.add("gameMode");
    courseMenu.classList.remove("hidden");
    courseMenu.textContent = `${activeCourse.id} 코스`;
    coursePicker.classList.add("hidden");
    gameResult.classList.add("hidden");
    startLayer.classList.add("hidden");
    window.SoundDraw.clearCanvas(false);
    drawCourse();
    resetProgress();
    showHint("커서를 초록점에 맞추세요");
    const started = await window.SoundDraw.startMicrophone();
    if (!started) {
      startLayer.classList.remove("hidden");
      coursePicker.classList.add("hidden");
    }
  }

  function miniPreview(course) {
    const points = course.points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    const start = course.points[0];
    const goal = course.points[course.points.length - 1];
    const width = Math.max(12, course.width * 58);
    return `
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <polyline points="${points}" fill="none" stroke="#27303d" stroke-width="${width + 4}" stroke-linecap="round" stroke-linejoin="round"/>
        <polyline points="${points}" fill="none" stroke="#edf0f4" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="${start[0]}" cy="${start[1]}" r="5.5" fill="#78c442"/>
        <circle cx="${goal[0]}" cy="${goal[1]}" r="5.5" fill="#ff5148"/>
      </svg>`;
  }

  function populateCourseGrid() {
    courseGrid.innerHTML = COURSES.map(course => `
      <button class="courseCard" type="button" data-course="${course.id}">
        ${miniPreview(course)}
        <span>${course.id}</span>
        <small>${course.level}</small>
      </button>`).join("");
    courseGrid.querySelectorAll("[data-course]").forEach(button => {
      button.addEventListener("click", () => selectCourse(button.dataset.course));
    });
  }

  function openPicker() {
    coursePicker.classList.remove("hidden");
  }

  function closePicker() {
    coursePicker.classList.add("hidden");
    if (!activeCourse) startLayer.classList.remove("hidden");
  }

  function showSuccess() {
    complete = true;
    runActive = false;
    liftPaused = false;
    resetResumeControl();
    showHint("도착!", "success", 900);
    gameResultText.textContent = `${activeCourse.id} 코스를 완주했어요.`;
    setTimeout(() => gameResult.classList.remove("hidden"), 320);
  }

  function deactivate() {
    activeCourse = null;
    geometry = null;
    runActive = false;
    complete = false;
    resetResumeControl();
    resetProgress();
    document.body.classList.remove("gameMode");
    courseMenu.classList.add("hidden");
    coursePicker.classList.add("hidden");
    gameResult.classList.add("hidden");
    gameHint.classList.add("hidden");
    resizeCourseCanvas();
    window.SoundDraw?.clearCanvas(false);
  }

  const gameApi = {
    get active() { return Boolean(activeCourse); },
    deactivate,
    onPointerDown(point, brushSize) {
      if (!activeCourse || !geometry || complete) return !complete;

      if (liftPaused && hasProgress && resumePoint) {
        const resumeTolerance = Math.max(22, brushSize * .75);
        if (distance(point, resumePoint) > resumeTolerance) {
          showHint("마지막으로 색칠한 끝부분을 터치하세요", "warning", 1500);
          flashCourse();
          return false;
        }

        // 이어 그릴 때는 실제 터치 좌표를 마지막 색칠 지점에 맞춘다.
        point.x = resumePoint.x;
        point.y = resumePoint.y;
        runActive = true;
        liftPaused = false;
        resetResumeControl();
        showHint("마지막 지점부터 이어서 진행하세요", "", 1300);
        return true;
      }

      const startTolerance = geometry.markerRadius + Math.max(8, brushSize * .25);
      if (distance(point, geometry.start) > startTolerance) {
        showHint("커서를 초록점에 맞추고 시작하세요", "warning", 1300);
        flashCourse();
        return false;
      }

      point.x = geometry.start.x;
      point.y = geometry.start.y;
      window.SoundDraw.clearCanvas(false);
      runActive = true;
      complete = false;
      resetResumeControl();
      resetProgress();
      showHint("소리 크기를 조절하며 빨간점까지 이동하세요", "", 1800);
      return true;
    },
    canDraw(point, brushSize) {
      if (!activeCourse) return true;
      if (!runActive || complete || !geometry) return false;

      const brushRadius = brushSize / 2;
      const safeRadius = geometry.corridorWidth / 2 - brushRadius;
      if (safeRadius < 2 || distanceToCourse(point) > safeRadius + 2) {
        runActive = false;
        resetResumeControl();
        resetProgress();
        window.SoundDraw.cancelStroke();
        window.SoundDraw.clearCanvas(false);
        showHint("벽에 닿았어요. 초록점에서 다시 시작하세요", "warning", 1800);
        flashCourse();
        return false;
      }

      hasProgress = true;
      resumePoint = { ...point };

      const goalTolerance = geometry.markerRadius + Math.max(5, brushRadius * .35);
      if (distance(point, geometry.goal) <= goalTolerance) {
        showSuccess();
      }
      return true;
    },
    onPointerUp() {
      if (!activeCourse || complete) return;
      if (!runActive) return;

      runActive = false;
      resetResumeControl();
      if (hasProgress && resumePoint) {
        liftPaused = true;
        showHint("마지막으로 색칠한 끝부분을 터치해 이어가세요", "", 2200);
      } else {
        liftPaused = false;
        showHint("커서를 초록점에 맞추세요", "warning", 1500);
      }
    },
    onClear() {
      if (activeCourse) resetAttempt(false);
    }
  };

  window.SoundDrawGame = gameApi;
  populateCourseGrid();

  // 무음 중에는 원래 pointermove가 app.js에 전달되지 않도록 막는다.
  // 소리가 돌아오면 마지막 칠한 위치를 가상 커서로 유지하고,
  // 이후 손가락의 상대 이동량만 적용해 그 지점부터 자연스럽게 이어간다.
  stage.addEventListener("pointermove", event => {
    if (syntheticPointerEvents.has(event)) return;
    if (!activeCourse || !runActive || complete) return;

    const state = window.SoundDraw.getState();
    if (!resumeMode && state.voiceActive) return;

    event.preventDefault();
    event.stopImmediatePropagation();

    const raw = { x: event.clientX, y: event.clientY };
    if (!rawPointer) {
      rawPointer = raw;
      return;
    }

    if (!state.voiceActive) {
      rawPointer = raw;
      return;
    }

    if (!virtualPoint) virtualPoint = { ...state.touchPoint };
    const rect = window.SoundDraw.getStageRect();
    virtualPoint = {
      x: clamp(virtualPoint.x + raw.x - rawPointer.x, 0, rect.width),
      y: clamp(virtualPoint.y + raw.y - rawPointer.y, 0, rect.height)
    };
    rawPointer = raw;

    const synthetic = new PointerEvent("pointermove", {
      bubbles: true,
      cancelable: true,
      composed: true,
      pointerId: event.pointerId,
      pointerType: "mouse",
      isPrimary: event.isPrimary,
      buttons: event.buttons || 1,
      button: 0,
      pressure: event.pressure,
      clientX: rect.left + virtualPoint.x,
      clientY: rect.top + virtualPoint.y
    });
    syntheticPointerEvents.add(synthetic);
    stage.dispatchEvent(synthetic);
  }, { capture: true, passive: false });

  stage.addEventListener("pointerdown", () => {
    resetResumeControl();
    previousVoiceActive = window.SoundDraw.getState().voiceActive;
  }, { capture: true });

  stage.addEventListener("pointerup", resetResumeControl, { capture: true });
  stage.addEventListener("pointercancel", resetResumeControl, { capture: true });

  function monitorVoiceState() {
    const state = window.SoundDraw.getState();
    if (activeCourse && runActive && !complete) {
      if (previousVoiceActive && !state.voiceActive) {
        resumeMode = true;
        rawPointer = null;
        virtualPoint = resumePoint ? { ...resumePoint } : { ...state.touchPoint };
        showHint("소리가 멈췄어요. 마지막 지점에서 이어집니다", "", 1300);
      }
    } else {
      resetResumeControl();
    }
    previousVoiceActive = state.voiceActive;
    requestAnimationFrame(monitorVoiceState);
  }
  requestAnimationFrame(monitorVoiceState);

  $("startGame").addEventListener("click", () => {
    startLayer.classList.add("hidden");
    openPicker();
  });
  $("closeCoursePicker").addEventListener("click", closePicker);
  courseMenu.addEventListener("click", openPicker);
  $("retryCourse").addEventListener("click", () => {
    gameResult.classList.add("hidden");
    resetAttempt(true);
  });
  $("nextCourse").addEventListener("click", () => {
    gameResult.classList.add("hidden");
    openPicker();
  });
  $("exitGame").addEventListener("click", () => {
    window.SoundDraw.stopMicrophone(false);
    deactivate();
    startLayer.classList.remove("hidden");
  });

  addEventListener("sounddraw:resize", () => {
    if (activeCourse) {
      drawCourse();
      if (!hasProgress) resumePoint = { ...geometry.start };
    } else {
      resizeCourseCanvas();
    }
  });
  resizeCourseCanvas();
})();
