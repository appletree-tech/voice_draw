(() => {
  "use strict";

  const micButton = document.getElementById("mic");
  const startMicButton = document.getElementById("startMic");
  if (!micButton || !startMicButton) return;

  const originalMicHandler = micButton.onclick;

  micButton.onclick = event => {
    const isRunning = micButton.textContent.includes("중지");
    if (isRunning) {
      originalMicHandler?.call(micButton, event);
      return;
    }

    startMicButton.click();
  };
})();
