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
