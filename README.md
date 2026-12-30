# Sound Draw

소리의 크기와 높낮이로 브러시를 조절하는 모바일 PWA입니다. 자유 그리기, 자음 코스 연습, 랜덤 미로와 온라인 랭킹을 제공합니다.

## 시작하기

빌드나 npm 설치가 필요 없는 정적 웹앱입니다. 저장소 전체를 받은 뒤 HTTP 서버로 실행합니다. Python이 설치된 환경의 예:

```powershell
python -m http.server 8000
```

PC에서는 [http://localhost:8000/](http://localhost:8000/)를 열고 시작 버튼을 누른 뒤 마이크 권한을 허용합니다. 모바일 원격 접속은 HTTPS로 제공해야 합니다. 마이크·Web Audio·터치를 지원하는 브라우저가 필요합니다. 마이크 권한을 거부했다면 브라우저의 사이트 권한에서 다시 허용합니다.

## 모드

| 모드 | 동작 |
| --- | --- |
| 자유 그리기 | 소리 크기로 브러시 크기, 높낮이로 색상 조절 |
| 자음 연습 | `ㄱ ㄴ ㄷ ㄹ ㅁ ㅂ ㅅ ㅇ` 코스를 따라 이동 |
| 랜덤 미로 | 쉬움·보통·어려움 난이도의 미로 완주 |
| 미로 랭킹 | 닉네임과 완주 기록 저장·조회 |

### 자유 그리기

- 터치와 소리가 동시에 있을 때 그림을 만들고 소리가 끊기면 중단합니다.
- 다채로운 색상과 단순 색상 모드를 지원합니다.
- 실행 취소, 전체 지우기, PNG 저장을 제공합니다.
- `소리·조작 설정`에서 내 목소리 맞추기(조용할 때·편하게·크게 낸 소리 크기, 선택으로 낮은·높은 음), 색 모드, 내 음역에 맞춘 색, 커서 높이(0·30·60·90 px)를 바꿀 수 있습니다.

### 자음 연습

- 초록점에서 빨간점까지 한 번의 터치로 이동합니다.
- 소리 크기로 브러시 크기를 조절하며 브러시 전체가 통로 안에 있어야 합니다.
- 벽에 닿거나 손을 떼면 다시 시작합니다.
- 손가락에 가리지 않도록 실제 커서와 판정 위치를 터치 위치보다 위에 표시합니다.
- 자음 연습은 타이머와 충돌 횟수 제한 없이 조작을 연습하는 모드입니다.
- 설정에서 연습 통로를 1.3배 넓힐 수 있습니다. 출발점은 ▶, 도착점은 ■ 모양으로도 표시합니다.

### 랜덤 미로와 랭킹

랜덤 미로의 완료 시간과 소리 끊김 횟수를 기록합니다. 랭킹은 소리 끊김이 적은 순, 동률이면 완료 시간이 빠른 순으로 표시합니다. 자음 연습의 제한 없는 진행과 랜덤 미로의 기록 측정은 별개입니다. 랜덤 미로는 랭킹 기록이 공정하도록 목소리 맞추기 대신 기본 소리 설정을 씁니다.

## 데이터 처리와 온라인 기능

- 마이크 입력은 기기 안에서 분석하며 앱이 음성을 녹음하거나 전송하지 않습니다.
- 앱을 내리거나 다른 화면으로 가면 마이크를 끕니다. 돌아오면 `마이크 다시 켜기` 버튼으로 다시 켭니다.
- 랭킹은 Firebase 익명 인증과 Cloud Firestore를 사용합니다. Firebase SDK는 랭킹을 열거나 기록을 저장할 때 외부 CDN에서 불러오며, 그전에는 Firebase에 접속하지 않습니다.
- 기록 저장 시 익명 UID, 닉네임, 난이도, 소리 끊김 횟수, 완료 시간, 경로 길이·회전·막다른 길 수와 저장 시각을 `maze_scores`에 기록합니다.
- 닉네임은 다음 입력을 위해 브라우저 `localStorage`에도 저장합니다.
- 소리·조작 설정(목소리 맞추기로 잰 숫자 값, 색 모드, 커서 높이, 통로 폭)은 이 기기의 `localStorage`에만 저장합니다. 목소리 자체는 저장하지 않습니다.
- 앱의 오프라인 캐시와 온라인 랭킹은 별개입니다. 랭킹 저장·조회에는 네트워크와 Firebase 설정이 필요합니다.

## Firebase 설정

[ranking.js](ranking.js)의 `firebaseConfig`는 현재 프로젝트를 가리킵니다. 본인 환경에 배포할 때는 대상 Firebase 프로젝트의 웹앱 설정으로 변경하고 익명 인증을 준비합니다.

Firestore의 `maze_scores` 읽기·쓰기 규칙과 코드의 랭킹 조회에 필요한 색인을 별도로 준비해야 합니다. `main` 루트에는 Firebase 규칙·색인 배포 파일이 포함되어 있지 않습니다. 랭킹에 오류가 나면 브라우저 콘솔과 인증·Firestore 규칙·색인을 확인합니다.

## 파일 구조

| 파일 | 역할 |
| --- | --- |
| [index.html](index.html) | 시작·연습·미로·결과·랭킹 화면 |
| [app.js](app.js) | 마이크 세션, 브러시와 캔버스 |
| [pitch.js](pitch.js) | YIN 계열 음높이 검출과 필터 |
| [maze-game.js](maze-game.js) | 자음 코스와 충돌 판정 |
| [random-maze.js](random-maze.js) | 랜덤 미로 생성·진행 |
| [practice-mode.js](practice-mode.js) | 모드 전환과 게임 기록 |
| [ranking.js](ranking.js) | Firebase 인증과 랭킹 저장·조회 |
| [style.css](style.css), [design.css](design.css), [ranking.css](ranking.css) | 화면 스타일 |
| [manifest.json](manifest.json), [sw.js](sw.js) | PWA 설정과 캐시 |

## Netlify 배포와 확인

- Production branch: `main`
- Build command: 비워두기
- Publish directory: `.`

휴대폰에서 마이크 허용, 그리기·PNG 저장, 연습 코스, 각 미로 난이도, 랭킹 저장·조회를 확인한 뒤 배포합니다. 캐시가 남으면 새로고침 후 서비스 워커와 캐시 상태를 확인합니다.

## 별도 작업 브랜치

이 README의 실행 방법은 `main`의 웹앱 기준입니다.

- [android-capacitor-app](https://github.com/appletree-tech/voice_draw/tree/android-capacitor-app): `android-app/` 아래의 별도 Capacitor Android 프로젝트
- [spike/apps-in-toss-audio-probe](https://github.com/appletree-tech/voice_draw/tree/spike/apps-in-toss-audio-probe/apps-in-toss-probe): 앱인토스 마이크·Web Audio 기술검증. 정식 웹앱 전체 포팅과는 구분합니다.

위 브랜치의 파일과 설정은 아직 `main`에 포함되어 있지 않습니다.
