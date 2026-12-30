# Sound Draw 테스트

앱 자체는 지금처럼 빌드나 npm 설치 없이 정적 파일로 실행합니다. 이 폴더는 개발자 확인용 헤드리스 브라우저 테스트만 담고 있으며 Netlify 배포에는 영향을 주지 않습니다.

## 실행

```powershell
npm ci --prefix tests
npx --prefix tests playwright install chromium
npm test --prefix tests
```

`npm test`는 음높이 단위 테스트(`node --test`)와 Playwright 브라우저 테스트를 차례로 실행합니다. 브라우저 테스트는 PC(`desktop`)와 휴대폰(`pixel7`, Pixel 7 화면·터치) 두 프로젝트로 돕니다.

## 안전장치

- 실제 Firebase 프로젝트와 Firestore에 접속하지 않습니다. gstatic Firebase SDK 주소는 `lib/firebase-fake.mjs`의 가짜 모듈로 응답합니다.
- 브라우저는 죽은 프록시(`127.0.0.1:9`)와 호스트 이름 해석 차단으로 외부 네트워크에 나갈 수 없습니다. 테스트가 끝날 때마다 `127.0.0.1` 밖 요청이 모두 가로채졌는지 확인하고, 아니면 실패합니다(`lib/network.mjs`).
- 실제 음성은 쓰지 않습니다. 대부분의 테스트는 오실레이터 가짜 마이크(`lib/fake-mic.mjs`)로 음높이와 무음 구간을 정확히 넣고, `capture-path.spec.mjs`만 실행할 때 만든 합성 WAV(`lib/wav.mjs`, `tests/.tmp/`)를 Chromium 가짜 장치로 씁니다.

## 파일

| 파일 | 내용 |
| --- | --- |
| `playwright.config.mjs` | 테스트 서버, 브라우저 실행 인자, PC·휴대폰 프로젝트 |
| `lib/server.mjs` | 저장소 루트를 Netlify 기본 캐시 헤더로 제공하는 정적 서버 |
| `lib/maze-solver.mjs` | 미로 캔버스 픽셀만 읽어 정답 경로·막다른 길을 구함 |
| `specs/*.spec.mjs` | 브라우저 테스트 |
| `unit/*.test.mjs` | `pitch.js` 단위 테스트(기준 구현과 결과가 비트 단위로 같은지 포함) |

아직 고치지 않은 알려진 버그를 기록하는 테스트는 `test.fail()`로 표시하고, 고치는 커밋에서 일반 테스트로 바꿉니다.
