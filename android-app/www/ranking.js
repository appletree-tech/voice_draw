import { initializeApp } from "firebase/app";
import {
  getAuth,
  deleteUser,
  signInAnonymously
} from "firebase/auth";
import {
  doc,
  runTransaction,
  writeBatch,
  collection,
  getDocsFromServer,
  getFirestore,
  query,
  serverTimestamp,
  where,
  orderBy,
  limit
} from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyAxTpm6PdoaWfS_tAZp6vjd2rJGz-8T-0M",
  authDomain: "sound-draw-ranking.firebaseapp.com",
  projectId: "sound-draw-ranking",
  storageBucket: "sound-draw-ranking.firebasestorage.app",
  messagingSenderId: "880103811265",
  appId: "1:880103811265:web:f6f5a540576b5594c24c40"
};

let auth;
let db;
function initializeServices() {
  if (auth) return;
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
}
function online() {
  if (!navigator.onLine) throw new Error("OFFLINE");
}
function deadline(promise) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("TIMEOUT")), 12000);
  })]).finally(() => clearTimeout(timer));
}
function watchOperation(promise, onSlow) {
  const timer = setTimeout(onSlow, 12000);
  // A slow mutation is still running: keep the UI lock until it actually settles.
  return Promise.resolve(promise).finally(() => clearTimeout(timer));
}
const readSetting = key => { try { return localStorage.getItem(key); } catch { return null; } };
const writeSetting = (key, value) => { try { localStorage.setItem(key, value); } catch { /* Records remain on Firebase. */ } };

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
let loadGeneration = 0;
let saving = false;
let deleting = false;
const savedAttempts = new Set();

function ensureAuth() {
  if (deleting) throw new Error("DELETING");
  if (window.SoundDrawAudience.get() !== "adult") throw new Error("AGE_RESTRICTED");
  online();
  initializeServices();
  if (authReady) return authReady;
  authReady = (async () => {
    await auth.authStateReady();
    const user = auth.currentUser || (await signInAnonymously(auth)).user;
    $("rankingAccountId").textContent = "삭제 요청용 계정 ID: " + user.uid;
    return user;
  })().finally(() => { authReady = null; });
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
  const generation = ++loadGeneration;
  selectedDifficulty = DIFFICULTY_LABELS[difficulty] ? difficulty : "easy";
  updateDifficultyButtons();
  setRankingStatus(`${DIFFICULTY_LABELS[selectedDifficulty]} 랭킹을 불러오는 중…`);
  rankingList.replaceChildren();

  try {
    if (window.SoundDrawAudience.get() !== "adult") {
      const scores = readLocalRecords().filter(score => score.difficulty === selectedDifficulty);
      scores.sort((a, b) => a.soundBreaks - b.soundBreaks || a.elapsedMs - b.elapsedMs);
      renderScores(scores);
      setRankingStatus("이 기기의 기록이에요. 닉네임과 기록을 서버에 보내지 않습니다.");
      return;
    }
    await watchOperation(ensureAuth(), () => { if (generation === loadGeneration) setRankingStatus("연결에 시간이 걸리고 있어요. 잠시 기다리거나 게임을 계속해 주세요."); });
    if (generation !== loadGeneration) return;
    const snapshot = await deadline(getDocsFromServer(query(
      collection(db, "maze_scores"),
      where("difficulty", "==", selectedDifficulty),
      orderBy("soundBreaks", "asc"), orderBy("elapsedMs", "asc"), orderBy("createdAt", "asc"), limit(30)
    )));
    if (generation !== loadGeneration) return;
    const scores = snapshot.docs.map(document => ({ id: document.id, ...document.data() }));
    scores.sort((left, right) =>
      (Number(left.soundBreaks) || 0) - (Number(right.soundBreaks) || 0) ||
      (Number(left.elapsedMs) || 0) - (Number(right.elapsedMs) || 0) ||
      timestampValue(left.createdAt) - timestampValue(right.createdAt)
    );
    renderScores(scores);
    setRankingStatus(`${DIFFICULTY_LABELS[selectedDifficulty]} · 소리 끊김이 적은 순, 동률이면 빠른 순`);
  } catch (error) {
    if (generation !== loadGeneration) return;
    renderScores([]);
    setRankingStatus("온라인 랭킹을 불러오지 못했어요. 인터넷 연결을 확인하고 잠시 후 다시 시도해 주세요. 게임은 계속할 수 있어요.", "error");
  }
}

async function openRanking(difficulty = selectedDifficulty) {
  const band = await window.SoundDrawAudience.choose();
  if (!band || saving) return;
  updateAudienceUi();
  rankingLayer.classList.remove("hidden");
  loadRanking(difficulty);
}

