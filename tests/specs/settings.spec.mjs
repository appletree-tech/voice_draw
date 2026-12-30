import { test, expect } from "../lib/fixtures.mjs";
import {
  appState, isPhone, openMaze, openPracticeCourse, practicePoints, stageBox, startFreeDraw, tapOrClick, waitForVoice
} from "../lib/app.mjs";
import { solveMaze } from "../lib/maze-solver.mjs";

const SIMPLE_COLORS = ["rgb(8 8 8)", "rgb(23 59 143)", "rgb(0 167 199)", "rgb(34 166 91)", "rgb(243 211 59)",
  "rgb(230 75 60)", "rgb(217 108 203)", "rgb(255 255 255)"];

const storedSettings = page => page.evaluate(() => JSON.parse(localStorage.getItem("soundDrawSettings")));

// 연습 중에는 헤더의 코스 메뉴 → × → ×로 메인에 돌아간다
async function leavePractice(page, testInfo) {
  await tapOrClick(page, "#courseMenu", testInfo);
  await tapOrClick(page, "#closeCoursePicker", testInfo);
  await tapOrClick(page, "#closeMazeHub", testInfo);
  await expect(page.locator("#startLayer")).toBeVisible();
}

async function calibrationStep(page, testInfo, gain, expected) {
  await page.evaluate(gain => window.__fakeMic.set({ gain }), gain);
  await page.waitForTimeout(150);
  await tapOrClick(page, "#calibrationAction", testInfo);
  await expect(page.locator("#calibrationPanel")).toHaveAttribute("data-phase", expected.phase, { timeout: 8000 });
  if (expected.step) await expect(page.locator("#calibrationPanel")).toHaveAttribute("data-step", expected.step);
}

// #courseCanvas에서 point를 지나는 세로줄(가로 통로) 또는 가로줄(세로 통로)의 밝은 통로 폭(CSS px)
async function corridorWidthAt(page, point, across = "vertical") {
  return page.evaluate(({ x, y, across }) => {
    const stage = document.getElementById("stage").getBoundingClientRect();
    const canvas = document.getElementById("courseCanvas");
    const scale = canvas.width / stage.width;
    const context = canvas.getContext("2d");
    const vertical = across === "vertical";
    const data = vertical
      ? context.getImageData(Math.round((x - stage.left) * scale), 0, 1, canvas.height).data
      : context.getImageData(0, Math.round((y - stage.top) * scale), canvas.width, 1).data;
    const length = vertical ? canvas.height : canvas.width;
    const centre = Math.round(((vertical ? y - stage.top : x - stage.left)) * scale);
    const light = index => data[index * 4] > 200 && data[index * 4 + 1] > 200 && data[index * 4 + 2] > 200;
    let low = centre;
    let high = centre;
    while (low > 0 && (light(low - 1) || light(low - 2) || light(low - 3))) low--;
    while (high < length - 1 && (light(high + 1) || light(high + 2) || light(high + 3))) high++;
    return (high - low + 1) / scale;
  }, { ...point, across });
}

// 표시(원) 안쪽에 흰 화소가 있는지: 색 말고 모양으로도 출발·도착을 구분한다
async function whitePixelsNear(page, point, radius) {
  return page.evaluate(({ x, y, radius }) => {
    const stage = document.getElementById("stage").getBoundingClientRect();
    const canvas = document.getElementById("courseCanvas");
    const scale = canvas.width / stage.width;
    const size = Math.round(radius * 2 * scale);
    const data = canvas.getContext("2d")
      .getImageData(Math.round((x - stage.left - radius) * scale), Math.round((y - stage.top - radius) * scale), size, size).data;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240) count++;
    return count;
  }, { ...point, radius });
}

