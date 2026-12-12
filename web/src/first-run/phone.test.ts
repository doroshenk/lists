// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isInstalled, isIphone, isPhone, phoneType } from './phone';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('phoneType', () => {
  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15', 'iphone'],
    ['Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36', 'android'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', 'iphone'],
  ])('of %s is %s', (userAgent, expected) => {
    expect(phoneType(userAgent)).toBe(expected);
  });
});

describe('isPhone', () => {
  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15', true],
    ['Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36', true],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', false],
  ])('of %s is %s', (userAgent, expected) => {
    expect(isPhone(userAgent)).toBe(expected);
  });
});

describe('isIphone', () => {
  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15', true],
    ['Mozilla/5.0 (iPad; CPU OS 12_0 like Mac OS X) AppleWebKit/605.1.15', true],
    ['Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36', false],
  ])('of %s is %s', (userAgent, expected) => {
    expect(isIphone(userAgent)).toBe(expected);
  });
});

describe('isInstalled', () => {
  const stub = (standalone: boolean | undefined, displayMode: boolean) => {
    vi.stubGlobal('matchMedia', () => ({ matches: displayMode }));
    vi.stubGlobal('navigator', { standalone });
  };

  it.each([
    ['in an ordinary browser tab', undefined, false, false],
    ['in Safari', false, false, false],
    ['opened from an Android home screen', undefined, true, true],
    ['opened from an iPhone home screen', true, false, true],
  ])('%s', (_, standalone, displayMode, expected) => {
    stub(standalone, displayMode);

    expect(isInstalled()).toBe(expected);
  });
});
