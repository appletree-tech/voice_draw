import { test, expect } from "../lib/fixtures.mjs";
import { appState, openMaze, openPracticeCourse, setPageHidden, startFreeDraw, tapOrClick } from "../lib/app.mjs";

const tracks = page => page.evaluate(() => window.__fakeMic.tracks());
const lastTrack = async page => (await tracks(page)).at(-1);

async function expectMicStoppedAtMain(page) {
  await expect(page.locator("#startLayer")).toBeVisible();
  await expect.poll(async () => ({
    gameActive: await page.evaluate(() => window.SoundDrawGame.active),
    gameMode: await page.evaluate(() => document.body.classList.contains("gameMode")),
    micRunning: (await appState(page)).micRunning,
    trackEnabled: (await lastTrack(page)).enabled
  })).toEqual({ gameActive: false, gameMode: false, micRunning: false, trackEnabled: false });
}

test.describe("마이크 수명주기", () => {
  test("앱을 내리면 마이크 트랙을 끄고, 돌아오면 다시 켜기 버튼이 뜬다", async ({ page }, testInfo) => {
    await page.goto("/");
    await startFreeDraw(page, testInfo);
    await setPageHidden(page, true);
    await expect.poll(async () => (await lastTrack(page)).readyState).toBe("ended");
    expect((await appState(page)).micRunning).toBe(false);

    await setPageHidden(page, false);
    await expect(page.locator("#micResume")).toBeVisible();
    await tapOrClick(page, "#micResume", testInfo);
    await expect.poll(async () => (await appState(page)).micRunning).toBe(true);
    await expect(page.locator("#micResume")).toBeHidden();
    expect(await page.evaluate(() => window.__fakeMic.calls.length)).toBe(2);
    // 버튼 누름은 그리기 터치가 아니다
    expect((await appState(page)).touching).toBe(false);
  });

  test("메뉴에서 멈춰 둔 마이크도 앱을 내리면 완전히 끄고, 돌아와도 버튼을 띄우지 않는다", async ({ page }, testInfo) => {
    await page.goto("/");
    await startFreeDraw(page, testInfo);
    await tapOrClick(page, "#homeMenu", testInfo);
    await expect.poll(async () => (await lastTrack(page)).enabled).toBe(false);
    expect((await lastTrack(page)).readyState).toBe("live");
    await setPageHidden(page, true);
    await expect.poll(async () => (await lastTrack(page)).readyState).toBe("ended");
    await setPageHidden(page, false);
    await page.waitForTimeout(200);
    await expect(page.locator("#micResume")).toBeHidden();
    await expect(page.locator("#startLayer")).toBeVisible();
  });

  test("연습 중 헤더 메뉴에서 ×로 메인에 나가면 게임과 마이크가 멈춘다", async ({ page }, testInfo) => {
    await page.goto("/");
    await openPracticeCourse(page, "ㄱ", testInfo);
    await tapOrClick(page, "#courseMenu", testInfo);
    await tapOrClick(page, "#closeCoursePicker", testInfo);
    await tapOrClick(page, "#closeMazeHub", testInfo);
    await expectMicStoppedAtMain(page);
  });

  test("미로 중 헤더 메뉴에서 ×로 메인에 나가면 게임과 마이크가 멈춘다", async ({ page }, testInfo) => {
    await page.goto("/");
    await openMaze(page, "easy", testInfo);
    await tapOrClick(page, "#mazeMenu", testInfo);
    await tapOrClick(page, "#closeMazeDifficulty", testInfo);
    await tapOrClick(page, "#closeMazeHub", testInfo);
    await expectMicStoppedAtMain(page);
  });

  test("다른 앱이 마이크를 가져가 트랙이 끝나면 다시 켜기 버튼이 뜬다", async ({ page }, testInfo) => {
    await page.goto("/");
    await startFreeDraw(page, testInfo);
    await page.evaluate(() => window.__fakeMic.endLastTrack());
    await expect(page.locator("#micResume")).toBeVisible();
    await expect(page.locator("#micResume")).toContainText("끊겼어요");
    expect((await appState(page)).micRunning).toBe(false);
    await tapOrClick(page, "#micResume", testInfo);
    await expect.poll(async () => (await appState(page)).voiceActive).toBe(true);
  });

  test("오디오가 중단되면(전화 수신 등) 다시 켜기 버튼이 뜨고 누르면 이어진다", async ({ page }, testInfo) => {
    await page.goto("/");
    await startFreeDraw(page, testInfo);
    await page.evaluate(() => window.__fakeMic.appContexts.at(-1).suspend());
    await expect(page.locator("#micResume")).toBeVisible();
    await tapOrClick(page, "#micResume", testInfo);
    await expect.poll(async () => (await appState(page)).voiceActive).toBe(true);
    expect(await page.evaluate(() => window.__fakeMic.appContexts.at(-1).state)).toBe("running");
  });

  test("뒤로 가기 캐시에서 돌아오면 다시 켜기 버튼이 뜬다", async ({ page }, testInfo) => {
    await page.goto("/");
    await startFreeDraw(page, testInfo);
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await expect.poll(async () => (await lastTrack(page)).readyState).toBe("ended");
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await expect(page.locator("#micResume")).toBeVisible();
    await tapOrClick(page, "#micResume", testInfo);
    await expect.poll(async () => (await appState(page)).micRunning).toBe(true);
  });
});
