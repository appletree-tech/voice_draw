import { test, expect } from "../lib/fixtures.mjs";
import { isPhone, tapOrClick } from "../lib/app.mjs";

// 사용자처럼 휠(PC) 또는 손가락 끌기(휴대폰)로 스크롤한다. Playwright의 자동 스크롤은 쓰지 않는다.
async function userScroll(page, testInfo, at, deltaY) {
  if (!isPhone(testInfo)) {
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, deltaY);
    await page.waitForTimeout(400);
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const steps = 12;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x, y: at.y }] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: at.x, y: at.y - deltaY * i / steps }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(600);
}

// 요소 가운데를 실제로 누를 수 있는지(화면 안에 있고 다른 요소에 가리지 않는지)
async function reachable(page, selector) {
  return page.evaluate(selector => {
    const element = document.querySelector(selector);
    const rect = element.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    if (y < 0 || y > innerHeight || x < 0 || x > innerWidth) return false;
    const hit = document.elementFromPoint(x, y);
    return hit === element || element.contains(hit);
  }, selector);
}

const sectionScrollTop = (page, layer) => page.evaluate(layer => document.querySelector(`${layer} > section`).scrollTop, layer);

test.describe("작은 화면의 대화상자", () => {
  test.use({ viewport: { width: 375, height: 560 } });

  test.fail("미로 결과 카드를 스크롤해 아래쪽 버튼까지 누를 수 있다", async ({ page }, testInfo) => {
    await page.goto("/");
    await page.evaluate(() => {
      document.getElementById("startLayer").classList.add("hidden");
      document.getElementById("mazeResultText").textContent =
        "쉬움 미로를 완주했어요. 정답 길이 25칸 · 방향 전환 12회 · 소리 끊김 1회 · 완료 시간 23.4초";
      document.getElementById("mazeResult").classList.remove("hidden");
    });
    expect(await reachable(page, "#saveMazeScore")).toBe(true);
    expect(await reachable(page, "#exitMaze")).toBe(false);

    await userScroll(page, testInfo, { x: 187, y: 400 }, 700);
    expect(await sectionScrollTop(page, "#mazeResult")).toBeGreaterThan(0);
    for (const selector of ["#changeMazeDifficulty", "#exitMaze"]) {
      expect(await reachable(page, selector), selector).toBe(true);
    }
    await tapOrClick(page, "#exitMaze", testInfo);
    await expect(page.locator("#mazeResult")).toBeHidden();
  });
});

test.describe("랭킹 목록", () => {
  const docs = Array.from({ length: 30 }, (_, i) => ({
    uid: `u${i}`, nickname: `플레이어${i + 1}`, difficulty: "easy", soundBreaks: Math.floor(i / 10),
    elapsedMs: 20000 + i * 500, pathLength: 20, turns: 8, deadEnds: 3, createdAt: null
  }));
  test.use({ firestore: { docs } });

  test.fail("30위까지 손으로 스크롤해 볼 수 있다", async ({ page }, testInfo) => {
    await page.goto("/");
    await tapOrClick(page, "#openMazeHub", testInfo);
    await tapOrClick(page, "#openGameMenu", testInfo);
    await tapOrClick(page, "#openRankingFromGameMenu", testInfo);
    await expect(page.locator("#rankingList > li")).toHaveCount(30);
    const box = await page.locator("#rankingLayer > section").boundingBox();
    const at = { x: box.x + box.width / 2, y: box.y + box.height * .8 };
    for (let i = 0; i < 4; i++) await userScroll(page, testInfo, at, 500);
    expect(await sectionScrollTop(page, "#rankingLayer")).toBeGreaterThan(0);
    expect(await reachable(page, "#rankingList > li:last-child")).toBe(true);
    await expect(page.locator("#rankingList > li:last-child")).toContainText("플레이어30");
  });
});
