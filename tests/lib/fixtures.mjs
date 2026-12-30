// 모든 브라우저 테스트가 쓰는 공통 준비.
// - 외부 네트워크 차단 + 가짜 Firebase + (기본) 가짜 마이크
// - 테스트가 끝나면 127.0.0.1 밖 요청이 없었는지 확인
// - 페이지 오류·콘솔 오류 수집(pageErrors)
import { test as base, expect } from "@playwright/test";
import { prepareContext } from "./network.mjs";

export const test = base.extend({
  fakeMic: [true, { option: true }],
  // test.use에 배열을 바로 넘기면 [값, 옵션]으로 해석되므로 객체로 감싼다: test.use({ firestore: { docs } })
  firestore: [{ docs: [] }, { option: true }],
  // 일부러 CDN을 끊는 테스트가 중단을 허용할 URL 패턴: test.use({ allowAborted: { patterns: [/.../] } })
  allowAborted: [{ patterns: [] }, { option: true }],

  network: [async ({ context }, use) => {
    await use(context.__soundDrawNetwork);
  }, { scope: "test" }],

  context: async ({ context, fakeMic, firestore, allowAborted }, use) => {
    const network = await prepareContext(context, { fakeMic, firebaseDocs: firestore.docs });
    context.__soundDrawNetwork = network;
    await use(context);
    await network.assertNoExternalTraffic({ allowAborted: allowAborted.patterns });
  },

  pageErrors: async ({ page }, use) => {
    const errors = [];
    page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
    page.on("console", message => {
      if (message.type() === "error") errors.push(`console: ${message.text()}`);
    });
    await use(errors);
  }
});

export { expect };

// 다른 브라우저 컨텍스트를 직접 만드는 테스트(서비스 워커·오프라인)를 위한 도우미.
// 같은 차단·가짜 모듈을 적용하고, 닫을 때 외부 요청 검사를 한다.
export async function openGuardedContext(browser, { contextOptions = {}, fakeMic = true, firebaseDocs = [], allowAborted = [] } = {}) {
  const context = await browser.newContext(contextOptions);
  const network = await prepareContext(context, { fakeMic, firebaseDocs });
  return {
    context,
    network,
    async close() {
      try {
        await network.assertNoExternalTraffic({ allowAborted });
      } finally {
        await context.close();
      }
    }
  };
}
