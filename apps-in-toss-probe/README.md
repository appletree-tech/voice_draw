# Sound Draw · Apps in Toss Audio Probe

이 디렉터리는 현재 웹 프로토타입 전체를 포팅하기 전에 Apps in Toss WebView에서 Sound Draw의 핵심 입력 경로가 동작하는지 확인하기 위한 기술검증(spike)입니다.

## 검증 범위

- `navigator.mediaDevices.getUserMedia({ audio: ... })` 마이크 획득
- Web Audio `AudioContext` 실행
- RMS / dBFS 실시간 갱신
- 기존 Sound Draw YIN 계열 로직을 이용한 70~1000 Hz pitch 추정
- 음계 / octave / cent 표시
- pitch clarity 표시
- 실제 track settings에서 AGC / noise suppression / echo cancellation 상태 확인
- 터치와 음성 분석의 동시 동작
- 백그라운드 전환 시 AudioContext suspend, 복귀 시 resume

## SDK

- `@apps-in-toss/web-framework`: `3.1.1`
- Vite 기반
- `webViewProps.type`: `game`

앱인토스 WebView에서 일반 Web API를 사용하므로 microphone은 Apps in Toss native permission 배열에 넣지 않습니다. 마이크 권한은 `getUserMedia()`가 직접 요청합니다.

## 로컬 실행

```bash
cd apps-in-toss-probe
npm install
npm run dev
```

Apps in Toss CLI 빌드 확인:

```bash
npm run ait:build
```

## 중요: appName / icon

현재 `granite.config.ts`의 `appName`은 기술검증용으로 `sound-draw`를 넣었습니다. 실제 Apps in Toss 콘솔에서 발급/등록한 appName이 다르면 반드시 콘솔 값으로 변경해야 합니다.

`brand.icon`도 출시용 콘솔 아이콘 URL이 정해지면 채워야 합니다.

## 실기기 판정 순서

1. Apps in Toss 테스트 환경에서 미니앱 실행
2. `마이크 테스트 시작` 선택
3. 권한 요청 성공 여부 확인
4. 작은 소리 / 큰 소리에서 dBFS 변화 확인
5. 허밍으로 저음→고음을 내며 pitch와 note 변화 확인
6. 목표 음 근처에서 cent가 양수/음수로 이동하는지 확인
7. 터치 패드를 누른 채 발성하여 터치와 음성 값이 동시에 갱신되는지 확인
8. 앱을 백그라운드로 보냈다가 복귀시켜 AudioContext 상태 확인
9. `trackSettings`에서 실제 AGC/NS/AEC 상태 기록

## 1차 통과 조건

- 마이크 스트림 획득 성공
- AudioContext `running`
- 발성 변화에 RMS/dBFS가 즉시 반응
- 유성 발성에서 pitch/note가 지속적으로 갱신
- 터치 중에도 오디오 분석이 중단되지 않음
- 백그라운드/복귀 후 치명적 오류 없이 분석 재개

## 이 spike에서 아직 검증하지 않는 것

- Apps in Toss 실제 출시 검수 통과
- 장시간 발열/배터리
- 모든 Android 기기 호환성
- 현재 JavaScript YIN의 제품 수준 음계 정확도
- Bluetooth 마이크
- Firebase/Apps in Toss 리더보드
- 정식 Sound Draw 화면 포팅

이 기술검증이 통과한 뒤에만 현재 자유 그리기와 미로 게임 전체를 Apps in Toss WebView용으로 포팅합니다.
