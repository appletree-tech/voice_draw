import { test, expect } from "../lib/fixtures.mjs";

test("외부 네트워크 차단 스위치가 켜져 있다", async ({ browser }) => {
  // 가로채기(route)가 없는 컨텍스트에서도 외부 요청은 죽은 프록시에서 막혀야 한다.
  // .invalid 도메인은 차단이 꺼져 있더라도 실제로 해석되지 않는다(RFC 2606).
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    const error = await page.goto("https://sound-draw-kill-switch.invalid/").then(() => null, failure => failure);
    expect(error?.message).toMatch(/ERR_PROXY_CONNECTION_FAILED/);
  } finally {
    await context.close();
  }
});

test("시작 화면이 오류 없이 뜨고 가짜 Firebase만 쓴다", async ({ page, pageErrors, network }) => {
  await page.goto("/");
  await expect(page.locator("#openMazeHub")).toBeVisible();
  await expect(page.locator("#startMic")).toBeVisible();
  await expect(page.locator("#startLayer .privacy")).toContainText("기기 안에서만 분석");
  await page.waitForTimeout(300);
  expect(pageErrors).toEqual([]);
  // 랭킹 모듈이 불러온 SDK는 모두 로컬 가짜 모듈이어야 한다.
  for (const url of network.state.stubbed) expect(url).toMatch(/^https:\/\/www\.gstatic\.com\/firebasejs\//);
});
