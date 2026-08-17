(() => {
  "use strict";

  const removeCircleCourse = () => {
    document.querySelector('[data-course="ㅇ"]')?.remove();
  };

  function installMazeScoreTracking() {
    if (window.__soundDrawMazeScoreInstalled) return;
    const game = window.SoundDrawGame;
    const soundDraw = window.SoundDraw;
    const mazeResult = document.getElementById("mazeResult");
    const mazeResultText = document.getElementById("mazeResultText");
    const mazeMenu = document.getElementById("mazeMenu");
    if (!game || !soundDraw || !mazeResult || !mazeResultText || !mazeMenu) {
      requestAnimationFrame(installMazeScoreTracking);
      return;
    }

    window.__soundDrawMazeScoreInstalled = true;
    let soundBreakCount = 0;
    let attemptActive = false;
    let attemptStartedAt = 0;
    let previousVoiceActive = false;
    let resultDispatched = false;

    const isMazeMode = () => document.body.classList.contains("mazeMode");
    const resetScore = () => {
      soundBreakCount = 0;
      attemptActive = false;
      attemptStartedAt = 0;
      previousVoiceActive = false;
      resultDispatched = false;
    };

    const originalPointerDown = game.onPointerDown?.bind(game);
    if (originalPointerDown) {
      game.onPointerDown = (point, brushSize) => {
        const accepted = originalPointerDown(point, brushSize);
        if (isMazeMode() && accepted !== false) {
          if (!attemptActive) {
            soundBreakCount = 0;
            attemptStartedAt = performance.now();
            resultDispatched = false;
          }
          attemptActive = true;
          previousVoiceActive = soundDraw.getState().voiceActive;
        }
        return accepted;
      };
    }

    const originalCanDraw = game.canDraw?.bind(game);
    if (originalCanDraw) {
      game.canDraw = (point, brushSize) => {
        const accepted = originalCanDraw(point, brushSize);
        if (isMazeMode() && accepted === false && attemptActive) resetScore();
        return accepted;
      };
    }

    ["retryMaze", "newMaze", "changeMazeDifficulty", "exitMaze", "startMaze"].forEach(id => {
      document.getElementById(id)?.addEventListener("click", resetScore);
    });
    document.querySelectorAll("[data-maze-difficulty]").forEach(button => {
      button.addEventListener("click", resetScore);
    });

    const difficultyKey = label => ({ 쉬움: "easy", 보통: "normal", 어려움: "hard" }[label] || "easy");

    const observer = new MutationObserver(() => {
      if (mazeResult.classList.contains("hidden") || resultDispatched) return;

      const originalText = mazeResultText.textContent
        .replace(/\s*·\s*소리 끊김\s*\d+회\s*$/, "")
        .replace(/\s*·\s*완료 시간\s*[\d.]+초\s*$/, "");
      const metrics = originalText.match(/정답 길이\s*(\d+)칸\s*·\s*방향 전환\s*(\d+)회/);
      const difficultyLabel = mazeMenu.textContent.replace(/^미로\s*·\s*/, "").trim() || "쉬움";
      const elapsedMs = Math.max(100, Math.round(performance.now() - attemptStartedAt));
      const elapsedSeconds = (elapsedMs / 1000).toFixed(1);

      mazeResultText.textContent = `${originalText} · 소리 끊김 ${soundBreakCount}회 · 완료 시간 ${elapsedSeconds}초`;
      resultDispatched = true;

      dispatchEvent(new CustomEvent("sounddraw:maze-complete", {
        detail: {
          attemptId: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          difficulty: difficultyKey(difficultyLabel),
          difficultyLabel,
          soundBreaks: soundBreakCount,
          elapsedMs,
          pathLength: Number(metrics?.[1] || 0),
          turns: Number(metrics?.[2] || 0),
          deadEnds: 0
        }
      }));
    });
    observer.observe(mazeResult, { attributes: true, attributeFilter: ["class"] });

    function monitorVoiceBreaks() {
      const state = soundDraw.getState();
      const counting = isMazeMode() && attemptActive && state.touching && mazeResult.classList.contains("hidden");
      if (counting && previousVoiceActive && !state.voiceActive) soundBreakCount += 1;
      previousVoiceActive = state.voiceActive;
      requestAnimationFrame(monitorVoiceBreaks);
    }
    requestAnimationFrame(monitorVoiceBreaks);
  }

  removeCircleCourse();
  requestAnimationFrame(removeCircleCourse);
  addEventListener("load", installMazeScoreTracking, { once: true });
})();
