import { test, expect } from "../lib/fixtures.mjs";
import { openMaze, pointerInput } from "../lib/app.mjs";
import { solveMaze } from "../lib/maze-solver.mjs";
import { runMaze, waitVoice } from "../lib/maze-run.mjs";

// 앱 바깥에서 실제 첫 터치 시각과 골 판정 시각("미로 탈출!" 안내)을 기록한다.
async function installMazeProbes(page) {
  await page.evaluate(() => {
    window.__maze = { events: [], downs: [], goalAt: null };
    addEventListener("sounddraw:maze-complete", event => window.__maze.events.push(event.detail));
    document.addEventListener("pointerdown", () => window.__maze.downs.push(performance.now()), true);
    const hint = document.getElementById("gameHint");
    new MutationObserver(() => {
      if (hint.textContent === "미로 탈출!" && window.__maze.goalAt === null) window.__maze.goalAt = performance.now();
    }).observe(hint, { childList: true, characterData: true, subtree: true });
  });
}

test.describe("랜덤 미로 기록", () => {
  test.describe.configure({ timeout: 90_000 });

  test("완료 시간·소리 끊김·막다른 길을 실제 주행대로 기록한다", async ({ page, pageErrors }, testInfo) => {
    await page.goto("/");
    await page.waitForTimeout(2500); // 메뉴에서 보낸 시간(완료 시간에 들어가면 안 됨)
    await openMaze(page, "easy", testInfo);
    await waitVoice(page, true);
    const solution = await solveMaze(page, "easy");
    expect(solution.ok).toBe(true);
    await installMazeProbes(page);

    await runMaze(page, await pointerInput(page, testInfo), solution, { silences: 3 });
    await expect(page.locator("#mazeResult")).toBeVisible();
    await page.waitForTimeout(300);

    const probe = await page.evaluate(() => window.__maze);
    const trueElapsed = probe.goalAt - probe.downs[0];
    expect(probe.events).toHaveLength(1);
    const result = probe.events[0];
    testInfo.annotations.push({ type: "maze", description: JSON.stringify({
      trueElapsed: Math.round(trueElapsed), elapsedMs: result.elapsedMs, soundBreaks: result.soundBreaks,
      deadEnds: result.deadEnds, solverDeadEnds: solution.deadEnds, pathLength: result.pathLength
    }) });
    expect(Math.abs(result.elapsedMs - trueElapsed)).toBeLessThanOrEqual(50);
    expect(result.soundBreaks).toBe(3);
    expect(result).toMatchObject({
      difficulty: "easy",
      pathLength: solution.pathLength,
      turns: solution.turns,
      deadEnds: solution.deadEnds
    });
    await expect(page.locator("#mazeResultText"))
      .toContainText(`소리 끊김 3회 · 완료 시간 ${(result.elapsedMs / 1000).toFixed(1)}초`);
    expect(pageErrors).toEqual([]);
  });

  test("벽에 닿으면 기록이 처음부터 다시 시작된다", async ({ page }, testInfo) => {
    await page.goto("/");
    await openMaze(page, "easy", testInfo);
    await waitVoice(page, true);
    const solution = await solveMaze(page, "easy");
    await installMazeProbes(page);
    const input = await pointerInput(page, testInfo);

    // 첫 시도: 출발점에서 통로와 수직인 방향으로 벽까지 밀고 나간다
    const start = { x: solution.stageLeft + solution.points[0].x, y: solution.stageTop + solution.points[0].y };
    const next = solution.points[1];
    const dx = Math.sign(next.x - solution.points[0].x);
    const wallDirection = dx ? { x: 0, y: 1 } : { x: 1, y: 0 };
    await input.down(start);
    for (let i = 1; i <= 30; i++) await input.move({ x: start.x + wallDirection.x * i * 2, y: start.y + wallDirection.y * i * 2 });
    await input.up();
    await expect(page.locator("#gameHint")).toContainText("벽에 닿았어요");
    await page.waitForTimeout(1200);

    await page.evaluate(() => { window.__maze.downs = []; });
    await runMaze(page, input, solution, { silences: 1 });
    await expect(page.locator("#mazeResult")).toBeVisible();
    const probe = await page.evaluate(() => window.__maze);
    expect(probe.events).toHaveLength(1);
    expect(Math.abs(probe.events[0].elapsedMs - (probe.goalAt - probe.downs[0]))).toBeLessThanOrEqual(50);
    expect(probe.events[0].soundBreaks).toBe(1);
  });
});
