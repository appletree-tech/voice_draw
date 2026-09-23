(() => {
  "use strict";

  const removeCircleCourse = () => {
    document.querySelector('[data-course="ㅇ"]')?.remove();
  };

  function installMainFlow() {
    if (window.__soundDrawMainFlowInstalled) return;

    const startLayer = document.getElementById("startLayer");
    const startSection = startLayer?.querySelector("section");
    const freeButton = document.getElementById("startMic");
    const originalPracticeButton = document.getElementById("startGame");
    const originalGameButton = document.getElementById("startMaze");
    const originalRankingButton = document.getElementById("openRanking");
    const coursePicker = document.getElementById("coursePicker");
    const difficultyLayer = document.getElementById("mazeDifficulty");
    const rankingLayer = document.getElementById("rankingLayer");
    const closeCoursePicker = document.getElementById("closeCoursePicker");
    const closeDifficulty = document.getElementById("closeMazeDifficulty");
    const closeRanking = document.getElementById("closeRanking");
    const exitPractice = document.getElementById("exitGame");
    const exitMaze = document.getElementById("exitMaze");
    const header = document.querySelector("#app > header");

    if (!startLayer || !startSection || !freeButton || !originalPracticeButton ||
        !originalGameButton || !originalRankingButton || !coursePicker ||
        !difficultyLayer || !rankingLayer || !header) {
      requestAnimationFrame(installMainFlow);
      return;
    }

    window.__soundDrawMainFlowInstalled = true;

    document.getElementById("mic")?.classList.remove("hidden");
    document.getElementById("startDemo")?.classList.add("hidden");
    originalPracticeButton.classList.add("hidden");
    originalGameButton.classList.add("hidden");
    originalRankingButton.classList.add("hidden");

    startSection.querySelector(".lead").textContent = "소리로 자유롭게 그리거나 게임에 도전하세요.";
    freeButton.className = "mainModeCard freeModeCard";
    freeButton.innerHTML = "<strong>자유 모드</strong><span>소리에 따라 자유롭게 그려보세요</span>";

    const mazeButton = document.createElement("button");
    mazeButton.id = "openMazeHub";
    mazeButton.type = "button";
    mazeButton.className = "mainModeCard mazeModeCard";
    mazeButton.setAttribute("aria-label", "게임 모드 열기");
    mazeButton.innerHTML = "<strong>게임 모드</strong><span>연습하거나 게임에 도전하세요</span>";

    const modeGrid = document.createElement("div");
    modeGrid.className = "mainModeGrid";
    freeButton.before(modeGrid);
    modeGrid.append(freeButton, mazeButton);

    const homeButton = document.createElement("button");
    homeButton.id = "homeMenu";
    homeButton.type = "button";
    homeButton.className = "iconButton hidden";
    homeButton.setAttribute("aria-label", "처음으로");
    homeButton.title = "처음으로";
    homeButton.textContent = "←";
    header.prepend(homeButton);

    const mazeHub = document.createElement("div");
    mazeHub.id = "mazeHub";
    mazeHub.className = "modalLayer hidden";
    mazeHub.setAttribute("aria-modal", "true");
    mazeHub.setAttribute("role", "dialog");
    mazeHub.setAttribute("aria-label", "게임 모드 메뉴");
    mazeHub.innerHTML = `
      <section>
        <div class="modalHeader">
          <div>
            <h2>게임 모드</h2>
            <p>미로 게임에 도전하거나 자음 코스로 연습하세요.</p>
          </div>
          <button id="closeMazeHub" class="iconButton" type="button" aria-label="처음으로">×</button>
        </div>
        <div class="mazeHubGrid">
          <button id="openGameMenu" class="hubCard gameHubCard" type="button">
            <strong>미로 게임</strong>
            <span>난이도를 고르고 기록에 도전</span>
          </button>
          <button id="openPracticeMenu" class="hubCard practiceHubCard" type="button">
            <strong>연습</strong>
            <span>자음 코스를 따라 조작 연습</span>
          </button>
        </div>
      </section>`;
    document.body.append(mazeHub);

    const difficultySection = difficultyLayer.querySelector("section");
    const rankingFromGame = document.createElement("button");
    rankingFromGame.id = "openRankingFromGameMenu";
    rankingFromGame.type = "button";
    rankingFromGame.className = "rankingMenuButton";
    rankingFromGame.textContent = "랭킹 보기";
    difficultySection?.append(rankingFromGame);

    const gameHeading = difficultyLayer.querySelector("h2");
    const gameDescription = difficultyLayer.querySelector(".modalHeader p");
    if (gameHeading) gameHeading.textContent = "미로 게임";
    if (gameDescription) gameDescription.textContent = "난이도를 선택하거나 랭킹을 확인하세요.";

    if (exitPractice) exitPractice.textContent = "게임 메뉴로";
    if (exitMaze) exitMaze.textContent = "게임 메뉴로";

    let rankingReturnTarget = "main";

    function showMain() {
      window.SoundDraw?.pause();
      window.SoundDrawGame?.deactivate?.();
      document.getElementById("gameResult").classList.add("hidden");
      document.getElementById("mazeResult").classList.add("hidden");
      mazeHub.classList.add("hidden");
      coursePicker.classList.add("hidden");
      difficultyLayer.classList.add("hidden");
      rankingLayer.classList.add("hidden");
      homeButton.classList.add("hidden");
      startLayer.classList.remove("hidden");
    }

    window.SoundDrawNavigation = {
      home: showMain,
      back() {
        if (window.SoundDrawAudience?.cancel()) return true;
        const privacy = document.getElementById("privacyLayer");
        if (privacy && !privacy.classList.contains("hidden")) { privacy.classList.add("hidden"); return true; }
        if (!startLayer.classList.contains("hidden")) return false;
        showMain();
        return true;
      }
    };

    function showMazeHub() {
      startLayer.classList.add("hidden");
      coursePicker.classList.add("hidden");
      difficultyLayer.classList.add("hidden");
      rankingLayer.classList.add("hidden");
      homeButton.classList.add("hidden");
      mazeHub.classList.remove("hidden");
    }

    freeButton.addEventListener("click", () => {
      homeButton.classList.remove("hidden");
    });
    document.querySelectorAll('[data-course],[data-maze-difficulty]').forEach(button => {
      button.addEventListener('click', () => homeButton.classList.remove('hidden'));
    });

    homeButton.addEventListener("click", () => {
      window.SoundDraw?.stopMicrophone(false);
      window.SoundDrawGame?.deactivate?.();
      showMain();
    });

    mazeButton.addEventListener("click", showMazeHub);
    document.getElementById("closeMazeHub").addEventListener("click", showMain);

    document.getElementById("openPracticeMenu").addEventListener("click", () => {
      mazeHub.classList.add("hidden");
      originalPracticeButton.click();
    });

    document.getElementById("openGameMenu").addEventListener("click", () => {
      mazeHub.classList.add("hidden");
      originalGameButton.click();
    });

    rankingFromGame.addEventListener("click", () => {
      rankingReturnTarget = "game";
      difficultyLayer.classList.add("hidden");
      originalRankingButton.click();
    });

    closeCoursePicker?.addEventListener("click", event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      coursePicker.classList.add("hidden");
      mazeHub.classList.remove("hidden");
    }, true);

    closeDifficulty?.addEventListener("click", event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      difficultyLayer.classList.add("hidden");
      mazeHub.classList.remove("hidden");
    }, true);

    closeRanking?.addEventListener("click", event => {
      if (rankingReturnTarget !== "game") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      rankingLayer.classList.add("hidden");
      difficultyLayer.classList.remove("hidden");
      rankingReturnTarget = "main";
    }, true);

    exitPractice?.addEventListener("click", () => {
      requestAnimationFrame(showMazeHub);
    });

    exitMaze?.addEventListener("click", () => {
      requestAnimationFrame(showMazeHub);
    });
  }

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
  requestAnimationFrame(installMainFlow);
  addEventListener("load", installMazeScoreTracking, { once: true });
})();
