import { test, expect, openGuardedContext } from "../lib/fixtures.mjs";
import { startServer } from "../lib/server.mjs";
import { copyApp, projectContextOptions, waitForServiceWorkerControl, watchAssetResponses } from "../lib/offline.mjs";
import { FIREBASE_SDK_PATTERN } from "../lib/firebase-fake.mjs";
import { tapOrClick } from "../lib/app.mjs";

const FIRESTORE_URL = "https://firestore.googleapis.com/v1/projects/demo-sound-draw/databases/(default)/documents/maze_scores";

// 서버와 서비스 워커를 쓰는 브라우저 컨텍스트를 만들고, 끝나면 모두 정리한다.
async function withOfflineApp({ browser, testInfo, root, allowAborted = [] }, body) {
  const server = await startServer(root ? { root } : {});
  const guarded = await openGuardedContext(browser, {
    contextOptions: projectContextOptions(testInfo, { serviceWorkers: "allow" }),
    allowAborted: [FIREBASE_SDK_PATTERN, ...allowAborted]
  });
  const page = await guarded.context.newPage();
  const syntaxErrors = [];
  page.on("pageerror", error => syntaxErrors.push(error.message));
  try {
    await body({ page, server, guarded, syntaxErrors });
  } finally {
    await guarded.close();
    await server.close();
  }
}

// 서버를 닫고 휴대폰이 비행기 모드가 된 것처럼 CDN까지 끊은 뒤 새로고침한다.
async function goOfflineAndReload({ page, server, guarded }) {
  await server.close();
  guarded.network.setCdnOnline(false);
  await guarded.context.setOffline(true);
  const htmlAsAsset = watchAssetResponses(page);
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(500);
  return htmlAsAsset;
}

async function expectMainFlowWorks(page, testInfo, htmlAsAsset, syntaxErrors) {
  await expect(page.locator("#openMazeHub")).toBeVisible();
  await expect(page.locator("#startGame")).toBeHidden();
  expect(htmlAsAsset).toEqual([]);
  expect(syntaxErrors.filter(message => /Unexpected token '<'/.test(message))).toEqual([]);
  await tapOrClick(page, "#openMazeHub", testInfo);
  await tapOrClick(page, "#openPracticeMenu", testInfo);
  await tapOrClick(page, '[data-course="ㄱ"]', testInfo);
  await expect(page.locator("body")).toHaveClass(/gameMode/);
  await expect(page.locator("#courseMenu")).toHaveText("ㄱ 코스");
  await expect.poll(() => page.evaluate(() => window.SoundDraw.getState().micRunning)).toBe(true);
}

test.describe("오프라인 캐시", () => {
  test("첫 방문 직후 오프라인으로 새로고침해도 메인 화면과 연습이 동작한다", async ({ browser }, testInfo) => {
    await withOfflineApp({ browser, testInfo }, async context => {
      await context.page.goto(context.server.url);
      await waitForServiceWorkerControl(context.page);
      const htmlAsAsset = await goOfflineAndReload(context);
      await expectMainFlowWorks(context.page, testInfo, htmlAsAsset, context.syntaxErrors);
    });
  });

  test("첫 방문 직후 오프라인에서도 랭킹 버튼이 반응하고 인터넷 연결 안내를 보인다", async ({ browser }, testInfo) => {
    await withOfflineApp({ browser, testInfo }, async context => {
      const { page } = context;
      await page.goto(context.server.url);
      await waitForServiceWorkerControl(page);
      await goOfflineAndReload(context);
      await tapOrClick(page, "#openMazeHub", testInfo);
      await tapOrClick(page, "#openGameMenu", testInfo);
      await tapOrClick(page, "#openRankingFromGameMenu", testInfo);
      await expect(page.locator("#rankingLayer")).toBeVisible();
      await expect(page.locator("#rankingStatus")).toHaveText("인터넷에 연결되면 랭킹을 볼 수 있어요.");
      expect(context.syntaxErrors).toEqual([]);
    });
  });

  test("두 번째 방문 뒤 오프라인이면 메인 화면·연습·랭킹 대화상자가 동작한다", async ({ browser }, testInfo) => {
    await withOfflineApp({ browser, testInfo }, async context => {
      const { page } = context;
      await page.goto(context.server.url);
      await waitForServiceWorkerControl(page);
      await page.reload();
      await page.waitForTimeout(500);
      const htmlAsAsset = await goOfflineAndReload(context);
      await tapOrClick(page, "#openMazeHub", testInfo);
      await tapOrClick(page, "#openGameMenu", testInfo);
      await tapOrClick(page, "#openRankingFromGameMenu", testInfo);
      await expect(page.locator("#rankingLayer")).toBeVisible();
      await tapOrClick(page, "#closeRanking", testInfo);
      await tapOrClick(page, "#closeMazeDifficulty", testInfo);
      await tapOrClick(page, "#closeMazeHub", testInfo);
      await expectMainFlowWorks(page, testInfo, htmlAsAsset, context.syntaxErrors);
    });
  });

  test("index.html의 ?v= 하나가 sw.js와 어긋나도 오프라인에서 HTML을 스크립트로 받지 않는다", async ({ browser }, testInfo) => {
    const copy = copyApp((name, text) => name === "index.html"
      ? text.replace(/practice-mode\.js\?v=\d+/, "practice-mode.js?v=1")
      : text);
    try {
      await withOfflineApp({ browser, testInfo, root: copy.root }, async context => {
        await context.page.goto(context.server.url);
        await waitForServiceWorkerControl(context.page);
        const htmlAsAsset = await goOfflineAndReload(context);
        await expectMainFlowWorks(context.page, testInfo, htmlAsAsset, context.syntaxErrors);
      });
    } finally {
      copy.remove();
    }
  });

  test("실패한 응답(404)은 오프라인 사본으로 캐시하지 않는다", async ({ browser }, testInfo) => {
    await withOfflineApp({ browser, testInfo }, async ({ page, server }) => {
      await page.goto(server.url);
      await waitForServiceWorkerControl(page);
      const cached = await page.evaluate(async () => {
        const script = document.createElement("script");
        script.src = "./missing-asset.js?v=1";
        await new Promise(resolve => { script.onload = script.onerror = resolve; document.head.append(script); });
        await new Promise(resolve => setTimeout(resolve, 400));
        return Boolean(await caches.match("./missing-asset.js?v=1"));
      });
      expect(cached).toBe(false);
    });
  });

  test("Firestore 같은 다른 출처 요청은 서비스 워커를 거치지 않는다", async ({ browser }, testInfo) => {
    const firestorePattern = /^https:\/\/firestore\.googleapis\.com\//;
    await withOfflineApp({ browser, testInfo, allowAborted: [firestorePattern] }, async ({ page, server, guarded }) => {
      await page.goto(server.url);
      await waitForServiceWorkerControl(page);
      const result = await page.evaluate(url => fetch(url).then(response => response.status, error => error.name), FIRESTORE_URL);
      expect(result).toBe("TypeError");
      const viaServiceWorker = guarded.network.state.external
        .filter(request => firestorePattern.test(request.url()) && request.serviceWorker());
      expect(viaServiceWorker.map(request => request.url())).toEqual([]);
    });
  });
});
