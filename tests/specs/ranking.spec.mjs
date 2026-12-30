import { test, expect } from "../lib/fixtures.mjs";
import { tapOrClick } from "../lib/app.mjs";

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
