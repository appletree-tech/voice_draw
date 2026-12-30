import { test, expect } from "../lib/fixtures.mjs";
import { drivePath, openMaze, openPracticeCourse, pointerInput, practicePoints, stageBox, tapOrClick, waitForVoice } from "../lib/app.mjs";
import { solveMaze } from "../lib/maze-solver.mjs";
import { runMaze } from "../lib/maze-run.mjs";

const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem("soundDrawRecords")));

// 결과 카드를 연 뒤 앱이 보내는 것과 같은 완주 이벤트를 보낸다.
async function finishMaze(page, detail) {
  await page.evaluate(detail => {
    document.getElementById("startLayer").classList.add("hidden");
    document.getElementById("mazeResult").classList.remove("hidden");
    dispatchEvent(new CustomEvent("sounddraw:maze-complete", {
      detail: { attemptId: crypto.randomUUID(), difficulty: "easy", difficultyLabel: "쉬움", pathLength: 20, turns: 8, deadEnds: 5, ...detail }
    }));
  }, detail);
}

test.describe("이 기기 안의 기록", () => {
  test("최고 기록은 끊김이 적은 순, 같으면 빠른 순이고 새 최고면 결과 카드에 알린다", async ({ page, context, network }, testInfo) => {
    await page.goto("/");
    await context.setOffline(true);
    await finishMaze(page, { soundBreaks: 2, elapsedMs: 30000 });
    await expect(page.locator("#personalBest")).toHaveText("쉬움 미로 첫 기록이에요!");
    await finishMaze(page, { soundBreaks: 1, elapsedMs: 40000 });
    await expect(page.locator("#personalBest")).toHaveText("개인 최고 기록! 이전 최고: 끊김 2회 · 30.0초");
    await finishMaze(page, { soundBreaks: 1, elapsedMs: 50000 });
    await expect(page.locator("#personalBest")).toBeHidden();
    await finishMaze(page, { difficulty: "hard", soundBreaks: 0, elapsedMs: 90000 });

    const records = await stored(page);
    expect(records.maze.map(item => [item.d, item.b, item.ms])).toEqual([["easy", 2, 30000], ["easy", 1, 40000], ["easy", 1, 50000], ["hard", 0, 90000]]);
    expect(Object.keys(records.maze[0]).sort()).toEqual(["at", "b", "d", "dead", "len", "ms", "turns"]);

    await tapOrClick(page, "#openRecordsFromResult", testInfo);
    await expect(page.locator("#recordsLayer")).toBeVisible();
    await tapOrClick(page, '[data-records-tab="easy"]', testInfo);
    await expect(page.locator(".recordsBest strong")).toHaveText("끊김 1회 · 40.0초");
    await expect(page.locator(".recordsBest")).toContainText("완주 3번");
    await expect(page.locator(".recordsRecent li")).toHaveCount(3);
    await expect(page.locator(".recordsRecent li").first()).toContainText("50.0초");
    await expect(page.locator(".recordsSparkline polyline")).toHaveCount(1);
    await tapOrClick(page, '[data-records-tab="normal"]', testInfo);
    await expect(page.locator(".recordsEmpty")).toContainText("보통 미로 기록이 없어요");
    expect(network.state.external).toEqual([]);
  });

  test("새로 열어도 남아 있고, 게임 메뉴에서 열 수 있으며, 모두 지우면 사라진다", async ({ page }, testInfo) => {
    await page.goto("/");
    await finishMaze(page, { soundBreaks: 3, elapsedMs: 21000 });
    await page.reload();
    await tapOrClick(page, "#openMazeHub", testInfo);
    await tapOrClick(page, "#openRecordsFromHub", testInfo);
    await expect(page.locator(".recordsBest strong")).toHaveText("끊김 3회 · 21.0초");
    page.once("dialog", dialog => dialog.accept());
    await tapOrClick(page, "#clearRecords", testInfo);
    await expect(page.locator("#recordsStatus")).toHaveText("기록을 모두 지웠어요.");
    expect(await stored(page)).toBeNull();
    await expect(page.locator(".recordsEmpty")).toBeVisible();
    await tapOrClick(page, "#closeRecords", testInfo);
    await expect(page.locator("#mazeHub")).toBeVisible();
    await tapOrClick(page, "#openGameMenu", testInfo);
    await expect(page.locator("#openRecordsFromGameMenu")).toBeVisible();
  });

  test("미로 기록은 최근 300개만 남긴다", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => {
      const maze = Array.from({ length: 300 }, (_, i) => ({
        at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(), d: "easy", b: i === 0 ? 99 : 5, ms: 30000, len: 20, turns: 8, dead: 5
      }));
      localStorage.setItem("soundDrawRecords", JSON.stringify({ v: 1, maze, practice: {} }));
    });
    await finishMaze(page, { soundBreaks: 4, elapsedMs: 25000 });
    const records = await stored(page);
    expect(records.maze).toHaveLength(300);
    expect(records.maze.some(item => item.b === 99)).toBe(false);
    expect(records.maze.at(-1)).toMatchObject({ b: 4, ms: 25000 });
  });

  test("연습 코스를 완주하면 도장이 쌓인다(시간·충돌은 남기지 않음)", async ({ page }, testInfo) => {
    await page.goto("/");
    await openPracticeCourse(page, "ㄱ", testInfo);
    await waitForVoice(page);
    const points = practicePoints(await stageBox(page), [[12, 12], [88, 12], [88, 88]]);
    const input = await pointerInput(page, testInfo);
    await input.down(points[0]);
    await drivePath(input, points, { stepPx: 5, delayMs: 4, page });
    await page.waitForTimeout(200);
    await input.up();
    await expect(page.locator("#gameResult")).toBeVisible();
    let records = await stored(page);
    expect(records.practice["ㄱ"]).toMatchObject({ n: 1 });
    expect(Object.keys(records.practice["ㄱ"]).sort()).toEqual(["first", "last", "n"]);
    expect(records.maze).toEqual([]);
    await page.evaluate(() => dispatchEvent(new CustomEvent("sounddraw:practice-complete", { detail: { course: "ㄱ" } })));
    records = await stored(page);
    expect(records.practice["ㄱ"].n).toBe(2);
    await page.evaluate(() => window.SoundDrawRecords.open("practice"));
    await expect(page.locator('.stamp.done[data-course="ㄱ"]')).toContainText("2번");
    await expect(page.locator(".stamp.done")).toHaveCount(1);
  });

  test("실제 미로 완주 값이 그대로 기록된다", async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await page.goto("/");
    await openMaze(page, "easy", testInfo);
    await waitForVoice(page);
    const solution = await solveMaze(page, "easy");
    await page.evaluate(() => {
      window.__completed = [];
      addEventListener("sounddraw:maze-complete", event => window.__completed.push(event.detail));
    });
    await runMaze(page, await pointerInput(page, testInfo), solution, { silences: 1, overshootMs: 100 });
    await expect(page.locator("#mazeResult")).toBeVisible();
    const [detail] = await page.evaluate(() => window.__completed);
    const [record] = (await stored(page)).maze;
    expect(record).toMatchObject({
      d: "easy", b: detail.soundBreaks, ms: detail.elapsedMs, len: solution.pathLength, turns: solution.turns, dead: solution.deadEnds
    });
    expect(record.b).toBe(1);
    await expect(page.locator("#personalBest")).toHaveText("쉬움 미로 첫 기록이에요!");
  });

  test("이 브라우저에서 저장할 수 없으면 결과 카드와 기록 화면에 알린다", async ({ page }, testInfo) => {
    await page.addInitScript(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "soundDrawRecords") throw new DOMException("QuotaExceededError", "QuotaExceededError");
        return original.call(this, key, value);
      };
    });
    await page.goto("/");
    await finishMaze(page, { soundBreaks: 1, elapsedMs: 20000 });
    await expect(page.locator("#personalBest")).toHaveText("이 브라우저에서는 기록을 저장할 수 없어요.");
    await tapOrClick(page, "#openRecordsFromResult", testInfo);
    await expect(page.locator("#recordsStorageNote")).toBeVisible();
  });
});
