import { describe, expect, it } from 'vitest';
import { FILE_PATH, manifest } from './pwa';
import { light } from './theme/tokens';

describe('manifest', () => {
  it('opens as an app called Lists, at My Lists, without browser bars', () => {
    expect(manifest).toMatchObject({
      name: 'Lists',
      short_name: 'Lists',
      id: '/',
      start_url: '/',
      scope: '/',
      display: 'standalone',
    });
  });

  it('starts up in the theme colors', () => {
    expect(manifest.theme_color).toBe(light.background);
    expect(manifest.background_color).toBe(light.background);
  });

  it('has the icon sizes phones need, and one Android may crop to a shape', () => {
    expect(manifest.icons.map(({ sizes, purpose }) => [sizes, purpose])).toEqual([
      ['192x192', 'any'],
      ['512x512', 'any'],
      ['512x512', 'maskable'],
    ]);
  });
});

describe('FILE_PATH', () => {
  it.each(['/', '/lists/abc-123', '/invite/token/', '/?code=a.b', '/v1.2/lists'])(
    'leaves %s to the app',
    (path) => {
      expect(FILE_PATH.test(path)).toBe(false);
    },
  );

  it.each(['/logo.png', '/assets/index-abc123.js', '/robots.txt?x=1'])(
    'sees %s as a file',
    (path) => {
      expect(FILE_PATH.test(path)).toBe(true);
    },
  );
});
