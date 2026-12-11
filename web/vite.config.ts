import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { FILE_PATH, manifest } from './src/pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      manifest,
      injectRegister: 'script-defer',
      workbox: {
        // A new version takes over in the background and shows the next time the app is opened.
        // Nothing reloads an open page, which would lose anything half typed.
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{html,js,css,svg,png}'],
        navigateFallbackDenylist: [FILE_PATH],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
