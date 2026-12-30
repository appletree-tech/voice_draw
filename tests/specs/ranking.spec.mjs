import { test, expect } from "../lib/fixtures.mjs";
import { tapOrClick } from "../lib/app.mjs";
import { FIREBASE_SDK_PATTERN } from "../lib/firebase-fake.mjs";

const RESULT = {
  attemptId: "attempt-1", difficulty: "easy", difficultyLabel: "쉬움",
  soundBreaks: 2, elapsedMs: 23400, pathLength: 25, turns: 12, deadEnds: 6
};

// 결과 카드를 연 뒤 앱이 보내는 것과 같은 완주 이벤트를 보낸다.
async function showMazeResult(page, detail = RESULT) {
  await page.evaluate(() => {
    document.getElementById("startLayer").classList.add("hidden");
    document.getElementById("mazeResult").classList.remove("hidden");
  });
  await page.waitForTimeout(50);
  await page.evaluate(detail => dispatchEvent(new CustomEvent("sounddraw:maze-complete", { detail })), detail);
}

test.describe("미로 랭킹(가짜 Firestore)", () => {
  test.use({
    firestore: { docs: [
      { uid: "a", nickname: "느림", difficulty: "easy", soundBreaks: 0, elapsedMs: 30000, pathLength: 20, turns: 8, deadEnds: 5 },
      { uid: "b", nickname: "빠름", difficulty: "easy", soundBreaks: 0, elapsedMs: 12000, pathLength: 20, turns: 8, deadEnds: 5 },
      { uid: "c", nickname: "끊김", difficulty: "easy", soundBreaks: 2, elapsedMs: 9000, pathLength: 20, turns: 8, deadEnds: 5 },
      { uid: "d", nickname: "보통기록", difficulty: "normal", soundBreaks: 0, elapsedMs: 9000, pathLength: 30, turns: 12, deadEnds: 9 }
    ] }
  });

  test("소리 끊김이 적은 순, 같으면 빠른 순으로 보여 준다", async ({ page }, testInfo) => {
    await page.goto("/");
    await tapOrClick(page, "#openMazeHub", testInfo);
    await tapOrClick(page, "#openGameMenu", testInfo);
    await tapOrClick(page, "#openRankingFromGameMenu", testInfo);
    await expect(page.locator("#rankingList .rankingPlayer b")).toHaveText(["빠름", "느림", "끊김"]);
    await expect(page.locator("#rankingList .rankingResult small").first()).toHaveText("12.0초");
    await tapOrClick(page, '[data-ranking-difficulty="normal"]', testInfo);
    await expect(page.locator("#rankingList .rankingPlayer b")).toHaveText(["보통기록"]);
  });

  test("기록 저장은 README에 적힌 항목만 maze_scores에 쓴다", async ({ page }, testInfo) => {
    await page.goto("/");
    await showMazeResult(page);
    await page.fill("#rankingNickname", "별빛");
    await tapOrClick(page, "#saveMazeScore", testInfo);
    await expect(page.locator("#rankingSaveStatus")).toHaveText("랭킹에 저장됐어요.");
    const writes = await page.evaluate(() => globalThis.__fb.writes);
    expect(writes).toHaveLength(1);
    expect(writes[0].collection).toBe("maze_scores");
    expect(Object.keys(writes[0].data).sort()).toEqual(
      ["createdAt", "deadEnds", "difficulty", "elapsedMs", "nickname", "pathLength", "soundBreaks", "turns", "uid"]
    );
    expect(writes[0].data).toMatchObject({
      uid: "fake-uid-123", nickname: "별빛", difficulty: "easy",
      soundBreaks: 2, elapsedMs: 23400, pathLength: 25, turns: 12, deadEnds: 6
    });
    expect(await page.evaluate(() => localStorage.getItem("soundDrawRankingNickname"))).toBe("별빛");
  });
});

