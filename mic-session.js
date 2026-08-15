(() => {
  "use strict";

  if (!navigator.mediaDevices?.getUserMedia) return;

  const originalGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  let cachedStream = null;
  const originalStops = new WeakMap();

  function prepareTrack(track) {
    if (originalStops.has(track)) return;
    const originalStop = track.stop.bind(track);
    originalStops.set(track, originalStop);
    track.stop = () => {
      track.enabled = false;
    };
  }

  function streamIsReusable(stream) {
    if (!stream) return false;
    const tracks = stream.getAudioTracks();
    return tracks.length > 0 && tracks.every(track => track.readyState === "live");
  }

  navigator.mediaDevices.getUserMedia = async constraints => {
    const requestsAudio = Boolean(constraints?.audio);
    const requestsVideo = Boolean(constraints?.video);

    if (requestsAudio && !requestsVideo && streamIsReusable(cachedStream)) {
      cachedStream.getAudioTracks().forEach(track => {
        track.enabled = true;
      });
      return cachedStream;
    }

    const stream = await originalGetUserMedia(constraints);
    if (requestsAudio && !requestsVideo) {
      cachedStream = stream;
      cachedStream.getAudioTracks().forEach(prepareTrack);
    }
    return stream;
  };

  function releaseMicrophone() {
    if (!cachedStream) return;
    cachedStream.getTracks().forEach(track => {
      const originalStop = originalStops.get(track);
      if (originalStop) originalStop();
    });
    cachedStream = null;
  }

  addEventListener("pagehide", releaseMicrophone, { once: true });
})();
