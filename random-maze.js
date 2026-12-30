(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const stage = $("stage");
  const courseCanvas = $("courseCanvas");
  const courseCtx = courseCanvas.getContext("2d");
  const startLayer = $("startLayer");
  const difficultyLayer = $("mazeDifficulty");
  const mazeResult = $("mazeResult");
  const mazeResultText = $("mazeResultText");
  const mazeMenu = $("mazeMenu");
  const gameHint = $("gameHint");

  const practiceGame = window.SoundDrawGame;
  const syntheticPointerEvents = new WeakSet();
  const maskCanvas = document.createElement("canvas");
  const maskCtx = maskCanvas.getContext("2d", { willReadFrequently: true });

  const DIRS = [
    { dr: -1, dc: 0, bit: 1, opposite: 4 },
    { dr: 0, dc: 1, bit: 2, opposite: 8 },
    { dr: 1, dc: 0, bit: 4, opposite: 1 },
    { dr: 0, dc: -1, bit: 8, opposite: 2 }
  ];

  const DIFFICULTIES = {
    easy: {
      key: "easy",
      label: "쉬움",
      rows: 8,
      cols: 6,
      corridorRatio: .72,
      minCorridor: 27,
      maxCorridor: 46,
      attempts: 8,
      rank: .18
    },
    normal: {
      key: "normal",
      label: "보통",
      rows: 11,
      cols: 8,
      corridorRatio: .60,
      minCorridor: 21,
      maxCorridor: 38,
      attempts: 11,
      rank: .56
    },
    hard: {
      key: "hard",
      label: "어려움",
      rows: 14,
      cols: 10,
      corridorRatio: .50,
      minCorridor: 16,
      maxCorridor: 30,
      attempts: 15,
      rank: .94
    }
  };

  // 미로 코드: 난이도 글자(E·N·H) + Crockford base32 5글자(25비트 씨앗). I·L·O·U는 쓰지 않는다.
  const CODE_LETTERS = { easy: "E", normal: "N", hard: "H" };
  const CODE_DIFFICULTIES = { E: "easy", N: "normal", H: "hard" };
  const BASE32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const SEED_MASK = 0x1FFFFFF;
  const CODE_PATTERN = /^[ENH][0-9A-HJKMNP-TV-Z]{5}$/;

  let active = false;
  let runActive = false;
  let complete = false;
  let hasProgress = false;
  let lastPaintedPoint = null;
  let currentDifficulty = "easy";
  let mazeModel = null;
  let mazeCode = "";
  let mazeSource = "random";
  let geometry = null;
  let maskData = null;
  let hintTimer = null;

  let resumeMode = false;
  let rawPointer = null;
  let virtualPoint = null;
  let previousVoiceActive = false;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  // 같은 씨앗이면 같은 미로가 나오도록 Math.random 대신 씨앗 난수(mulberry32)를 쓴다.
  function seededRandom(seed) {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6D2B79F5) >>> 0;
      let value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randomSeed() {
    const values = new Uint32Array(1);
    if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(values);
    else values[0] = Math.floor(Math.random() * 4294967296);
    return values[0] & SEED_MASK;
  }

  function encodeMazeCode(difficultyKey, seed) {
    let code = "";
    for (let shift = 20; shift >= 0; shift -= 5) code += BASE32[(seed >>> shift) & 31];
    return CODE_LETTERS[difficultyKey] + code;
  }

  // 대소문자·공백·하이픈은 무시하고 헷갈리기 쉬운 O→0, I·L→1로 읽는다. 맞지 않으면 null.
  function parseMazeCode(value) {
    const text = String(value || "").toUpperCase().replace(/[\s-]/g, "");
    const code = text.slice(0, 1) + text.slice(1).replace(/O/g, "0").replace(/[IL]/g, "1");
    if (!CODE_PATTERN.test(code)) return null;
    let seed = 0;
    for (const char of code.slice(1)) seed = seed * 32 + BASE32.indexOf(char);
    return { code, difficulty: CODE_DIFFICULTIES[code[0]], seed };
  }

  // 오늘의 미로: 한국 날짜(Asia/Seoul)와 난이도의 FNV-1a 해시가 씨앗이다.
  function seoulDate(now = new Date()) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(now).map(part => [part.type, part.value]));
    return { key: `${parts.year}-${parts.month}-${parts.day}`, month: Number(parts.month), day: Number(parts.day) };
  }

  function dailySeed(difficultyKey, now = new Date()) {
    let hash = 0x811C9DC5;
    for (const char of `${seoulDate(now).key}|${difficultyKey}`) {
      hash ^= char.charCodeAt(0);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash & SEED_MASK;
  }

  function shuffle(items, random) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }

  function cellIndex(row, col, cols) {
    return row * cols + col;
  }

  function createMaze(rows, cols, random) {
    const cells = Array.from({ length: rows * cols }, () => ({ openings: 0, visited: false }));
    const start = { row: Math.floor(random() * rows), col: 0 };
    const stack = [start];
    cells[cellIndex(start.row, start.col, cols)].visited = true;

    while (stack.length) {
      const current = stack[stack.length - 1];
      const candidates = shuffle(DIRS.map(direction => ({ ...direction })), random).filter(direction => {
        const row = current.row + direction.dr;
        const col = current.col + direction.dc;
        return row >= 0 && row < rows && col >= 0 && col < cols &&
          !cells[cellIndex(row, col, cols)].visited;
      });

      if (!candidates.length) {
        stack.pop();
        continue;
      }

      const direction = candidates[0];
      const next = { row: current.row + direction.dr, col: current.col + direction.dc };
      const currentCell = cells[cellIndex(current.row, current.col, cols)];
      const nextCell = cells[cellIndex(next.row, next.col, cols)];
      currentCell.openings |= direction.bit;
      nextCell.openings |= direction.opposite;
      nextCell.visited = true;
      stack.push(next);
    }

    cells.forEach(cell => { delete cell.visited; });
    return { rows, cols, cells, start };
  }

  function neighbors(model, row, col) {
    const cell = model.cells[cellIndex(row, col, model.cols)];
    return DIRS.filter(direction => cell.openings & direction.bit).map(direction => ({
      row: row + direction.dr,
      col: col + direction.dc,
      direction
    }));
  }

  function analyzeMaze(model) {
    const total = model.rows * model.cols;
    const startIndex = cellIndex(model.start.row, model.start.col, model.cols);
    const distances = Array(total).fill(-1);
    const previous = Array(total).fill(null);
    const queue = [model.start];
    distances[startIndex] = 0;

    for (let cursor = 0; cursor < queue.length; cursor++) {
      const current = queue[cursor];
      const currentIndex = cellIndex(current.row, current.col, model.cols);
      for (const next of neighbors(model, current.row, current.col)) {
        const nextIndex = cellIndex(next.row, next.col, model.cols);
        if (distances[nextIndex] !== -1) continue;
        distances[nextIndex] = distances[currentIndex] + 1;
        previous[nextIndex] = currentIndex;
        queue.push({ row: next.row, col: next.col });
      }
    }

    const rightBoundary = Array.from({ length: model.rows }, (_, row) => ({ row, col: model.cols - 1 }));
    rightBoundary.sort((a, b) =>
      distances[cellIndex(b.row, b.col, model.cols)] - distances[cellIndex(a.row, a.col, model.cols)]
    );
    const goal = rightBoundary[0];
    const goalIndex = cellIndex(goal.row, goal.col, model.cols);
    const pathIndices = [];
    let cursor = goalIndex;
    while (cursor !== null) {
      pathIndices.push(cursor);
      if (cursor === startIndex) break;
      cursor = previous[cursor];
    }
    pathIndices.reverse();

    let turns = 0;
    let previousDirection = null;
    for (let i = 1; i < pathIndices.length; i++) {
      const from = pathIndices[i - 1];
      const to = pathIndices[i];
      const fromRow = Math.floor(from / model.cols);
      const fromCol = from % model.cols;
      const toRow = Math.floor(to / model.cols);
      const toCol = to % model.cols;
      const direction = `${Math.sign(toRow - fromRow)},${Math.sign(toCol - fromCol)}`;
      if (previousDirection && direction !== previousDirection) turns++;
      previousDirection = direction;
    }

    let deadEnds = 0;
    for (let row = 0; row < model.rows; row++) {
      for (let col = 0; col < model.cols; col++) {
        if (neighbors(model, row, col).length === 1) deadEnds++;
      }
    }

    const pathLength = distances[goalIndex];
    const complexity = pathLength + turns * 1.8 + deadEnds * .45;
    return { goal, pathLength, turns, deadEnds, complexity };
  }

  function generateMaze(difficultyKey, seed) {
    const profile = DIFFICULTIES[difficultyKey] || DIFFICULTIES.easy;
    const random = seededRandom(seed);
    const candidates = [];
    for (let attempt = 0; attempt < profile.attempts; attempt++) {
      const model = createMaze(profile.rows, profile.cols, random);
      const metrics = analyzeMaze(model);
      candidates.push({ ...model, metrics });
    }
    candidates.sort((a, b) => a.metrics.complexity - b.metrics.complexity);
    const index = Math.round((candidates.length - 1) * profile.rank);
    return candidates[clamp(index, 0, candidates.length - 1)];
  }

  function cellCenter(row, col) {
    return {
      x: geometry.x + (col + .5) * geometry.cellSize,
      y: geometry.y + (row + .5) * geometry.cellSize
    };
  }

  function strokeMazePaths(ctx, strokeStyle, lineWidth) {
    ctx.save();
    ctx.strokeStyle = strokeStyle;
    ctx.fillStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (let row = 0; row < mazeModel.rows; row++) {
      for (let col = 0; col < mazeModel.cols; col++) {
        const center = cellCenter(row, col);
        ctx.beginPath();
        ctx.arc(center.x, center.y, lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();

        const cell = mazeModel.cells[cellIndex(row, col, mazeModel.cols)];
        if ((cell.openings & 2) && col + 1 < mazeModel.cols) {
          const next = cellCenter(row, col + 1);
          ctx.beginPath();
          ctx.moveTo(center.x, center.y);
          ctx.lineTo(next.x, next.y);
          ctx.stroke();
        }
        if ((cell.openings & 4) && row + 1 < mazeModel.rows) {
          const next = cellCenter(row + 1, col);
          ctx.beginPath();
          ctx.moveTo(center.x, center.y);
          ctx.lineTo(next.x, next.y);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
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

  function buildGeometry() {
    const profile = DIFFICULTIES[currentDifficulty];
    const rect = window.SoundDraw.getStageRect();
    const marginX = 18;
    const marginTop = 54;
    const marginBottom = 22;
    const availableWidth = Math.max(180, rect.width - marginX * 2);
    const availableHeight = Math.max(220, rect.height - marginTop - marginBottom);
    const cellSize = Math.min(availableWidth / mazeModel.cols, availableHeight / mazeModel.rows);
    const width = cellSize * mazeModel.cols;
    const height = cellSize * mazeModel.rows;
    const corridorWidth = clamp(
      cellSize * profile.corridorRatio,
      Math.min(profile.minCorridor, cellSize * .76),
      Math.min(profile.maxCorridor, cellSize * .82)
    );
    const x = (rect.width - width) / 2;
    const y = marginTop + (availableHeight - height) / 2;
    geometry = {
      width: rect.width,
      height: rect.height,
      x,
      y,
      mazeWidth: width,
      mazeHeight: height,
      cellSize,
      corridorWidth,
      markerRadius: clamp(corridorWidth * .29, 6, 13),
      start: null,
      goal: null
    };
    geometry.start = cellCenter(mazeModel.start.row, mazeModel.start.col);
    geometry.goal = cellCenter(mazeModel.metrics.goal.row, mazeModel.metrics.goal.col);
  }

  function drawMaze() {
    resizeCourseCanvas();
    if (!active || !mazeModel) return;
    buildGeometry();

    const dpr = window.SoundDraw.getDpr();
    courseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    courseCtx.clearRect(0, 0, geometry.width, geometry.height);
    courseCtx.save();
    courseCtx.fillStyle = "#27303d";
    courseCtx.fillRect(geometry.x, geometry.y, geometry.mazeWidth, geometry.mazeHeight);
    courseCtx.strokeStyle = "#151b24";
    courseCtx.lineWidth = 3;
    courseCtx.strokeRect(geometry.x, geometry.y, geometry.mazeWidth, geometry.mazeHeight);
    strokeMazePaths(courseCtx, "#edf0f4", geometry.corridorWidth);

    courseCtx.fillStyle = "#78c442";
    courseCtx.beginPath();
    courseCtx.arc(geometry.start.x, geometry.start.y, geometry.markerRadius, 0, Math.PI * 2);
    courseCtx.fill();
    courseCtx.strokeStyle = "rgba(255,255,255,.96)";
    courseCtx.lineWidth = 3;
    courseCtx.stroke();

    courseCtx.fillStyle = "#ff5148";
    courseCtx.beginPath();
    courseCtx.arc(geometry.goal.x, geometry.goal.y, geometry.markerRadius, 0, Math.PI * 2);
    courseCtx.fill();
    courseCtx.stroke();
    window.SoundDrawMarkers?.draw(courseCtx, geometry.start, geometry.markerRadius, "start");
    window.SoundDrawMarkers?.draw(courseCtx, geometry.goal, geometry.markerRadius, "goal");
    courseCtx.restore();

    maskCanvas.width = Math.ceil(geometry.width);
    maskCanvas.height = Math.ceil(geometry.height);
    maskCtx.setTransform(1, 0, 0, 1, 0, 0);
    maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    maskCtx.fillStyle = "#000";
    maskCtx.fillRect(0, 0, maskCanvas.width, maskCanvas.height);
    strokeMazePaths(maskCtx, "#fff", geometry.corridorWidth);
    maskData = maskCtx.getImageData(0, 0, maskCanvas.width, maskCanvas.height).data;
  }

  function maskIsOpen(x, y) {
    if (!maskData) return false;
    const px = Math.round(x);
    const py = Math.round(y);
    if (px < 0 || py < 0 || px >= maskCanvas.width || py >= maskCanvas.height) return false;
    return maskData[(py * maskCanvas.width + px) * 4] > 200;
  }

  function circleFits(point, radius) {
    const collisionRadius = Math.max(1, radius + .8);
    if (!maskIsOpen(point.x, point.y)) return false;
    const rings = [collisionRadius * .58, collisionRadius];
    for (const ring of rings) {
      const samples = ring === collisionRadius ? 20 : 10;
      for (let index = 0; index < samples; index++) {
        const angle = Math.PI * 2 * index / samples;
        if (!maskIsOpen(point.x + Math.cos(angle) * ring, point.y + Math.sin(angle) * ring)) {
          return false;
        }
      }
    }
    return true;
  }

  function movementFits(from, to, radius) {
    if (!from) return circleFits(to, radius);
    const length = distance(from, to);
    const step = Math.max(2, Math.min(6, radius * .42));
    const samples = Math.max(1, Math.ceil(length / step));
    for (let index = 1; index <= samples; index++) {
      const point = {
        x: from.x + (to.x - from.x) * index / samples,
        y: from.y + (to.y - from.y) * index / samples
      };
      if (!circleFits(point, radius)) return false;
    }
    return true;
  }

  function showHint(message, type = "", duration = 0) {
    clearTimeout(hintTimer);
    gameHint.textContent = message;
    gameHint.className = type || "";
    gameHint.classList.remove("hidden");
    if (duration) hintTimer = setTimeout(() => gameHint.classList.add("hidden"), duration);
  }

  function flashMaze() {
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
    runActive = false;
    complete = false;
    hasProgress = false;
    lastPaintedPoint = null;
    resetResumeControl();
  }

  // 기록 집계(practice-mode.js)에 시도가 끝났음을 알린다: wall · retry · resize · new · exit
  function emitAttemptReset(reason) {
    dispatchEvent(new CustomEvent("sounddraw:maze-attempt-reset", { detail: { reason } }));
  }

  function resetAttempt(clear = true, reason = "retry", message = "초록점에서 시작하세요") {
    emitAttemptReset(reason);
    resetProgress();
    if (clear) window.SoundDraw.clearCanvas(false);
    showHint(message);
  }

  function failAtWall() {
    emitAttemptReset("wall");
    resetProgress();
    window.SoundDraw.cancelStroke();
    window.SoundDraw.clearCanvas(false);
    showHint("미로 벽에 닿았어요. 초록점에서 다시 시작하세요", "warning", 1800);
    flashMaze();
  }

  function showSuccess() {
    const finishedAt = performance.now();
    complete = true;
    runActive = false;
    resetResumeControl();
    showHint("미로 탈출!", "success", 900);
    const profile = DIFFICULTIES[currentDifficulty];
    const { pathLength, turns, deadEnds } = mazeModel.metrics;
    mazeResultText.textContent = `${mazeSource === "daily" ? "오늘의 " : ""}${profile.label} 미로를 완주했어요. 정답 길이 ${pathLength}칸 · 방향 전환 ${turns}회`;
    $("mazeCodeText").textContent = mazeCode;
    $("mazeCodeStatus").textContent = "";
    // 골에 닿은 순간의 시각과 미로 지표. 결과창은 잠시 뒤에 열린다.
    dispatchEvent(new CustomEvent("sounddraw:maze-goal", {
      detail: { finishedAt, difficulty: profile.key, difficultyLabel: profile.label, pathLength, turns, deadEnds, mazeCode }
    }));
    setTimeout(() => mazeResult.classList.remove("hidden"), 320);
  }

  // seed가 없으면 새 무작위 미로. source: random · daily · code
  function createNewMaze(difficultyKey = currentDifficulty, seed = randomSeed(), source = "random") {
    currentDifficulty = DIFFICULTIES[difficultyKey] ? difficultyKey : "easy";
    emitAttemptReset("new");
    mazeModel = generateMaze(currentDifficulty, seed);
    mazeCode = encodeMazeCode(currentDifficulty, seed);
    mazeSource = source;
    resetProgress();
    window.SoundDraw.clearCanvas(false);
    drawMaze();
    mazeMenu.textContent = `미로 · ${DIFFICULTIES[currentDifficulty].label}`;
    showHint("초록점에서 시작하세요");
  }

  async function startMaze(difficultyKey, seed, source) {
    practiceGame?.deactivate?.();
    active = true;
    document.body.classList.add("gameMode", "mazeMode");
    difficultyLayer.classList.add("hidden");
    mazeResult.classList.add("hidden");
    $("courseMenu")?.classList.add("hidden");
    mazeMenu.classList.remove("hidden");
    startLayer.classList.add("hidden");
    createNewMaze(difficultyKey, seed, source);
    const started = await window.SoundDraw.startMicrophone();
    if (!started) deactivate();
  }

  function openDifficulty() {
    const today = seoulDate();
    $("dailyMazeDate").textContent = `${today.month}월 ${today.day}일`;
    $("mazeCodeError").textContent = "";
    difficultyLayer.classList.remove("hidden");
  }

  function closeDifficulty() {
    difficultyLayer.classList.add("hidden");
    if (!active) startLayer.classList.remove("hidden");
  }

  function deactivate() {
    if (active) emitAttemptReset("exit");
    active = false;
    resetProgress();
    mazeModel = null;
    geometry = null;
    maskData = null;
    document.body.classList.remove("gameMode", "mazeMode");
    mazeMenu.classList.add("hidden");
    difficultyLayer.classList.add("hidden");
    mazeResult.classList.add("hidden");
    gameHint.classList.add("hidden");
    resizeCourseCanvas();
    window.SoundDraw?.clearCanvas(false);
  }

  const mazeGame = {
    get active() { return active; },
    deactivate,
    onPointerDown(point, brushSize) {
      if (!active || !geometry || complete) return !complete;
      const target = hasProgress && lastPaintedPoint ? lastPaintedPoint : geometry.start;
      const tolerance = geometry.markerRadius + Math.max(8, brushSize * .35);
      if (distance(point, target) > tolerance) {
        showHint(
          hasProgress ? "마지막으로 색칠한 끝부분을 다시 터치하세요" : "초록점에 맞추고 시작하세요",
          "warning",
          1500
        );
        flashMaze();
        return false;
      }

      if (!hasProgress) {
        window.SoundDraw.clearCanvas(false);
        lastPaintedPoint = { ...geometry.start };
        hasProgress = true;
      }
      runActive = true;
      complete = false;
      resetResumeControl();
      showHint("소리 크기를 조절하며 빨간점까지 이동하세요", "", 1600);
      return true;
    },
    canDraw(point, brushSize) {
      if (!active) return true;
      if (!runActive || complete || !geometry) return false;
      const brushRadius = brushSize / 2;
      if (brushSize >= geometry.corridorWidth - 2 || !movementFits(lastPaintedPoint, point, brushRadius)) {
        failAtWall();
        return false;
      }
      lastPaintedPoint = { ...point };
      hasProgress = true;
      const goalTolerance = geometry.markerRadius + Math.max(5, brushRadius * .3);
      if (distance(point, geometry.goal) <= goalTolerance) showSuccess();
      return true;
    },
    onPointerUp() {
      if (!active || complete) return;
      if (runActive) {
        runActive = false;
        resetResumeControl();
        window.SoundDraw.cancelStroke();
        showHint("마지막으로 색칠한 끝부분을 다시 터치하세요", "", 1700);
      }
    },
    onClear() {
      if (active) resetAttempt(false);
    }
  };

  window.SoundDrawGame = {
    get active() {
      return mazeGame.active || Boolean(practiceGame?.active);
    },
    // 지금 미로의 코드(미로가 없으면 빈 문자열)
    get mazeCode() {
      return active ? mazeCode : "";
    },
    deactivate() {
      mazeGame.deactivate();
      practiceGame?.deactivate?.();
      document.body.classList.remove("gameMode");
    },
    onPointerDown(point, brushSize) {
      return mazeGame.active
        ? mazeGame.onPointerDown(point, brushSize)
        : practiceGame?.onPointerDown?.(point, brushSize);
    },
    canDraw(point, brushSize) {
      return mazeGame.active
        ? mazeGame.canDraw(point, brushSize)
        : practiceGame?.canDraw?.(point, brushSize);
    },
    onPointerUp(point, brushSize) {
      return mazeGame.active
        ? mazeGame.onPointerUp(point, brushSize)
        : practiceGame?.onPointerUp?.(point, brushSize);
    },
    onClear() {
      if (mazeGame.active) mazeGame.onClear();
      else practiceGame?.onClear?.();
    }
  };

  stage.addEventListener("pointermove", event => {
    if (syntheticPointerEvents.has(event) || !event.isPrimary) return;
    if (!active || !runActive || complete) return;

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

    if (!virtualPoint) virtualPoint = lastPaintedPoint ? { ...lastPaintedPoint } : { ...state.touchPoint };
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

  stage.addEventListener("pointerdown", event => {
    if (!active || !event.isPrimary) return;
    resetResumeControl();
    previousVoiceActive = window.SoundDraw.getState().voiceActive;
  }, { capture: true });
  stage.addEventListener("pointerup", event => {
    if (active && event.isPrimary) resetResumeControl();
  }, { capture: true });
  stage.addEventListener("pointercancel", event => {
    if (active && event.isPrimary) resetResumeControl();
  }, { capture: true });

  function monitorVoiceState() {
    const state = window.SoundDraw.getState();
    if (active && runActive && !complete) {
      if (previousVoiceActive && !state.voiceActive) {
        resumeMode = true;
        rawPointer = null;
        virtualPoint = lastPaintedPoint ? { ...lastPaintedPoint } : { ...state.touchPoint };
        showHint("소리가 멈췄어요. 마지막 지점에서 이어집니다", "", 1300);
      }
    } else {
      resetResumeControl();
    }
    previousVoiceActive = state.voiceActive;
    requestAnimationFrame(monitorVoiceState);
  }
  requestAnimationFrame(monitorVoiceState);

  $("startMaze").addEventListener("click", () => {
    startLayer.classList.add("hidden");
    openDifficulty();
  });
  $("closeMazeDifficulty").addEventListener("click", closeDifficulty);
  difficultyLayer.querySelectorAll("[data-maze-difficulty]").forEach(button => {
    button.addEventListener("click", () => startMaze(button.dataset.mazeDifficulty));
  });
  difficultyLayer.querySelectorAll("[data-daily-difficulty]").forEach(button => {
    const difficulty = button.dataset.dailyDifficulty;
    button.addEventListener("click", () => startMaze(difficulty, dailySeed(difficulty), "daily"));
  });
  $("mazeCodeForm").addEventListener("submit", event => {
    event.preventDefault();
    const parsed = parseMazeCode($("mazeCodeInput").value);
    if (!parsed) {
      $("mazeCodeError").textContent = "미로 코드는 E·N·H 중 한 글자와 숫자·영문 5글자예요(예: E7K2QF).";
      return;
    }
    $("mazeCodeInput").value = parsed.code;
    startMaze(parsed.difficulty, parsed.seed, "code");
  });
  $("copyMazeCode").addEventListener("click", async () => {
    const status = $("mazeCodeStatus");
    try {
      await navigator.clipboard.writeText(mazeCode);
      status.textContent = "복사했어요.";
    } catch (_) {
      const range = document.createRange();
      range.selectNodeContents($("mazeCodeText"));
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      status.textContent = "코드를 길게 눌러 복사해 주세요.";
    }
  });
  mazeMenu.addEventListener("click", openDifficulty);
  $("retryMaze").addEventListener("click", () => {
    mazeResult.classList.add("hidden");
    resetAttempt(true);
  });
  $("newMaze").addEventListener("click", () => {
    mazeResult.classList.add("hidden");
    createNewMaze(currentDifficulty);
  });
  $("changeMazeDifficulty").addEventListener("click", () => {
    mazeResult.classList.add("hidden");
    openDifficulty();
  });
  $("exitMaze").addEventListener("click", () => {
    window.SoundDraw.stopMicrophone(false);
    deactivate();
    document.body.classList.remove("gameMode");
    startLayer.classList.remove("hidden");
  });

  // 진행 중에 무대 크기가 바뀌면 미로 좌표가 달라지므로 기록과 함께 초록점에서 다시 시작한다.
  // 미로 코드·오늘의 미로 계산(화면 상태는 바꾸지 않음)
  window.SoundDrawMaze = {
    codeFor: encodeMazeCode,
    parseCode: parseMazeCode,
    dailyCode: (difficultyKey, now) => encodeMazeCode(difficultyKey, dailySeed(difficultyKey, now)),
    generate: (difficultyKey, seed) => {
      const model = generateMaze(difficultyKey, seed);
      return { rows: model.rows, cols: model.cols, start: { ...model.start }, openings: model.cells.map(cell => cell.openings), metrics: { ...model.metrics } };
    }
  };

  addEventListener("sounddraw:resize", () => {
    if (!active || !mazeModel) return;
    const before = geometry && { width: geometry.width, height: geometry.height };
    drawMaze();
    const resized = before && (Math.abs(geometry.width - before.width) > 2 || Math.abs(geometry.height - before.height) > 2);
    if (resized && hasProgress && !complete) resetAttempt(true, "resize", "화면 크기가 바뀌어 초록점에서 다시 시작해요");
  });
})();
