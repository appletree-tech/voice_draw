// 미로 주행 도우미: 화면 판독 경로(maze-solver.mjs)를 따라 3 px씩 움직인다.
import { expect } from "@playwright/test";
import { appState } from "./app.mjs";

export async function waitVoice(page, active) {
  await expect.poll(async () => (await appState(page)).voiceActive, { intervals: [20], timeout: 4000 }).toBe(active);
}

// 손가락을 댄 채로 400 ms 무음을 넣는다(실제 소리 끊김 1회).
// 무음 동안 제자리에서 살짝 움직였다 되돌려 앱의 이어가기 기준점을 지금 위치로 맞춘다.
export async function insertSilence(page, input, at) {
  await page.evaluate(() => window.__fakeMic.silence(400));
  await waitVoice(page, false);
  await input.move({ x: at.x + .5, y: at.y });
  await input.move(at);
  await waitVoice(page, true);
}

export function stepsAlong(points, stepPx) {
  const steps = [];
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1];
    const to = points[i];
    const count = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / stepPx));
    for (let k = 1; k <= count; k++) steps.push({ x: from.x + (to.x - from.x) * k / count, y: from.y + (to.y - from.y) * k / count });
  }
  return steps;
}

export async function runMaze(page, input, solution, { silences = 0, overshootMs = 300 } = {}) {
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
