import { defineConfig, devices } from "@playwright/test";
import { FAKE_CAPTURE_WAV } from "./lib/paths.mjs";

const PORT = Number(process.env.SOUND_DRAW_TEST_PORT || 4318);

// 모든 브라우저는 가짜 마이크 장치를 쓰고, 외부 네트워크에 나갈 수 없다.
// 죽은 프록시(127.0.0.1:9)와 호스트 이름 해석 차단을 함께 건다. 127.0.0.1(테스트 서버)만 예외다.
const chromiumArgs = [
  "--use-fake-ui-for-media-stream",
  "--use-fake-device-for-media-stream",
  `--use-file-for-fake-audio-capture=${FAKE_CAPTURE_WAV}`,
  "--autoplay-policy=no-user-gesture-required",
  "--proxy-server=http://127.0.0.1:9",
  "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"
];

export default defineConfig({
  testDir: "specs",
  testMatch: "**/*.spec.mjs",
  outputDir: "test-results",
  timeout: 45_000,
  expect: { timeout: 6_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? [["list"], ["github"]] : [["list"]],
  globalSetup: "./lib/global-setup.mjs",
  webServer: {
    command: "node lib/server.mjs",
    url: `http://127.0.0.1:${PORT}/index.html`,
    env: { PORT: String(PORT) },
    reuseExistingServer: false,
    stdout: "ignore",
    stderr: "pipe"
  },
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`,
    serviceWorkers: "block",
    permissions: ["microphone"],
    acceptDownloads: true,
    trace: "retain-on-failure",
    launchOptions: { args: chromiumArgs }
  },
  projects: [
    {
      name: "desktop",
      testIgnore: /perf\.spec\.mjs$/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } }
    },
    {
      name: "pixel7",
      testIgnore: /perf\.spec\.mjs$/,
      use: { ...devices["Pixel 7"] }
    },
    {
      // 긴 작업 측정은 다른 테스트와 CPU를 나눠 쓰지 않도록 두 프로젝트가 끝난 뒤 따로 돈다.
      name: "pixel7-perf",
      testMatch: /perf\.spec\.mjs$/,
      dependencies: ["desktop", "pixel7"],
      use: { ...devices["Pixel 7"] }
    }
  ]
});
