import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
if (Capacitor.isNativePlatform()) {
  const SaveImage = registerPlugin('SaveImage');
  window.SoundDrawNative = {
    saveImage: (dataUrl, filename) => SaveImage.save({ dataUrl, filename })
  };
  App.addListener('appStateChange', ({ isActive }) => {
    if (!isActive) window.SoundDraw?.pause();
  });
  App.addListener('backButton', () => {
    if (!window.SoundDrawNavigation?.back()) App.exitApp();
  });
}
