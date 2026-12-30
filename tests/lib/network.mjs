// 외부 네트워크 차단과 확인.
// 1) playwright.config.mjs의 실행 인자: 모든 요청을 죽은 프록시(127.0.0.1:9)로 보내고
//    127.0.0.1 밖의 호스트 이름은 해석하지 않는다.
// 2) context.route: 127.0.0.1 밖으로 가는 요청은 가짜 Firebase 모듈로 응답하거나 중단한다.
// 3) 테스트가 끝나면 127.0.0.1 밖 요청이 모두 2)에서 처리됐는지(또는 서비스 워커 캐시에서
//    나왔는지) 확인하고, 예상하지 못한 외부 요청이 있으면 실패시킨다.
import { FAKE_FIREBASE_MODULES, FIREBASE_SDK_PATTERN, firebaseStateScript } from "./firebase-fake.mjs";
import { installFakeMic } from "./fake-mic.mjs";

const LOCAL = /^(?:https?|wss?):\/\/127\.0\.0\.1(?::\d+)?\//;

export function isLocalUrl(url) {
  return LOCAL.test(url) || /^(?:data|blob|about):/.test(url);
}

export async function prepareContext(context, { fakeMic = true, firebaseDocs = [], cdnOnline = true } = {}) {
  const state = { cdnOnline, external: [], handled: new Set(), stubbed: [], aborted: [] };

  await context.addInitScript(firebaseStateScript(firebaseDocs));
  if (fakeMic) await context.addInitScript(installFakeMic, typeof fakeMic === "object" ? fakeMic : {});

  await context.route(url => !isLocalUrl(url.toString()), async route => {
    const request = route.request();
    state.handled.add(request);
    const match = request.url().match(FIREBASE_SDK_PATTERN);
    if (match && state.cdnOnline) {
      state.stubbed.push(request.url());
      await route.fulfill({
        status: 200,
        contentType: "text/javascript; charset=utf-8",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: FAKE_FIREBASE_MODULES[match[1]]
      });
      return;
    }
    state.aborted.push(request.url());
    await route.abort("internetdisconnected");
  });

  context.on("request", request => {
    if (!isLocalUrl(request.url())) state.external.push(request);
  });

  return {
    state,
    setCdnOnline(value) { state.cdnOnline = value; },
    // 테스트 끝에 호출된다. allowAborted: 일부러 CDN을 끊은 테스트가 중단을 허용할 URL 패턴
    async assertNoExternalTraffic({ allowAborted = [] } = {}) {
      const escaped = [];
      const forwardedByServiceWorker = new Set([...state.handled]
        .filter(request => request.serviceWorker())
        .map(request => request.url()));
      for (const request of state.external) {
        if (state.handled.has(request)) continue;
        // 서비스 워커가 가로챈 페이지 요청: 서비스 워커가 다시 보낸 요청은 위 route가 처리했다.
        if (forwardedByServiceWorker.has(request.url())) continue;
        const response = await Promise.race([
          request.response().catch(() => null),
          new Promise(resolve => setTimeout(() => resolve("pending"), 1000))
        ]);
        // 서비스 워커가 자기 캐시로 응답한 페이지 요청은 기기를 떠나지 않는다.
        if (response && response !== "pending" && response.fromServiceWorker()) continue;
        escaped.push(request.url());
      }
      const unexpected = state.aborted.filter(url => !allowAborted.some(pattern => pattern.test(url)));
      if (escaped.length || unexpected.length) {
        throw new Error(
          "127.0.0.1 밖으로 나가려는 요청이 있었습니다.\n" +
          (escaped.length ? `차단되지 않은 요청: ${escaped.join(", ")}\n` : "") +
          (unexpected.length ? `예상하지 못한 외부 요청(중단함): ${unexpected.join(", ")}` : "")
        );
      }
    }
  };
}
