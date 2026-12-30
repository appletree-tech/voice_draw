import { test, expect } from "../lib/fixtures.mjs";
import { openMaze, pointerInput, appState } from "../lib/app.mjs";
import { solveMaze } from "../lib/maze-solver.mjs";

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

async function waitVoice(page, active) {
  await expect.poll(async () => (await appState(page)).voiceActive, { intervals: [20], timeout: 4000 }).toBe(active);
}

// 손가락을 댄 채로 400 ms 무음을 넣는다(실제 소리 끊김 1회).
// 무음 동안 제자리에서 살짝 움직였다 되돌려 앱의 이어가기 기준점을 지금 위치로 맞춘다.
async function insertSilence(page, input, at) {
  await page.evaluate(() => window.__fakeMic.silence(400));
  await waitVoice(page, false);
  await input.move({ x: at.x + .5, y: at.y });
  await input.move(at);
  await waitVoice(page, true);
}

function stepsAlong(points, stepPx) {
  const steps = [];
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1];
    const to = points[i];
    const count = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / stepPx));
    for (let k = 1; k <= count; k++) steps.push({ x: from.x + (to.x - from.x) * k / count, y: from.y + (to.y - from.y) * k / count });
  }
  return steps;
}

async function runMaze(page, input, solution, { silences = 0, overshootMs = 300 } = {}) {
  const points = solution.points.map(point => ({ x: solution.stageLeft + point.x, y: solution.stageTop + point.y }));
  const steps = stepsAlong(points, 3);
  const silenceAt = new Set(Array.from({ length: silences }, (_, i) => Math.round(steps.length * (i + 1) / (silences + 1))));
  await input.down(points[0]);
  let last = points[0];
  for (let index = 0; index < steps.length; index++) {
    if (silenceAt.has(index)) await insertSilence(page, input, last);
    await input.move(steps[index]);
    last = steps[index];
  }
  // 골에 닿은 뒤에도 소리를 내며 손가락이 조금 더 움직이는 자연스러운 동작
  const until = Date.now() + overshootMs;
  for (let i = 0; Date.now() < until; i++) {
    await input.move({ x: last.x + (i % 2 ? 3 : -3), y: last.y + (i % 3) - 1 });
    await page.waitForTimeout(15);
  }
  await input.up();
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
