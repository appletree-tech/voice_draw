// Firebase SDK는 랭킹을 열거나 기록을 저장할 때 처음 불러온다.
// 그리기·연습·미로만 하는 동안에는 Firebase에 접속하지 않고 익명 계정도 만들지 않는다.
const FIREBASE_SDK = "https://www.gstatic.com/firebasejs/11.10.0/";

const firebaseConfig = {
  apiKey: "AIzaSyAxTpm6PdoaWfS_tAZp6vjd2rJGz-8T-0M",
  authDomain: "sound-draw-ranking.firebaseapp.com",
  projectId: "sound-draw-ranking",
  storageBucket: "sound-draw-ranking.firebasestorage.app",
  messagingSenderId: "880103811265",
  appId: "1:880103811265:web:f6f5a540576b5594c24c40"
};

let firebaseReady = null;

function loadFirebase() {
  if (!firebaseReady) {
    firebaseReady = Promise.all([
      import(`${FIREBASE_SDK}firebase-app.js`),
      import(`${FIREBASE_SDK}firebase-auth.js`),
      import(`${FIREBASE_SDK}firebase-firestore.js`)
    ]).then(([appModule, authModule, firestoreModule]) => {
      const app = appModule.initializeApp(firebaseConfig);
      return {
        ...authModule,
        ...firestoreModule,
        auth: authModule.getAuth(app),
        db: firestoreModule.getFirestore(app)
      };
    }).catch(error => {
      firebaseReady = null;
      throw Object.assign(new Error("Firebase SDK를 불러오지 못했어요."), { cause: error, sdkUnavailable: true });
    });
  }
  return firebaseReady;
}

const $ = id => document.getElementById(id);
const rankingLayer = $("rankingLayer");
const rankingList = $("rankingList");
const rankingStatus = $("rankingStatus");
const rankingNickname = $("rankingNickname");
const rankingSaveStatus = $("rankingSaveStatus");
const saveMazeScore = $("saveMazeScore");

const DIFFICULTY_LABELS = {
  easy: "쉬움",
  normal: "보통",
  hard: "어려움"
};
const NICKNAME_MAX = 12;
const OFFLINE_MESSAGE = "인터넷에 연결되면 랭킹을 볼 수 있어요.";
const SDK_FAILED_MESSAGE = "랭킹을 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 열어 주세요.";

let authReady = null;
let latestResult = null;
let selectedDifficulty = "easy";
let saving = false;
const savedAttempts = new Set();

async function ensureAuth() {
  const { auth, onAuthStateChanged, signInAnonymously } = await loadFirebase();
  if (auth.currentUser) return auth.currentUser;
  if (authReady) return authReady;

  authReady = new Promise((resolve, reject) => {
    const unsubscribe = onAuthStateChanged(auth, user => {
      if (!user) return;
      unsubscribe();
      resolve(user);
    });
    signInAnonymously(auth).catch(error => {
      unsubscribe();
      authReady = null;
      reject(error);
    });
  });
  return authReady;
}

// 제어 문자와 보이지 않는 서식 문자(폭 없는 공백, 방향 제어, 한글 채움 문자 등).
// 이모지를 잇는 U+200D와 이체 선택자(U+FE0F 등)는 남긴다.
const INVISIBLE_CHARACTERS = /[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u115F\u1160\u180E\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0]/g;
// 입력 글자 수 제한(maxlength)에 잘려 짝을 잃은 서로게이트
const LONE_SURROGATES = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function cleanNickname(value) {
  return String(value ?? "")
    .replace(LONE_SURROGATES, "")
    .normalize("NFKC")
    .replace(INVISIBLE_CHARACTERS, "")
    .replace(/\s+/g, " ")
    .trim();
}

// 글자(자소 묶음) 중간을 자르지 않고 UTF-16 길이 12 이내로 줄인다.
function limitNickname(value) {
  if (value.length <= NICKNAME_MAX) return value;
  const segments = typeof Intl.Segmenter === "function"
    ? Array.from(new Intl.Segmenter("ko", { granularity: "grapheme" }).segment(value), part => part.segment)
    : Array.from(value);
  let result = "";
  for (const segment of segments) {
    if (result.length + segment.length > NICKNAME_MAX) break;
    result += segment;
  }
  return result.trim();
}