test.describe("소리·조작 설정", () => {
  test("설정을 바꾸지 않으면 기본값이고 아무것도 저장하지 않는다", async ({ page }) => {
    await page.goto("/");
    expect(await page.evaluate(() => window.SoundDrawSettings.get())).toEqual({
      v: 1, voice: null, colorMode: "continuous", personalPitch: false, offsetY: 60, wideCourses: false
    });
    expect(await storedSettings(page)).toBeNull();
  });

  test("내 목소리 맞추기는 숫자만 저장하고, 자유 그리기에만 적용되며 랭킹 미로는 기본값을 쓴다", async ({ page, pageErrors }, testInfo) => {
    test.setTimeout(60_000);
    await page.goto("/");
    await startFreeDraw(page, testInfo);
    await tapOrClick(page, "#openSettings", testInfo);
    await tapOrClick(page, "#startCalibration", testInfo);
    await expect(page.locator("#calibrationPanel")).toHaveAttribute("data-step", "quiet");
    await calibrationStep(page, testInfo, 0, { phase: "ready", step: "soft" });
    await calibrationStep(page, testInfo, .02, { phase: "ready", step: "loud" });
    await calibrationStep(page, testInfo, .08, { phase: "summary" });
    await tapOrClick(page, "#calibrationSave", testInfo);
    await expect(page.locator("#voiceProfileStatus")).toContainText("내 목소리에 맞춘 설정");

    const { voice } = await storedSettings(page);
    expect(Object.keys(voice).sort()).toEqual(["at", "floor", "highHz", "loud", "lowHz", "soft"]);
    for (const value of Object.values(voice)) expect(value === null || typeof value === "number").toBe(true);
    expect(voice.floor).toBeCloseTo(.004, 4);
    expect(voice.soft).toBeGreaterThan(.0141 * .9);
    expect(voice.soft).toBeLessThan(.0141 * 1.1);
    expect(voice.loud).toBeGreaterThan(.0566 * .9);
    expect(voice.loud).toBeLessThan(.0566 * 1.1);

    // 자유 그리기: 같은 0.08 입력으로 붓이 최대 크기(46 px)의 90% 이상
    await tapOrClick(page, "#closeSettings", testInfo);
    await expect.poll(async () => (await appState(page)).brushSize, { timeout: 5000 }).toBeGreaterThan(46 * .9);

    // 랭킹 미로: 기본 식 그대로(0.08 입력이면 약 8 px)
    await tapOrClick(page, "#homeMenu", testInfo);
    await openMaze(page, "easy", testInfo);
    await waitForVoice(page);
    await page.waitForTimeout(800);
    const mazeBrush = (await appState(page)).brushSize;
    expect(mazeBrush).toBeLessThan(12);
    expect(mazeBrush).toBeGreaterThan(5);
    await expect(page.locator("#openSettings")).toBeHidden();
    expect(pageErrors).toEqual([]);
  });

  test("단순 색 모드를 고르면 단순 색 중 하나로 그리고, 새로 열어도 유지된다", async ({ page }, testInfo) => {
    await page.goto("/");
    await tapOrClick(page, "#openSettingsFromStart", testInfo);
    await tapOrClick(page, '[data-color-mode="simple"]', testInfo);
    await expect(page.locator('[data-color-mode="simple"]')).toHaveAttribute("aria-pressed", "true");
    await tapOrClick(page, "#closeSettings", testInfo);
    await startFreeDraw(page, testInfo);
    await waitForVoice(page);
    await expect.poll(async () => SIMPLE_COLORS.includes((await appState(page)).brushColor)).toBe(true);
    await expect(page.locator("#status")).toContainText("단순");
    await page.reload();
    expect((await storedSettings(page)).colorMode).toBe("simple");
    await startFreeDraw(page, testInfo);
    await expect(page.locator("#status")).toContainText("단순");
  });

  test("내 음역 색을 켜면 낮은 음은 팔레트 처음 색, 높은 음은 분홍이 된다", async ({ page }, testInfo) => {
    await page.goto("/");
    await page.evaluate(() => window.SoundDrawSettings.set({
      voice: { floor: .004, soft: .014, loud: .056, lowHz: 200, highHz: 400, at: 1 }, personalPitch: true
    }));
    await page.evaluate(() => window.__fakeMic.set({ freq: 200 }));
    await startFreeDraw(page, testInfo);
    await waitForVoice(page);
    await expect.poll(async () => (await appState(page)).brushColor).toBe("rgb(8 8 8)");
    await page.evaluate(() => window.__fakeMic.set({ freq: 400 }));
    await expect.poll(async () => (await appState(page)).brushColor, { timeout: 8000 }).toBe("rgb(217 108 203)");
    // 끄면 절대 음높이 색으로 돌아간다(400 Hz는 노랑과 빨강 사이)
    await page.evaluate(() => window.SoundDrawSettings.set({ personalPitch: false }));
    await expect.poll(async () => (await appState(page)).brushColor, { timeout: 8000 }).not.toBe("rgb(217 108 203)");
  });

  test("커서 높이를 0으로 하면 터치한 곳에 커서가 놓인다", async ({ page }, testInfo) => {
    test.skip(!isPhone(testInfo), "터치 오프셋은 휴대폰 프로젝트에서 확인한다");
    await page.goto("/");
    await startFreeDraw(page, testInfo);
    const box = await stageBox(page);
    const cdp = await page.context().newCDPSession(page);
    const cursorTopAfterTouch = async y => {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + 150, y: box.y + y }] });
      const top = await page.evaluate(() => parseFloat(document.getElementById("cursor").style.top));
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      return top;
    };
    expect(await cursorTopAfterTouch(400)).toBeCloseTo(340, 0);
    await page.evaluate(() => window.SoundDrawSettings.set({ offsetY: 0 }));
    expect(await cursorTopAfterTouch(400)).toBeCloseTo(400, 0);
    expect(await cursorTopAfterTouch(box.height - 5)).toBeCloseTo(box.height - 5, 0);
  });

  test("연습 통로 넓게는 연습 코스만 1.3배로 넓히고 미로는 그대로 둔다", async ({ page }, testInfo) => {
    await page.goto("/");
    await openPracticeCourse(page, "ㄱ", testInfo);
    const [start, corner] = practicePoints(await stageBox(page), [[12, 12], [88, 12]]);
    const middle = { x: (start.x + corner.x) / 2, y: start.y };
    const normal = await corridorWidthAt(page, middle);
    await page.evaluate(() => window.SoundDrawSettings.set({ wideCourses: true }));
    const wide = await corridorWidthAt(page, middle);
    expect(wide / normal).toBeGreaterThan(1.25);
    expect(wide / normal).toBeLessThan(1.35);
    await expect(page.locator("#gameHint")).toContainText("통로를 넓혔어요");
    await expect(page.locator('#courseGrid [data-course="ㄱ"] small')).toContainText("넓게");
    await expect(page.locator('#courseGrid [data-course="ㅇ"]')).toHaveCount(0);

    await leavePractice(page, testInfo);
    await openMaze(page, "easy", testInfo);
    const solution = await solveMaze(page, "easy");
    const [a, b] = solution.points;
    const mazeMiddle = { x: solution.stageLeft + (a.x + b.x) / 2, y: solution.stageTop + (a.y + b.y) / 2 };
    const mazeWide = await page.evaluate(() => window.SoundDrawSettings.get().wideCourses);
    expect(mazeWide).toBe(true);
    const across = Math.abs(a.y - b.y) < 1 ? "vertical" : "horizontal";
    const width = await corridorWidthAt(page, mazeMiddle, across);
    expect(width).toBeGreaterThan(15);
    await page.evaluate(() => window.SoundDrawSettings.set({ wideCourses: false }));
    expect(await corridorWidthAt(page, mazeMiddle, across)).toBeCloseTo(width, 0);
  });

  test("출발점에는 흰 ▶, 도착점에는 흰 ■가 있다(연습·미로)", async ({ page }, testInfo) => {
    await page.goto("/");
    await openPracticeCourse(page, "ㄱ", testInfo);
    const [start, , goal] = practicePoints(await stageBox(page), [[12, 12], [88, 12], [88, 88]]);
    expect(await whitePixelsNear(page, start, 6)).toBeGreaterThan(10);
    expect(await whitePixelsNear(page, goal, 6)).toBeGreaterThan(10);
    await leavePractice(page, testInfo);
    await openMaze(page, "easy", testInfo);
    const solution = await solveMaze(page, "easy");
    expect(solution.ok).toBe(true);
    const mazeStart = { x: solution.stageLeft + solution.points[0].x, y: solution.stageTop + solution.points[0].y };
    const mazeGoal = { x: solution.stageLeft + solution.points.at(-1).x, y: solution.stageTop + solution.points.at(-1).y };
    expect(await whitePixelsNear(page, mazeStart, 4)).toBeGreaterThan(5);
    expect(await whitePixelsNear(page, mazeGoal, 4)).toBeGreaterThan(5);
  });

  test("망가진 저장값은 기본값으로 읽고, 모두 기본값으로 버튼은 저장을 지운다", async ({ page, pageErrors }, testInfo) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem("seeded")) {
        localStorage.setItem("soundDrawSettings", "{not json");
        sessionStorage.setItem("seeded", "1");
      }
    });
    await page.goto("/");
    expect(await page.evaluate(() => window.SoundDrawSettings.get().colorMode)).toBe("continuous");
    await page.evaluate(() => localStorage.setItem("soundDrawSettings", JSON.stringify({ v: 1, offsetY: 33, colorMode: "neon", voice: { floor: -1 } })));
    await page.reload();
    expect(await page.evaluate(() => window.SoundDrawSettings.get())).toMatchObject({ offsetY: 60, colorMode: "continuous", voice: null });
    await page.evaluate(() => window.SoundDrawSettings.set({ wideCourses: true, offsetY: 30 }));
    expect((await storedSettings(page)).offsetY).toBe(30);
    await tapOrClick(page, "#openSettingsFromStart", testInfo);
    await tapOrClick(page, "#resetAllSettings", testInfo);
    expect(await storedSettings(page)).toBeNull();
    await expect(page.locator('[data-offset="60"]')).toHaveAttribute("aria-pressed", "true");
    expect(pageErrors).toEqual([]);
  });

  test("이 브라우저에서 저장할 수 없으면 알리고 이번에만 적용한다", async ({ page }, testInfo) => {
    await page.addInitScript(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "soundDrawSettings") throw new DOMException("QuotaExceededError", "QuotaExceededError");
        return original.call(this, key, value);
      };
    });
    await page.goto("/");
    await tapOrClick(page, "#openSettingsFromStart", testInfo);
    await tapOrClick(page, '[data-color-mode="simple"]', testInfo);
    await expect(page.locator("#settingsStorageNote")).toBeVisible();
    expect(await page.evaluate(() => window.SoundDrawSettings.get().colorMode)).toBe("simple");
  });

  test("맞추는 도중 그만하면 아무것도 저장하지 않고 시작 화면과 마이크를 원래대로 둔다", async ({ page }, testInfo) => {
    await page.goto("/");
    await tapOrClick(page, "#openSettingsFromStart", testInfo);
    await tapOrClick(page, "#startCalibration", testInfo);
    await tapOrClick(page, "#calibrationAction", testInfo);
    await expect(page.locator("#calibrationPanel")).toHaveAttribute("data-phase", "recording");
    await expect.poll(async () => (await appState(page)).micRunning).toBe(true);
    await tapOrClick(page, "#calibrationCancel", testInfo);
    await expect(page.locator("#calibrationPanel")).toBeHidden();
    await expect.poll(async () => (await appState(page)).micRunning).toBe(false);
    expect(await storedSettings(page)).toBeNull();
    await page.waitForTimeout(2500);
    await expect(page.locator("#calibrationPanel")).toBeHidden();
    await tapOrClick(page, "#closeSettings", testInfo);
    await expect(page.locator("#startLayer")).toBeVisible();
  });
});

