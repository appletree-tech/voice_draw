import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInAnonymously
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  addDoc,
  collection,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  where
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAxTpm6PdoaWfS_tAZp6vjd2rJGz-8T-0M",
  authDomain: "sound-draw-ranking.firebaseapp.com",
  projectId: "sound-draw-ranking",
  storageBucket: "sound-draw-ranking.firebasestorage.app",
  messagingSenderId: "880103811265",
  appId: "1:880103811265:web:f6f5a540576b5594c24c40"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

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

let authReady = null;
let latestResult = null;
let selectedDifficulty = "easy";
const savedAttempts = new Set();

function ensureAuth() {
  if (auth.currentUser) return Promise.resolve(auth.currentUser);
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

function normalizeNickname(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 12);
}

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
    name.textContent = score.nickname || "이름 없음";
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

  try {
    await ensureAuth();
    const snapshot = await getDocs(query(
      collection(db, "maze_scores"),
      where("difficulty", "==", selectedDifficulty)
    ));
    const scores = snapshot.docs.map(document => ({ id: document.id, ...document.data() }));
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
    setRankingStatus("랭킹을 불러오지 못했어요. Firebase 설정과 Firestore 규칙을 확인해 주세요.", "error");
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

  saveMazeScore.disabled = true;
  setSaveStatus("기록을 저장하는 중…");
  try {
    const user = await ensureAuth();
    await addDoc(collection(db, "maze_scores"), {
      uid: user.uid,
      nickname,
      difficulty: latestResult.difficulty,
      soundBreaks: latestResult.soundBreaks,
      elapsedMs: latestResult.elapsedMs,
      pathLength: latestResult.pathLength,
      turns: latestResult.turns,
      deadEnds: latestResult.deadEnds,
      createdAt: serverTimestamp()
    });
    localStorage.setItem("soundDrawRankingNickname", nickname);
    savedAttempts.add(latestResult.attemptId);
    setSaveStatus("랭킹에 저장됐어요.", "success");
  } catch (error) {
    console.error("Score save failed", error);
    saveMazeScore.disabled = false;
    setSaveStatus("저장하지 못했어요. Firebase 설정과 Firestore 규칙을 확인해 주세요.", "error");
  }
}

addEventListener("sounddraw:maze-complete", event => {
  latestResult = event.detail;
  selectedDifficulty = latestResult.difficulty;
  saveMazeScore.disabled = false;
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
ensureAuth().catch(error => console.error("Anonymous Firebase auth failed", error));
