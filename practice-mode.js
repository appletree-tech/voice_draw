(() => {
  "use strict";

  const removeCircleCourse = () => {
    document.querySelector('[data-course="ㅇ"]')?.remove();
  };

  function installMazeSoundBreakScore() {
    if (window.__soundDrawMazeScoreInstalled) return;
    const game = window.SoundDrawGame;
    const soundDraw = window.SoundDraw;
    const mazeResult = document.getElementById("mazeResult");
    const mazeResultText = document.getElementById("mazeResultText");
    if (!game || !soundDraw || !mazeResult || !mazeResultText) {
      requestAnimationFrame(installMazeSoundBreakScore);
      return;
    }

    window.__soundDrawMazeScoreInstalled = true;
    let soundBreakCount = 0;
    let attemptActive = false;
    let previousVoiceActive = false;

    const isMazeMode = () => document.body.classList.contains("mazeMode");
    const resetScore = () => {
      soundBreakCount = 0;
      attemptActive = false;
      previousVoiceActive = false;
    };

    const originalPointerDown = game.onPointerDown?.bind(game);
    if (originalPointerDown) {
      game.onPointerDown = (point, brushSize) => {
        const accepted = originalPointerDown(point, brushSize);
        if (isMazeMode() && accepted !== false) {
          if (!attemptActive) soundBreakCount = 0;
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

    const observer = new MutationObserver(() => {
      if (mazeResult.classList.contains("hidden")) return;
      const baseText = mazeResultText.textContent.replace(/\s*·\s*소리 끊김\s*\d+회\s*$/, "");
      mazeResultText.textContent = `${baseText} · 소리 끊김 ${soundBreakCount}회`;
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
  addEventListener("load", installMazeSoundBreakScore, { once: true });
})();