function normalizeNickname(value) {
  return limitNickname(cleanNickname(value));
}

const isCount = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

// 읽어 온 문서 중 형식이 맞는 기록만 보여 준다(음수, 문자열 숫자, 너무 긴 닉네임 등은 건너뜀).
function isValidScore(score, difficulty) {
  if (score?.difficulty !== difficulty || typeof score.nickname !== "string") return false;
  const nickname = cleanNickname(score.nickname);
  return nickname.length >= 1 && nickname.length <= NICKNAME_MAX &&
    isCount(score.soundBreaks, 0, 100000) &&
    isCount(score.elapsedMs, 100, 86400000) &&
    isCount(score.pathLength, 0, 10000) &&
    isCount(score.turns, 0, 10000) &&
    isCount(score.deadEnds, 0, 10000);
}

const isOffline = () => navigator.onLine === false;

function formatSeconds(milliseconds) {
  return `${(Math.max(0, Number(milliseconds) || 0) / 1000).toFixed(1)}초`;
}

function setSaveStatus(message, type = "") {
  rankingSaveStatus.textContent = message;
  rankingSaveStatus.className = `saveStatus ${type}`.trim();
}

function setRankingStatus(message, type = "") {
  rankingStatus.textContent = message;
  rankingStatus.className = `rankingStatus ${type}`.trim();
}

function updateDifficultyButtons() {
  document.querySelectorAll("[data-ranking-difficulty]").forEach(button => {
    button.classList.toggle("active", button.dataset.rankingDifficulty === selectedDifficulty);
  });
}

function timestampValue(value) {
  if (value?.toMillis) return value.toMillis();
  return 0;
}

function renderScores(scores) {
  rankingList.replaceChildren();
  if (!scores.length) {
    const empty = document.createElement("li");
    empty.className = "rankingEmpty";
    empty.textContent = "아직 등록된 기록이 없어요.";
    rankingList.append(empty);
    return;
  }

  scores.slice(0, 30).forEach((score, index) => {
    const item = document.createElement("li");
    item.className = "rankingRow";

    const rank = document.createElement("strong");
    rank.className = "rankingNumber";
    rank.textContent = String(index + 1);

    const player = document.createElement("div");
    player.className = "rankingPlayer";
    const name = document.createElement("b");
    name.textContent = cleanNickname(score.nickname) || "이름 없음";
    const detail = document.createElement("small");
    detail.textContent = `정답 ${score.pathLength || 0}칸 · 방향 전환 ${score.turns || 0}회`;
    player.append(name, detail);

    const result = document.createElement("div");
    result.className = "rankingResult";
    const breaks = document.createElement("b");
    breaks.textContent = `${score.soundBreaks || 0}회`;
    const time = document.createElement("small");
    time.textContent = formatSeconds(score.elapsedMs);
    result.append(breaks, time);

    item.append(rank, player, result);
    rankingList.append(item);
  });
}

async function loadRanking(difficulty = selectedDifficulty) {
  selectedDifficulty = DIFFICULTY_LABELS[difficulty] ? difficulty : "easy";
  updateDifficultyButtons();
  setRankingStatus(`${DIFFICULTY_LABELS[selectedDifficulty]} 랭킹을 불러오는 중…`);
  rankingList.replaceChildren();
  if (isOffline()) {
    setRankingStatus(OFFLINE_MESSAGE, "error");
    return;
  }

  try {
    await ensureAuth();
    const { collection, db, getDocs, query, where } = await loadFirebase();
    const snapshot = await getDocs(query(
      collection(db, "maze_scores"),
      where("difficulty", "==", selectedDifficulty)
    ));
    const scores = snapshot.docs
      .map(document => ({ id: document.id, ...document.data() }))
      .filter(score => isValidScore(score, selectedDifficulty));
    scores.sort((left, right) =>
      (Number(left.soundBreaks) || 0) - (Number(right.soundBreaks) || 0) ||
      (Number(left.elapsedMs) || 0) - (Number(right.elapsedMs) || 0) ||
      timestampValue(left.createdAt) - timestampValue(right.createdAt)
    );
    renderScores(scores);
    setRankingStatus(`${DIFFICULTY_LABELS[selectedDifficulty]} · 소리 끊김이 적은 순, 동률이면 빠른 순`);
  } catch (error) {
    console.error("Ranking load failed", error);
    renderScores([]);
    setRankingStatus(error?.sdkUnavailable
      ? SDK_FAILED_MESSAGE
      : "랭킹을 불러오지 못했어요. Firebase 설정과 Firestore 규칙을 확인해 주세요.", "error");
  }
}

