// 서비스 워커·오프라인 테스트 도우미.
// 이 테스트들은 저장소 루트(또는 일부러 고친 사본)를 자기 전용 서버로 띄우고,
// 오프라인 단계에서 서버를 실제로 닫아 서비스 워커의 네트워크 요청도 실패하게 만든다.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { REPO_ROOT, TMP_DIR } from "./paths.mjs";

const DEVICE_KEYS = ["viewport", "userAgent", "deviceScaleFactor", "isMobile", "hasTouch", "screen"];

export function projectContextOptions(testInfo, extra = {}) {
  const options = { permissions: ["microphone"], acceptDownloads: true };
  for (const key of DEVICE_KEYS) {
    if (testInfo.project.use[key] !== undefined) options[key] = testInfo.project.use[key];
  }
  return { ...options, ...extra };
}

// 앱 파일(루트의 html·js·css·json·svg)만 임시 폴더로 복사한다. edit(name, text)로 내용을 바꿀 수 있다.
export function copyApp(edit = (_name, text) => text) {
  const target = path.join(TMP_DIR, `app-${crypto.randomUUID()}`);
  fs.mkdirSync(target, { recursive: true });
  for (const name of fs.readdirSync(REPO_ROOT)) {
    if (!/\.(html|js|css|json|svg)$/.test(name)) continue;
    const source = path.join(REPO_ROOT, name);
    if (!fs.statSync(source).isFile()) continue;
    fs.writeFileSync(path.join(target, name), edit(name, fs.readFileSync(source, "utf8")));
  }
  return { root: target, remove: () => fs.rmSync(target, { recursive: true, force: true }) };
}

export async function waitForServiceWorkerControl(page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise(resolve => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
    }
  });
}

// 스크립트·스타일 요청에 HTML이 돌아오면(앱이 깨지는 원인) 기록한다.
export function watchAssetResponses(page) {
  const htmlAsAsset = [];
  page.on("response", response => {
    const type = response.request().resourceType();
    if (!["script", "stylesheet"].includes(type)) return;
    const contentType = response.headers()["content-type"] || "";
    if (contentType.includes("text/html")) htmlAsAsset.push(response.url());
  });
  return htmlAsAsset;
}
