// 결정적인 가짜 마이크. getUserMedia를 OscillatorNode → MediaStreamDestination 스트림으로 바꾼다.
// 브라우저 소음 억제를 거치지 않으므로 무음 구간과 음높이를 정확히 넣을 수 있다.
// 실제 캡처 경로(제약 조건·소음 억제)는 capture-path.spec.mjs가 WAV 가짜 장치로 따로 확인한다.
//
// 페이지 안 제어 API (window.__fakeMic):
//   set({ freq, gain })   모든 가짜 스트림의 음높이·크기를 바로 바꾼다
//   silence(ms)          지금부터 ms 동안 무음, 그 뒤 원래 크기로 돌아간다(오디오 시계 기준)
//   calls                getUserMedia 호출 제약 조건 목록
//   tracks()             지금까지 만든 트랙의 { readyState, enabled }
//   endLastTrack()       다른 앱이 마이크를 가져간 것처럼 마지막 트랙을 끝내고 ended 이벤트를 보낸다
//   appContexts          앱이 만든 AudioContext 목록(중단 상태 흉내용)
//   deny                 true면 권한 거부(NotAllowedError)

export function installFakeMic({ freq = 220, gain = 0.12 } = {}) {
  const mediaDevices = navigator.mediaDevices;
  if (!mediaDevices || window.__fakeMic) return;
  const NativeAudioContext = window.AudioContext;
  const voices = [];
  const level = { freq, gain };
  const control = {
    calls: [],
    appContexts: [],
    deny: false,
    set(next = {}) {
      Object.assign(level, next);
      for (const voice of voices) {
        const now = voice.context.currentTime;
        voice.oscillator.frequency.setValueAtTime(level.freq, now);
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setValueAtTime(level.gain, now);
      }
    },
    silence(ms) {
      for (const voice of voices) {
        const now = voice.context.currentTime;
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setValueAtTime(0, now);
        voice.gain.gain.setValueAtTime(level.gain, now + ms / 1000);
      }
    },
    tracks() {
      return voices.flatMap(voice => voice.stream.getAudioTracks())
        .map(track => ({ readyState: track.readyState, enabled: track.enabled }));
    },
    endLastTrack() {
      const track = voices.at(-1)?.stream.getAudioTracks()[0];
      if (!track) return false;
      track.stop();
      track.dispatchEvent(new Event("ended"));
      return true;
    }
  };

  mediaDevices.getUserMedia = async constraints => {
    control.calls.push(JSON.parse(JSON.stringify(constraints ?? null)));
    if (control.deny) throw new DOMException("Permission denied", "NotAllowedError");
    const context = new NativeAudioContext({ sampleRate: 48000 });
    const oscillator = context.createOscillator();
    const gainNode = context.createGain();
    const destination = context.createMediaStreamDestination();
    oscillator.frequency.value = level.freq;
    gainNode.gain.value = level.gain;
    oscillator.connect(gainNode).connect(destination);
    oscillator.start();
    if (context.state !== "running") await context.resume();
    voices.push({ context, oscillator, gain: gainNode, stream: destination.stream });
    return destination.stream;
  };

  // 앱이 만든 AudioContext를 기록한다. 동작은 원래 AudioContext와 같다.
  window.AudioContext = class extends NativeAudioContext {
    constructor(...args) {
      super(...args);
      control.appContexts.push(this);
    }
  };
  window.__fakeMic = control;
}
