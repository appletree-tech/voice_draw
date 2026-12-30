import { test, expect } from "../lib/fixtures.mjs";
import { startFreeDraw } from "../lib/app.mjs";

// 실제 캡처 경로 스모크: 가짜 마이크 대신 Chromium 가짜 장치(tests/.tmp/tone-220.wav)를 쓴다.
// 앱이 요청한 제약 조건이 그대로 적용되고(소음 억제 포함), 그 소리로 음높이를 찾는지 본다.
test.use({ fakeMic: false });

test("WAV 가짜 장치의 220 Hz 톤을 실제 getUserMedia 경로로 인식한다", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const mediaDevices = navigator.mediaDevices;
    const original = mediaDevices.getUserMedia.bind(mediaDevices);
    window.__constraints = [];
    mediaDevices.getUserMedia = constraints => {
      window.__constraints.push(JSON.parse(JSON.stringify(constraints)));
      return original(constraints);
    };
  });
  await page.goto("/");
  await startFreeDraw(page, testInfo);
  expect(await page.evaluate(() => window.__constraints)).toEqual([{
    audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: false, channelCount: 1 },
    video: false
  }]);
  await expect.poll(() => page.evaluate(() => window.SoundDraw.getState().voiceActive), { timeout: 8000 }).toBe(true);
  await expect.poll(async () => {
    const text = await page.locator("#pitchText").textContent();
    return Math.abs(parseFloat(text) - 220) / 220;
  }).toBeLessThan(.03);
});