function openRanking(difficulty = selectedDifficulty) {
  rankingLayer.classList.remove("hidden");
  loadRanking(difficulty);
}

function closeRanking() {
  rankingLayer.classList.add("hidden");
}

async function saveLatestResult() {
  if (saving) return;
  if (!latestResult) {
    setSaveStatus("먼저 미로를 완주해 주세요.", "error");
    return;
  }
  if (savedAttempts.has(latestResult.attemptId)) {
    setSaveStatus("이 기록은 이미 저장됐어요.", "success");
    return;
  }

  const nickname = normalizeNickname(rankingNickname.value);
  if (!nickname) {
    rankingNickname.focus();
    setSaveStatus("닉네임을 입력해 주세요.", "error");
    return;
  }

  if (isOffline()) {
    setSaveStatus("인터넷에 연결되면 기록을 저장할 수 있어요.", "error");
    return;
  }

  // 저장이 끝날 때까지 버튼·Enter를 다시 눌러도 한 번만 쓴다.
  const result = latestResult;
  saving = true;
  saveMazeScore.disabled = true;
  rankingNickname.value = nickname;
  setSaveStatus("기록을 저장하는 중…");
  try {
    const user = await ensureAuth();
    const { addDoc, collection, db, serverTimestamp } = await loadFirebase();
    await addDoc(collection(db, "maze_scores"), {
      uid: user.uid,
      nickname,
      difficulty: result.difficulty,
      soundBreaks: result.soundBreaks,
      elapsedMs: result.elapsedMs,
      pathLength: result.pathLength,
      turns: result.turns,
      deadEnds: result.deadEnds,
      createdAt: serverTimestamp()
    });
    savedAttempts.add(result.attemptId);
    try { localStorage.setItem("soundDrawRankingNickname", nickname); } catch (_) {}
    setSaveStatus("랭킹에 저장됐어요.", "success");
  } catch (error) {
    console.error("Score save failed", error);
    saveMazeScore.disabled = false;
    setSaveStatus(error?.sdkUnavailable
      ? "저장하지 못했어요. 인터넷 연결을 확인한 뒤 다시 눌러 주세요."
      : "저장하지 못했어요. Firebase 설정과 Firestore 규칙을 확인해 주세요.", "error");
  } finally {
    saving = false;
  }
}

addEventListener("sounddraw:maze-complete", event => {
  latestResult = event.detail;
  selectedDifficulty = latestResult.difficulty;
  saveMazeScore.disabled = saving;
  setSaveStatus("");
  const savedNickname = localStorage.getItem("soundDrawRankingNickname");
  if (savedNickname && !rankingNickname.value) rankingNickname.value = savedNickname;
});

$("openRanking")?.addEventListener("click", () => openRanking("easy"));
$("openRankingFromResult")?.addEventListener("click", () => openRanking(latestResult?.difficulty || "easy"));
$("closeRanking")?.addEventListener("click", closeRanking);
saveMazeScore?.addEventListener("click", saveLatestResult);
rankingNickname?.addEventListener("keydown", event => {
  if (event.key === "Enter") saveLatestResult();
});

document.querySelectorAll("[data-ranking-difficulty]").forEach(button => {
  button.addEventListener("click", () => loadRanking(button.dataset.rankingDifficulty));
});

const savedNickname = localStorage.getItem("soundDrawRankingNickname");
if (savedNickname) rankingNickname.value = savedNickname;
