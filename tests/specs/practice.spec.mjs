import { test, expect } from "../lib/fixtures.mjs";
import { drivePath, openPracticeCourse, pointerInput, practicePoints, stageBox, waitForVoice } from "../lib/app.mjs";

const COURSE_ㄱ = [[12, 12], [88, 12], [88, 88]];

test("ㄱ 연습 코스를 끝까지 따라가면 완주 화면이 뜬다", async ({ page, pageErrors }, testInfo) => {
  await page.goto("/");
  await openPracticeCourse(page, "ㄱ", testInfo);
  await waitForVoice(page);
  const points = practicePoints(await stageBox(page), COURSE_ㄱ);
  const input = await pointerInput(page, testInfo);
  await input.down(points[0]);
  await drivePath(input, points, { stepPx: 5, delayMs: 4, page });
  await page.waitForTimeout(200);
  await input.up();
  await expect(page.locator("#gameResult")).toBeVisible();
  await expect(page.locator("#gameResultText")).toHaveText("ㄱ 코스를 완주했어요.");
  expect(pageErrors).toEqual([]);
});

test("게임 중에는 실행 취소용 PNG 스냅숏을 만들지 않는다", async ({ page }, testInfo) => {
  await page.goto("/");
  await page.evaluate(() => {
    window.__snapshots = 0;
    for (const name of ["toDataURL", "toBlob"]) {
      const original = HTMLCanvasElement.prototype[name];
      HTMLCanvasElement.prototype[name] = function (...args) {
        if (this.id === "canvas") window.__snapshots++;
        return original.apply(this, args);
      };
    }
  });
  await openPracticeCourse(page, "ㄱ", testInfo);
  await waitForVoice(page);
  const [start, corner] = practicePoints(await stageBox(page), [[12, 12], [88, 12]]);
  const input = await pointerInput(page, testInfo);
  await input.down(start);
  for (let i = 1; i <= 20; i++) await input.move({ x: start.x + (corner.x - start.x) * i / 40, y: start.y });
  await input.up();
  expect(await page.evaluate(() => window.__snapshots)).toBe(0);
});
