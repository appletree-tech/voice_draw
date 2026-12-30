import { test, expect } from "../lib/fixtures.mjs";
import { appState, paintedPixels, pointerInput, stageBox, startFreeDraw, waitForVoice } from "../lib/app.mjs";

async function stroke(input, box, fromX, fromY, toX, toY, steps = 12) {
  const start = { x: box.x + fromX, y: box.y + fromY };
  await input.down(start);
  for (let i = 1; i <= steps; i++) {
    await input.move({ x: start.x + (toX - fromX) * i / steps, y: start.y + (toY - fromY) * i / steps });
  }
  await input.up();
}

// 캔버스 상태를 페이지 안에 저장하고, 저장한 상태와 다른 화소 수를 센다.
// 반투명 가장자리의 premultiplied alpha 반올림(PNG 왕복)은 채널당 3까지 허용한다.
async function rememberCanvas(page) {
  return page.evaluate(() => {
    const canvas = document.getElementById("canvas");
    const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.slice();
    (window.__canvasStates ||= []).push(data);
    return window.__canvasStates.length - 1;
  });
}

async function differingPixels(page, index, tolerance = 3) {
  return page.evaluate(({ index, tolerance }) => {
    const canvas = document.getElementById("canvas");
    const now = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    const saved = window.__canvasStates[index];
    if (saved.length !== now.length) return -1;
    let count = 0;
    for (let i = 0; i < now.length; i += 4) {
      if (Math.abs(now[i] - saved[i]) > tolerance || Math.abs(now[i + 1] - saved[i + 1]) > tolerance ||
          Math.abs(now[i + 2] - saved[i + 2]) > tolerance || Math.abs(now[i + 3] - saved[i + 3]) > tolerance) count++;
    }
    return count;
  }, { index, tolerance });
}

test.describe("자유 그리기", () => {
  test("220 Hz 톤을 소리로 인식하고 음높이를 ±3% 안에서 표시한다", async ({ page, pageErrors }, testInfo) => {
    await page.goto("/");
    await startFreeDraw(page, testInfo);
    await waitForVoice(page);
    await expect.poll(async () => {
      const text = await page.locator("#pitchText").textContent();
      return Math.abs(parseFloat(text) - 220) / 220;
    }).toBeLessThan(.03);
    expect(pageErrors).toEqual([]);
  });

  test("그리기, 실행 취소 3번, PNG 저장", async ({ page }, testInfo) => {
    await page.goto("/");
    await startFreeDraw(page, testInfo);
    await waitForVoice(page);
    const box = await stageBox(page);
    const input = await pointerInput(page, testInfo);

    const states = [await rememberCanvas(page)];
    const strokes = [[60, 200, 260, 220], [80, 320, 300, 380], [120, 450, 280, 470]];
    for (const [x1, y1, x2, y2] of strokes) {
      await stroke(input, box, x1, y1, x2, y2);
      states.push(await rememberCanvas(page));
    }
    expect(await paintedPixels(page)).toBeGreaterThan(1000);
    expect(await differingPixels(page, states[2])).toBeGreaterThan(100);

    const download = page.waitForEvent("download");
    await page.click("#save");
    expect((await download).suggestedFilename()).toMatch(/^sound-draw-.+\.png$/);

    for (let index = 2; index >= 0; index--) {
      await page.click("#undo");
      await expect.poll(() => differingPixels(page, states[index])).toBe(0);
    }
  });

  test("소리가 없으면 터치해도 그리지 않는다", async ({ page }, testInfo) => {
    await page.goto("/");
    await startFreeDraw(page, testInfo);
    await waitForVoice(page);
    await page.evaluate(() => window.__fakeMic.set({ gain: 0 }));
    await waitForVoice(page, false);
    const box = await stageBox(page);
    await stroke(await pointerInput(page, testInfo), box, 60, 250, 300, 300);
    expect(await paintedPixels(page)).toBe(0);
    expect((await appState(page)).micRunning).toBe(true);
  });

  test("770 Hz 이상이면 금색 붓이 된다", async ({ page }, testInfo) => {
    await page.goto("/");
    await startFreeDraw(page, testInfo);
    await page.evaluate(() => window.__fakeMic.set({ freq: 770 }));
    await waitForVoice(page);
    await expect.poll(() => page.evaluate(() => document.querySelector("#preview i").style.background))
      .toContain("linear-gradient");
  });
});
