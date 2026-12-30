import { test, expect } from "../lib/fixtures.mjs";
import {
  isPhone, openPracticeCourse, paintedPixels, pointerInput, practicePoints, stageBox, startFreeDraw, waitForVoice
} from "../lib/app.mjs";

// 무대 기준 CSS 픽셀 영역 안에서 칠해진 화소의 경계 상자
async function paintedBox(page, region) {
  return page.evaluate(region => {
    const canvas = document.getElementById("canvas");
    const scale = canvas.width / canvas.getBoundingClientRect().width;
    const [rx, ry, rw, rh] = region.map(value => Math.round(value * scale));
    const width = Math.max(1, Math.min(rw, canvas.width - rx));
    const height = Math.max(1, Math.min(rh, canvas.height - ry));
    if (rx >= canvas.width || ry >= canvas.height) return null;
    const data = canvas.getContext("2d").getImageData(rx, ry, width, height).data;
    let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] > 128) {
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
      }
    }
    if (maxX < 0) return null;
    return {
      x: (rx + minX) / scale, y: (ry + minY) / scale,
      w: (maxX - minX + 1) / scale, h: (maxY - minY + 1) / scale
    };
  }, region);
}

async function dot(page, input, box, x, y) {
  await input.down({ x: box.x + x, y: box.y + y });
  await page.waitForTimeout(250);
  await input.up();
}

test.describe("터치 입력", () => {
  test.fail("두 번째 손가락이 닿아도 두 손가락 사이에 선이 생기지 않는다", async ({ page }, testInfo) => {
    test.skip(!isPhone(testInfo), "실제 멀티터치는 휴대폰 프로젝트에서만 확인한다");
    await page.goto("/");
    await startFreeDraw(page, testInfo);
    await waitForVoice(page);
    const box = await stageBox(page);
    const cdp = await page.context().newCDPSession(page);
    const send = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    const first = { x: box.x + 70, y: box.y + 300, id: 0 };
    const second = { x: box.x + box.width - 70, y: box.y + 300, id: 1 };
    await send("touchStart", [first]);
    for (let i = 1; i <= 5; i++) await send("touchMove", [{ ...first, y: first.y + i * 4 }]);
    await send("touchStart", [{ ...first, y: first.y + 20 }, second]);
    for (let i = 1; i <= 8; i++) await send("touchMove", [{ ...first, y: first.y + 20 + i * 4 }, { ...second, y: second.y + i }]);
    await send("touchEnd", [{ ...first, y: first.y + 52 }]);
    await send("touchEnd", []);
    expect(await paintedPixels(page)).toBeGreaterThan(0);
    // 두 손가락 사이(가운데 띠)는 비어 있어야 한다
    expect(await paintedPixels(page, [140, 200, box.width - 280, 140])).toBe(0);
  });

  test.fail("연습 중 다른 손가락이 잠깐 닿았다 떨어져도 첫 손가락으로 계속 칠한다", async ({ page }, testInfo) => {
    await page.goto("/");
    await openPracticeCourse(page, "ㄱ", testInfo);
    await waitForVoice(page);
    const box = await stageBox(page);
    const [start, corner] = practicePoints(box, [[12, 12], [88, 12]]);
    const input = await pointerInput(page, testInfo);
    await input.down(start);
    const along = t => ({ x: start.x + (corner.x - start.x) * t, y: start.y });
    for (let i = 1; i <= 20; i++) await input.move(along(i / 60));
    const before = await paintedPixels(page);
    // 다른 손(손바닥)이 화면 아래쪽을 잠깐 짚는다: 주 포인터가 아닌 두 번째 포인터
    await page.evaluate(({ x, y }) => {
      const stage = document.getElementById("stage");
      const options = { bubbles: true, cancelable: true, pointerId: 999, pointerType: "touch", isPrimary: false, clientX: x, clientY: y, buttons: 1 };
      stage.dispatchEvent(new PointerEvent("pointerdown", options));
      stage.dispatchEvent(new PointerEvent("pointerup", { ...options, buttons: 0 }));
    }, { x: box.x + 40, y: box.y + box.height - 40 });
    for (let i = 21; i <= 40; i++) await input.move(along(i / 60));
    expect(await paintedPixels(page)).toBeGreaterThan(before + 200);
    expect(await page.locator("#gameHint").textContent()).not.toContain("다시 터치하세요");
    await input.up();
  });

  test.fail("화면 크기가 바뀌어도 그림이 늘어나지 않고, 돌아오면 잘렸던 부분도 그대로다", async ({ page }, testInfo) => {
    await page.goto("/");
    await startFreeDraw(page, testInfo);
    await waitForVoice(page);
    const portrait = page.viewportSize();
    const box = await stageBox(page);
    const input = await pointerInput(page, testInfo);
    const lowY = box.height - 70;
    await dot(page, input, box, 150, 150);
    await dot(page, input, box, 150, lowY);
    const highBefore = await paintedBox(page, [100, 100, 100, 100]);
    const lowBefore = await paintedBox(page, [100, lowY - 50, 100, 100]);
    expect(highBefore).not.toBeNull();
    expect(lowBefore).not.toBeNull();

    // 휴대폰은 가로로 돌리고, PC는 창 높이를 줄인다(둘 다 아래쪽 그림이 화면 밖으로 잘린다)
    const landscape = isPhone(testInfo)
      ? { width: portrait.height, height: portrait.width }
      : { width: portrait.width, height: 450 };
    await page.setViewportSize(landscape);
    await page.waitForTimeout(400);
    const highLandscape = await paintedBox(page, [100, 100, 100, 100]);
    expect(highLandscape, "점이 원래 자리에 있어야 한다").not.toBeNull();
    expect(Math.abs(highLandscape.w - highBefore.w)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(highLandscape.h - highBefore.h)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(highLandscape.x - highBefore.x)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(highLandscape.y - highBefore.y)).toBeLessThanOrEqual(1.5);

    await page.setViewportSize(portrait);
    await page.waitForTimeout(400);
    const highAgain = await paintedBox(page, [100, 100, 100, 100]);
    const lowAgain = await paintedBox(page, [100, lowY - 50, 100, 100]);
    expect(highAgain).not.toBeNull();
    expect(lowAgain, "잘렸던 아래쪽 점이 되살아나야 한다").not.toBeNull();
    for (const [again, before] of [[highAgain, highBefore], [lowAgain, lowBefore]]) {
      for (const key of ["x", "y", "w", "h"]) expect(Math.abs(again[key] - before[key]), key).toBeLessThanOrEqual(1.5);
    }
  });
});
