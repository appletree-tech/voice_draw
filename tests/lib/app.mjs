// 앱 조작 도우미. 좌표는 모두 화면(뷰포트) CSS 픽셀이고, 커서가 놓일 위치를 뜻한다.
// 휴대폰 프로젝트(hasTouch)는 CDP 터치를 쓰며 손가락을 커서보다 60 px 아래에 놓는다(app.js TOUCH_OFFSET_Y).
import { expect } from "@playwright/test";

export const TOUCH_OFFSET_Y = 60;

export function isPhone(testInfo) {
  return Boolean(testInfo.project.use.hasTouch);
}

export async function pointerInput(page, testInfo) {
  if (!isPhone(testInfo)) {
    return {
      kind: "mouse",
      async down(point) {
        await page.mouse.move(point.x, point.y);
        await page.mouse.down();
      },
      move: point => page.mouse.move(point.x, point.y),
      up: () => page.mouse.up()
    };
  }
  const cdp = await page.context().newCDPSession(page);
  const touchPoint = point => ({ x: point.x, y: point.y + TOUCH_OFFSET_Y, id: 1, radiusX: 6, radiusY: 6, force: 1 });
  return {
    kind: "touch",
    down: point => cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touchPoint(point)] }),
    move: point => cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [touchPoint(point)] }),
    up: () => cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }),
    cdp
  };
}

export async function tapOrClick(page, selector, testInfo) {
  if (isPhone(testInfo)) await page.tap(selector);
  else await page.click(selector);
}

export async function stageBox(page) {
  return page.locator("#stage").boundingBox();
}

export async function appState(page) {
  return page.evaluate(() => window.SoundDraw.getState());
}

export async function waitForVoice(page, active = true, timeout = 5000) {
  await expect.poll(async () => (await appState(page)).voiceActive, { timeout }).toBe(active);
}

export async function startFreeDraw(page, testInfo) {
  await tapOrClick(page, "#startMic", testInfo);
  await expect.poll(async () => (await appState(page)).micRunning).toBe(true);
}

export async function openPracticeCourse(page, course, testInfo) {
  await tapOrClick(page, "#openMazeHub", testInfo);
  await tapOrClick(page, "#openPracticeMenu", testInfo);
  await tapOrClick(page, `[data-course="${course}"]`, testInfo);
  await expect.poll(async () => (await appState(page)).micRunning).toBe(true);
}

export async function openMaze(page, difficulty, testInfo) {
  await tapOrClick(page, "#openMazeHub", testInfo);
  await tapOrClick(page, "#openGameMenu", testInfo);
  await tapOrClick(page, `[data-maze-difficulty="${difficulty}"]`, testInfo);
  await expect(page.locator("body")).toHaveClass(/mazeMode/);
  await expect.poll(async () => (await appState(page)).micRunning).toBe(true);
}

// 그림 캔버스에서 칠해진(알파 > 0) 화소 수. region은 [x, y, w, h] CSS 픽셀(무대 기준).
export async function paintedPixels(page, region = null) {
  return page.evaluate(region => {
    const canvas = document.getElementById("canvas");
    const scale = canvas.width / canvas.getBoundingClientRect().width;
    const [x, y, w, h] = region
      ? region.map(value => Math.round(value * scale))
      : [0, 0, canvas.width, canvas.height];
    const data = canvas.getContext("2d").getImageData(x, y, Math.max(1, w), Math.max(1, h)).data;
    let count = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]) count++;
    return count;
  }, region);
}

// 연습 코스 점([0..100] 좌표)을 화면 좌표로 바꾼다(maze-game.js transformedGeometry와 같은 식).
export function practicePoints(box, coursePoints) {
  const usableWidth = Math.max(180, box.width - 42);
  const usableHeight = Math.max(180, box.height - 118);
  const size = Math.min(usableWidth, usableHeight);
  const left = (box.width - size) / 2;
  const top = (box.height - size) / 2 + 14;
  return coursePoints.map(([px, py]) => ({ x: box.x + left + px / 100 * size, y: box.y + top + py / 100 * size }));
}

// 점 목록을 따라 stepPx 간격으로 움직인다. beforeStep(index)가 있으면 매 걸음 전에 부른다.
export async function drivePath(input, points, { stepPx = 4, delayMs = 0, page = null, beforeStep = null } = {}) {
  let step = 0;
  let last = points[0];
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1];
    const to = points[i];
    const count = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / stepPx));
    for (let k = 1; k <= count; k++) {
      const point = { x: from.x + (to.x - from.x) * k / count, y: from.y + (to.y - from.y) * k / count };
      if (beforeStep) await beforeStep(step, last);
      await input.move(point);
      if (delayMs && page) await page.waitForTimeout(delayMs);
      last = point;
      step++;
    }
  }
  return last;
}

// 테스트 전용으로 document.hidden을 바꾸고 visibilitychange를 보낸다.
export async function setPageHidden(page, hidden) {
  await page.evaluate(hidden => {
    if (hidden) {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    } else {
      delete document.hidden;
      delete document.visibilityState;
    }
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}