function closeRanking() {
  ++loadGeneration;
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

  const band = await window.SoundDrawAudience.choose();
  if (!band) return;
  updateAudienceUi();
  if (band === "adult" && !$("rankingConsent").checked) {
    setSaveStatus("닉네임과 기록의 온라인 공개에 동의해 주세요.", "error");
    return;
  }
  if (saving || !latestResult || savedAttempts.has(latestResult.attemptId)) return;

  const result = { ...latestResult };
  saving = true;
  saveMazeScore.disabled = true;
  setSaveStatus("기록을 저장하는 중…");
  try {
    if (band !== "adult") {
      const records = readLocalRecords();
      if (!records.some(record => record.attemptId === result.attemptId)) records.push({ ...result, nickname });
      localStorage.setItem("soundDrawLocalRecords", JSON.stringify(records.slice(-100)));
      savedAttempts.add(result.attemptId);
      setSaveStatus("이 기기에 저장했어요. 온라인으로 전송되지 않습니다.", "success");
      return;
    }
    const slowSave = () => setSaveStatus("저장 요청을 확인하고 있어요. 완료될 때까지 기록 삭제를 잠시 기다려 주세요.");
    const user = await watchOperation(ensureAuth(), slowSave);
    const ref = doc(db, "maze_scores", `${user.uid}_${result.attemptId}`);
    await watchOperation(runTransaction(db, async transaction => {
      const existing = await transaction.get(ref);
      if (existing.exists()) return;
      transaction.set(ref, {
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
    }), slowSave);
    writeSetting("soundDrawRankingNickname", nickname);
    savedAttempts.add(result.attemptId);
    if (result.attemptId === latestResult?.attemptId) setSaveStatus("랭킹에 저장됐어요.", "success");
  } catch (error) {
    if (result.attemptId === latestResult?.attemptId) setSaveStatus(band === "adult" ? "저장을 확인하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요. 같은 기록은 중복 등록되지 않아요." : "기기에 저장하지 못했어요. 저장 공간을 확인하고 다시 시도해 주세요.", "error");
  } finally {
    saving = false;
    saveMazeScore.disabled = savedAttempts.has(latestResult?.attemptId);
  }
}

async function deleteMyRecords() {
  const button = $("deleteMyRecords");
  if (saving || button.disabled) return;
  const adult = window.SoundDrawAudience.get() === "adult";
  if (!confirm(adult ? "이 기기의 익명 계정과 온라인 미로 기록을 모두 삭제할까요? 삭제한 기록은 복구할 수 없습니다." : "이 기기에 저장된 미로 기록을 모두 삭제할까요? 복구할 수 없습니다.")) return;
  button.disabled = true;
  ++loadGeneration;
  saving = true;
  deleting = true;
  try {
    if (!adult) {
      localStorage.removeItem("soundDrawLocalRecords");
      savedAttempts.clear(); latestResult = null;
      renderScores([]); setRankingStatus("이 기기의 기록을 삭제했어요.", "success");
      return;
    }
    online(); initializeServices();
    if (authReady) await authReady.catch(() => {});
    await auth.authStateReady();
    const user = auth.currentUser;
    if (user) {
      while (true) {
        const records = await deadline(getDocsFromServer(query(collection(db, "maze_scores"), where("uid", "==", user.uid), limit(100))));
        if (records.empty) break;
        const batch = writeBatch(db);
        records.docs.forEach(record => batch.delete(record.ref));
        await watchOperation(batch.commit(), () => setRankingStatus("기록 삭제를 확인하고 있어요. 잠시 기다려 주세요."));
      }
      await watchOperation(deleteUser(user), () => setRankingStatus("계정 삭제를 확인하고 있어요. 잠시 기다려 주세요."));
    }
    try { localStorage.removeItem("soundDrawRankingNickname"); } catch { /* Storage may be unavailable. */ }
    rankingNickname.value = "";
    $("rankingAccountId").textContent = "";
    savedAttempts.clear(); latestResult = null;
    setRankingStatus("이 기기의 온라인 기록과 익명 계정을 삭제했어요.", "success");
    rankingList.replaceChildren();
  } catch {
    setRankingStatus("삭제를 완료하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.", "error");
  } finally { button.disabled = false; saving = false; deleting = false; }
}

function readLocalRecords() {
  try {
    const data = JSON.parse(readSetting("soundDrawLocalRecords") || "[]");
    return Array.isArray(data) ? data.filter(item => item && typeof item.nickname === "string" && Number.isFinite(item.elapsedMs) && Number.isFinite(item.soundBreaks)).slice(-100) : [];
  } catch { return []; }
}
function updateAudienceUi() {
  const adult = window.SoundDrawAudience.get() === "adult";
  $("rankingTitle").textContent = adult ? "온라인 미로 랭킹" : "내 기기 미로 기록";
  $("deleteMyRecords").textContent = adult ? "내 온라인 기록·익명 계정 삭제" : "이 기기의 기록 삭제";
  $("rankingConsent").closest("label").classList.toggle("hidden", !adult);
  $("rankingDisclosure").textContent = adult ? "상위 30개 기록 · 닉네임과 게임 기록이 공개됩니다." : "최근 100개까지 이 기기에만 보관합니다. 앱 삭제 시 함께 삭제됩니다.";
}

addEventListener("sounddraw:maze-complete", event => {
  latestResult = event.detail;
  selectedDifficulty = latestResult.difficulty;
  saveMazeScore.disabled = false;
  setSaveStatus("");
  const savedNickname = readSetting("soundDrawRankingNickname");
  if (savedNickname && !rankingNickname.value) rankingNickname.value = savedNickname;
});

$("openRanking")?.addEventListener("click", () => openRanking("easy"));
$("openRankingFromResult")?.addEventListener("click", () => openRanking(latestResult?.difficulty || "easy"));
$("closeRanking")?.addEventListener("click", closeRanking);
saveMazeScore?.addEventListener("click", saveLatestResult);
$("deleteMyRecords")?.addEventListener("click", deleteMyRecords);
rankingNickname?.addEventListener("keydown", event => {
  if (event.key === "Enter") saveLatestResult();
});

document.querySelectorAll("[data-ranking-difficulty]").forEach(button => {
  button.addEventListener("click", () => loadRanking(button.dataset.rankingDifficulty));
});

const savedNickname = readSetting("soundDrawRankingNickname");
if (savedNickname) rankingNickname.value = savedNickname;
