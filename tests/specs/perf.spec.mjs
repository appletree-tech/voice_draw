import { test, expect } from "../lib/fixtures.mjs";
import { stageBox, startFreeDraw, waitForVoice } from "../lib/app.mjs";

test.describe("획 시작 성능", () => {
  test("CPU 6배 감속에서도 획을 시작할 때 50 ms 넘는 긴 작업이 없다", async ({ page }, testInfo) => {
    // 저사양 휴대폰 대용 측정: Pixel 7 화면, CPU 6배 감속(playwright.config.mjs의 pixel7-perf 프로젝트)
    await page.goto("/");
    await startFreeDraw(page, testInfo);
    await waitForVoice(page);
    // PNG 인코딩 비용이 실제처럼 나오도록 색이 많은 그림을 미리 그린다
    await page.evaluate(() => {
      const canvas = document.getElementById("canvas");
      const context = canvas.getContext("2d");
      let seed = 7;
      const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
      for (let i = 0; i < 400; i++) {
        context.fillStyle = `hsl(${random() * 360} 70% 50%)`;
        context.beginPath();
        context.arc(random() * 412, random() * 750, 3 + random() * 20, 0, 7);
        context.fill();
      }
      window.__longTasks = [];
      window.__strokeStarts = [];
      new PerformanceObserver(list => list.getEntries()
        .forEach(entry => window.__longTasks.push({ start: entry.startTime, duration: entry.duration })))
        .observe({ type: "longtask" });
      // 획 시작 비용: pointerdown 처리기 전체(window 캡처 → window 버블)에 걸린 시간
      window.__strokeCosts = [];
      addEventListener("pointerdown", () => window.__strokeStarts.push(performance.now()), true);
      addEventListener("pointerdown", () => window.__strokeCosts.push(performance.now() - window.__strokeStarts.at(-1)));
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    try {
      const box = await stageBox(page);
      const send = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
      for (let i = 0; i < 10; i++) {
        const y = box.y + 150 + i * 40;
        await send("touchStart", [{ x: box.x + 60, y }]);
        for (let k = 1; k <= 6; k++) await send("touchMove", [{ x: box.x + 60 + k * 30, y }]);
        await send("touchEnd", []);
        await page.waitForTimeout(150);
      }
      await page.waitForTimeout(500);
    } finally {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    }
    const { longTasks, strokeStarts, strokeCosts } = await page.evaluate(() => ({
      longTasks: window.__longTasks, strokeStarts: window.__strokeStarts, strokeCosts: window.__strokeCosts
    }));
    expect(strokeStarts).toHaveLength(10);
    // 획을 시작한 pointerdown을 처리한 작업(그 시각을 포함하는 작업)만 센다. Chromium이 쌓인 toBlob
    // PNG 인코딩을 나중에 주 스레드에서 처리하는 작업은 시점이 들쭉날쭉해 기록만 남긴다.
    const atStrokeStart = longTasks.filter(task => task.duration >= 50 &&
      strokeStarts.some(start => task.start <= start + 1 && task.start + task.duration >= start - 1));
    testInfo.annotations.push({ type: "measurements", description: JSON.stringify({
      longTasksMs: longTasks.map(task => Math.round(task.duration)),
      strokeStartHandlerMs: strokeCosts.map(cost => Math.round(cost * 10) / 10)
    }) });
    expect(atStrokeStart.map(task => Math.round(task.duration))).toEqual([]);
    expect(Math.max(...strokeCosts)).toBeLessThan(50);
  });
});
