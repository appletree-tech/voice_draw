import { defineConfig } from '@apps-in-toss/web-framework/config';

export default defineConfig({
  appName: 'sound-draw',
  brand: {
    displayName: 'Sound Draw',
    primaryColor: '#6C63FF',
    icon: '',
  },
  web: {
    host: 'localhost',
    port: 5173,
    commands: {
      dev: 'vite --host 0.0.0.0',
      build: 'vite build',
    },
  },
  // WebView microphone access uses the standard Web API (getUserMedia),
  // so no Apps in Toss native permission is declared here.
  permissions: [],
  outdir: 'dist',
  webViewProps: {
    type: 'game',
  },
});
