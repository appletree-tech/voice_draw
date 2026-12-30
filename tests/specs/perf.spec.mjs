import { test, expect } from "../lib/fixtures.mjs";
import { isPhone, openPracticeCourse, pointerInput, practicePoints, stageBox, startFreeDraw, waitForVoice } from "../lib/app.mjs";

test.describe("획 시작 성능", () => {
  test.fail("CPU 6배 감속에서도 획을 시작할 때 50 ms 넘는 긴 작업이 없다", async ({ page }, testInfo) => {
    test.skip(!isPhone(testInfo), "저사양 휴대폰 대용 측정(Pixel 7 화면, CPU 6배 감속)");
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
      document.addEventListener("pointerdown", () => window.__strokeStarts.push(performance.now()), true);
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
    const { longTasks, strokeStarts } = await page.evaluate(() => ({ longTasks: window.__longTasks, strokeStarts: window.__strokeStarts }));
    expect(strokeStarts).toHaveLength(10);
    const atStrokeStart = longTasks.filter(task => task.duration >= 50 &&
      strokeStarts.some(start => task.start <= start + 100 && task.start + task.duration >= start - 5));
    testInfo.annotations.push({ type: "long tasks", description: JSON.stringify(longTasks.map(task => Math.round(task.duration))) });
    expect(atStrokeStart.map(task => Math.round(task.duration))).toEqual([]);
  });

  test.fail("게임 중에는 실행 취소용 PNG 스냅숏을 만들지 않는다", async ({ page }, testInfo) => {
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
});
