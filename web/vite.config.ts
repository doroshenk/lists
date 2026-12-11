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
        // A new version is stored in the background and takes over once the app is closed, so an
        // open page keeps the files it was built with, even offline. Do not add skipWaiting.
        skipWaiting: false,
        clientsClaim: true,
        globPatterns: ['**/*.{html,js,css,svg,png}'],
        navigateFallbackDenylist: [FILE_PATH],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
