(() => {
  "use strict";

  // 이 기기 안의 기록: 미로 완주 기록(최근 300개)과 연습 도장. localStorage에만 저장하고 어디에도 보내지 않는다.
  // 연습은 README대로 시간·충돌을 남기지 않고 완주 횟수와 날짜만 남긴다.
  const STORAGE_KEY = "soundDrawRecords";
  const MAX_MAZE_RECORDS = 300;
  const DIFFICULTIES = { easy: "쉬움", normal: "보통", hard: "어려움" };
  const PRACTICE_COURSES = ["ㄱ", "ㄴ", "ㄷ", "ㄹ", "ㅁ", "ㅂ", "ㅅ"];

  const $ = id => document.getElementById(id);
  const layer = $("recordsLayer");
  const content = $("recordsContent");
  const storageNote = $("recordsStorageNote");
  const personalBest = $("personalBest");

  let storageError = false;
  let selectedTab = "easy";

  const isCount = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

  function emptyRecords() {
    return { v: 1, maze: [], practice: {} };
  }

  function sanitizeMaze(record) {
    if (!record || !DIFFICULTIES[record.d] || typeof record.at !== "string") return null;
    if (!isCount(record.b, 0, 100000) || !isCount(record.ms, 0, 86400000)) return null;
    const clean = { at: record.at, d: record.d, b: record.b, ms: record.ms };
    for (const key of ["len", "turns", "dead"]) clean[key] = isCount(record[key], 0, 10000) ? record[key] : 0;
    if (typeof record.code === "string" && /^[ENH][0-9A-HJKMNP-TV-Z]{5}$/.test(record.code)) clean.code = record.code;
    return clean;
  }

  function load() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (!parsed || parsed.v !== 1) return emptyRecords();
      const maze = Array.isArray(parsed.maze) ? parsed.maze.map(sanitizeMaze).filter(Boolean).slice(-MAX_MAZE_RECORDS) : [];
      const practice = {};
      for (const [course, stamp] of Object.entries(parsed.practice || {})) {
        if (PRACTICE_COURSES.includes(course) && isCount(stamp?.n, 1, 1e6)) {
          practice[course] = { n: stamp.n, first: String(stamp.first || ""), last: String(stamp.last || "") };
        }
      }
      return { v: 1, maze, practice };
    } catch (_) {
      return emptyRecords();
    }
  }

  function save(records) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
      storageError = false;
    } catch (_) {
      storageError = true;
    }
  }

  const better = (a, b) => a.b - b.b || a.ms - b.ms || a.at.localeCompare(b.at);
  const bestOf = list => list.length ? [...list].sort(better)[0] : null;
  const seconds = ms => `${(ms / 1000).toFixed(1)}초`;
  const localDay = (date = new Date()) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const shortDate = value => {
    const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
    return Number.isNaN(date.getTime()) ? "" : `${date.getMonth() + 1}월 ${date.getDate()}일`;
  };

  function showPersonalBest(message) {
    if (!personalBest) return;
    personalBest.textContent = message;
    personalBest.classList.toggle("hidden", !message);
  }

  function addMazeRecord(detail) {
    if (!detail || !DIFFICULTIES[detail.difficulty]) return;
    const record = sanitizeMaze({
      at: new Date().toISOString(),
      d: detail.difficulty,
      b: detail.soundBreaks,
      ms: detail.elapsedMs,
      len: detail.pathLength,
      turns: detail.turns,
      dead: detail.deadEnds,
      code: detail.mazeCode
    });
    if (!record) return;
    const records = load();
    const previousBest = bestOf(records.maze.filter(item => item.d === record.d));
    // 같은 코드의 미로(오늘의 미로, 코드로 연 미로)를 다시 했을 때 비교할 이전 기록
    const sameMazeBest = record.code ? bestOf(records.maze.filter(item => item.code === record.code)) : null;
    records.maze.push(record);
    if (records.maze.length > MAX_MAZE_RECORDS) records.maze.splice(0, records.maze.length - MAX_MAZE_RECORDS);
    save(records);
    if (storageError) {
      showPersonalBest("이 브라우저에서는 기록을 저장할 수 없어요.");
    } else if (!previousBest) {
      showPersonalBest(`${DIFFICULTIES[record.d]} 미로 첫 기록이에요!`);
    } else if (better(record, previousBest) < 0) {
      showPersonalBest(`개인 최고 기록! 이전 최고: 끊김 ${previousBest.b}회 · ${seconds(previousBest.ms)}`);
    } else if (sameMazeBest) {
      showPersonalBest(better(record, sameMazeBest) < 0
        ? `이 미로 내 기록을 넘었어요! 이전: 끊김 ${sameMazeBest.b}회 · ${seconds(sameMazeBest.ms)}`
        : `이 미로 내 최고: 끊김 ${sameMazeBest.b}회 · ${seconds(sameMazeBest.ms)}`);
    } else {
      showPersonalBest("");
    }
  }

  function addPracticeStamp(course) {
    if (!PRACTICE_COURSES.includes(course)) return;
    const records = load();
    const today = localDay();
    const stamp = records.practice[course] || { n: 0, first: today, last: today };
    records.practice[course] = { n: stamp.n + 1, first: stamp.first || today, last: today };
    save(records);
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // 최근 20번의 소리 끊김 횟수(낮을수록 좋음)
  function sparkline(list) {
    const values = list.slice(-20).map(item => item.b);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 200 48");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("class", "recordsSparkline");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", `최근 ${values.length}번 소리 끊김: ${values.join(", ")}회`);
    const max = Math.max(1, ...values);
    const step = values.length > 1 ? 196 / (values.length - 1) : 0;
    // 끊김이 많을수록 위, 줄어들면 선이 내려간다
    const points = values.map((value, index) => `${(2 + index * step).toFixed(1)},${(44 - (value / max) * 40).toFixed(1)}`);
    const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    line.setAttribute("points", points.join(" "));
    line.setAttribute("vector-effect", "non-scaling-stroke");
    svg.append(line);
    return svg;
  }

  function renderMaze(records, difficulty) {
    const list = records.maze.filter(item => item.d === difficulty);
    const best = bestOf(list);
    if (!best) {
      content.append(element("p", "recordsEmpty", `아직 ${DIFFICULTIES[difficulty]} 미로 기록이 없어요.`));
      return;
    }
    const card = element("div", "recordsBest");
    card.append(
      element("small", "", "최고 기록"),
      element("strong", "", `끊김 ${best.b}회 · ${seconds(best.ms)}`),
      element("small", "", `${shortDate(best.at)} · 완주 ${list.length}번`)
    );
    content.append(card);
    if (list.length > 1) {
      content.append(element("p", "recordsCaption", "최근 끊김 횟수(낮을수록 좋아요)"), sparkline(list));
    }
    const recent = element("ol", "recordsRecent");
    for (const item of list.slice(-10).reverse()) {
      const row = element("li");
      const when = element("span", "", shortDate(item.at));
      if (item.code) when.append(element("small", "recordsCode", ` ${item.code}`));
      row.append(when, element("b", "", `끊김 ${item.b}회`), element("span", "", seconds(item.ms)));
      recent.append(row);
    }
    content.append(element("p", "recordsCaption", "최근 10번"), recent);
  }

  function renderPractice(records) {
    const board = element("div", "stampBoard");
    for (const course of PRACTICE_COURSES) {
      const stamp = records.practice[course];
      const cell = element("div", stamp ? "stamp done" : "stamp");
      cell.dataset.course = course;
      cell.append(element("strong", "", course), element("small", "", stamp ? `${stamp.n}번 · ${shortDate(stamp.first)} 처음` : "아직"));
      board.append(cell);
    }
    content.append(board);
  }

  function render() {
    const records = load();
    content.replaceChildren();
    layer.querySelectorAll("[data-records-tab]").forEach(button => {
      button.classList.toggle("active", button.dataset.recordsTab === selectedTab);
      button.setAttribute("aria-pressed", String(button.dataset.recordsTab === selectedTab));
    });
    if (selectedTab === "practice") renderPractice(records);
    else renderMaze(records, selectedTab);
    storageNote.classList.toggle("hidden", !storageError);
  }

  function openRecords(tab = selectedTab) {
    selectedTab = DIFFICULTIES[tab] || tab === "practice" ? tab : "easy";
    $("recordsStatus").textContent = "";
    render();
    layer.classList.remove("hidden");
  }

  function addMenuButton(id, anchor) {
    if (!anchor) return false;
    const button = element("button", "rankingMenuButton", "내 기록");
    button.id = id;
    button.type = "button";
    anchor.after(button);
    return true;
  }

  // 게임 메뉴와 미로 난이도 화면은 practice-mode.js가 만든 뒤에 버튼을 붙인다.
  function installMenuButtons() {
    const hubReady = $("openRecordsFromHub") || addMenuButton("openRecordsFromHub", document.querySelector("#mazeHub .mazeHubGrid"));
    const gameReady = $("openRecordsFromGameMenu") || addMenuButton("openRecordsFromGameMenu", $("openRankingFromGameMenu"));
    if (!hubReady || !gameReady) {
      requestAnimationFrame(installMenuButtons);
      return;
    }
    $("openRecordsFromHub").addEventListener("click", () => openRecords("easy"));
    $("openRecordsFromGameMenu").addEventListener("click", () => openRecords("easy"));
  }

  let lastDifficulty = "easy";
  addEventListener("sounddraw:maze-complete", event => {
    lastDifficulty = event.detail?.difficulty || lastDifficulty;
    addMazeRecord(event.detail);
  });
  addEventListener("sounddraw:maze-attempt-reset", () => showPersonalBest(""));
  addEventListener("sounddraw:practice-complete", event => addPracticeStamp(event.detail?.course));
  $("openRecordsFromResult")?.addEventListener("click", () => openRecords(lastDifficulty));
  $("closeRecords").addEventListener("click", () => layer.classList.add("hidden"));
  layer.querySelectorAll("[data-records-tab]").forEach(button => {
    button.addEventListener("click", () => {
      selectedTab = button.dataset.recordsTab;
      render();
    });
  });
  $("clearRecords").addEventListener("click", () => {
    if (!confirm("이 기기에 저장된 미로 기록과 연습 도장을 모두 지울까요?")) return;
    try {
      localStorage.removeItem(STORAGE_KEY);
      $("recordsStatus").textContent = "기록을 모두 지웠어요.";
    } catch (_) {
      storageError = true;
    }
    render();
  });
  requestAnimationFrame(installMenuButtons);

  window.SoundDrawRecords = { load, open: openRecords };
})();