test.describe("랭킹 클라이언트 보강(P10)", () => {
  const good = { difficulty: "easy", soundBreaks: 1, elapsedMs: 15000, pathLength: 20, turns: 8, deadEnds: 5 };
  test.use({
    firestore: { docs: [
      { ...good, uid: "ok1", nickname: "정상기록" },
      { ...good, uid: "ok2", nickname: "\u202Eesrever\u200B", elapsedMs: 16000 },
      { ...good, uid: "x1", nickname: "음수", soundBreaks: -5, elapsedMs: -1000 },
      { ...good, uid: "x2", nickname: "문자열", soundBreaks: "abc", pathLength: "<b>x</b>" },
      { ...good, uid: "x3", nickname: "아주긴닉네임".repeat(30) },
      { ...good, uid: "x4", nickname: 12345 },
      { ...good, uid: "x5", nickname: "\u200B\u3164 " },
      { ...good, uid: "x6", nickname: "소수시간", elapsedMs: 1234.5 },
      { ...good, uid: "x7", nickname: "빠진항목", deadEnds: undefined },
      { ...good, uid: "x8", nickname: "엄청큼", turns: 1e9 }
    ] }
  });

  test("앱을 열기만 해서는 Firebase SDK를 받지 않고 익명 로그인도 하지 않는다", async ({ page, network }) => {
    await page.goto("/");
    await expect(page.locator("#openMazeHub")).toBeVisible();
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => globalThis.__fb.events)).toEqual([]);
    expect(network.state.external.map(request => request.url())).toEqual([]);
  });

  test("랭킹을 열 때만 SDK를 불러오고, 조회 모양은 그대로이며, 형식이 틀린 문서는 건너뛴다", async ({ page, network }, testInfo) => {
    await page.goto("/");
    await tapOrClick(page, "#openMazeHub", testInfo);
    await tapOrClick(page, "#openGameMenu", testInfo);
    await tapOrClick(page, "#openRankingFromGameMenu", testInfo);
    await expect(page.locator("#rankingList .rankingPlayer b")).toHaveText(["정상기록", "esrever"]);
    const events = await page.evaluate(() => globalThis.__fb.events);
    expect(events).toEqual([
      "initializeApp:sound-draw-ranking", "getAuth", "getFirestore", "signInAnonymously",
      'getDocs:[{"kind":"where","field":"difficulty","op":"==","value":"easy"}]'
    ]);
    expect(network.state.stubbed).toHaveLength(3);
    const names = await page.locator("#rankingList .rankingPlayer b").allTextContents();
    for (const name of names) expect(name).not.toMatch(/[\u0000-\u001F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/);
  });

  test("저장할 때 닉네임을 정리하고, 여러 번 눌러도 한 번만 쓴다", async ({ page }, testInfo) => {
    await page.goto("/");
    await page.evaluate(() => { globalThis.__fb.writeDelayMs = 500; });
    await showMazeResult(page);
    await page.fill("#rankingNickname", "  별\u200B  빛\u202E  ");
    await tapOrClick(page, "#saveMazeScore", testInfo);
    await page.evaluate(() => document.getElementById("saveMazeScore").click());
    await page.press("#rankingNickname", "Enter");
    await expect(page.locator("#rankingSaveStatus")).toHaveText("랭킹에 저장됐어요.");
    await page.press("#rankingNickname", "Enter");
    await expect(page.locator("#rankingSaveStatus")).toHaveText("이 기록은 이미 저장됐어요.");
    const fb = await page.evaluate(() => globalThis.__fb);
    expect(fb.writes).toHaveLength(1);
    expect(fb.events.filter(event => event.startsWith("addDoc:"))).toEqual(["addDoc:maze_scores"]);
    expect(fb.writes[0].data.nickname).toBe("별 빛");
    expect(Object.keys(fb.writes[0].data).sort()).toEqual(
      ["createdAt", "deadEnds", "difficulty", "elapsedMs", "nickname", "pathLength", "soundBreaks", "turns", "uid"]
    );
  });

  test("닉네임은 12자를 넘지 않고 글자 중간에서 자르지 않는다", async ({ page }, testInfo) => {
    await page.goto("/");
    await showMazeResult(page);
    // maxlength를 거치지 않은 값(이모지가 12번째 단위에 걸침)
    await page.evaluate(() => { document.getElementById("rankingNickname").value = "가나다라마바사아자차카🙂"; });
    await tapOrClick(page, "#saveMazeScore", testInfo);
    await expect(page.locator("#rankingSaveStatus")).toHaveText("랭킹에 저장됐어요.");
    const nickname = await page.evaluate(() => globalThis.__fb.writes[0].data.nickname);
    expect(nickname).toBe("가나다라마바사아자차카");
    expect(nickname.length).toBeLessThanOrEqual(12);
  });

  test("보이지 않는 문자만 있는 닉네임은 저장하지 않는다", async ({ page }, testInfo) => {
    await page.goto("/");
    await showMazeResult(page);
    await page.fill("#rankingNickname", "\u200B\u3164\u202E");
    await tapOrClick(page, "#saveMazeScore", testInfo);
    await expect(page.locator("#rankingSaveStatus")).toHaveText("닉네임을 입력해 주세요.");
    expect(await page.evaluate(() => globalThis.__fb.events)).toEqual([]);
  });

  test("오프라인이면 SDK를 부르지 않고 인터넷 연결 안내를 보인다", async ({ page, context, network }, testInfo) => {
    await page.goto("/");
    await context.setOffline(true);
    await tapOrClick(page, "#openMazeHub", testInfo);
    await tapOrClick(page, "#openGameMenu", testInfo);
    await tapOrClick(page, "#openRankingFromGameMenu", testInfo);
    await expect(page.locator("#rankingStatus")).toHaveText("인터넷에 연결되면 랭킹을 볼 수 있어요.");
    expect(network.state.external).toEqual([]);
    await tapOrClick(page, "#closeRanking", testInfo);
    await expect(page.locator("#mazeDifficulty")).toBeVisible();
  });
});

test.describe("SDK를 받지 못할 때", () => {
  test.use({ allowAborted: { patterns: [FIREBASE_SDK_PATTERN] } });

  test("안내를 보이고, 연결되면 다시 불러온다", async ({ page, network }, testInfo) => {
    network.setCdnOnline(false);
    await page.goto("/");
    await tapOrClick(page, "#openMazeHub", testInfo);
    await tapOrClick(page, "#openGameMenu", testInfo);
    await tapOrClick(page, "#openRankingFromGameMenu", testInfo);
    await expect(page.locator("#rankingStatus")).toHaveText("랭킹을 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 열어 주세요.");
    network.setCdnOnline(true);
    await tapOrClick(page, '[data-ranking-difficulty="normal"]', testInfo);
    await expect(page.locator("#rankingStatus")).toHaveText("보통 · 소리 끊김이 적은 순, 동률이면 빠른 순");
  });
});

