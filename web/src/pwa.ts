import { light } from './theme/tokens';

/** The web app manifest: how the app looks once it is on a home screen. */
export const manifest = {
  name: 'Lists',
  short_name: 'Lists',
  description: 'Shared shopping lists that work with no signal.',
  lang: 'en',
  id: '/',
  start_url: '/',
  scope: '/',
  display: 'standalone' as const,
  theme_color: light.background,
  background_color: light.background,
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};

/**
 * Matches paths whose last part has a dot: files, not screens of the app. The service worker
 * answers every other path with the app, the same rule CloudFront uses (APP_ROUTE_FUNCTION in
 * infra/src/web-stack.ts).
 */
export const FILE_PATH = /^[^?]*\.[^/?]*(\?|$)/;
