export type PhoneType = 'iphone' | 'android';

/** Which phone's steps to show first. Computers get the iPhone ones; either can be picked. */
export const phoneType = (userAgent = navigator.userAgent): PhoneType =>
  /android/i.test(userAgent) ? 'android' : 'iphone';

/** Whether the app was opened from a home screen rather than in a browser tab. */
export const isInstalled = (): boolean =>
  matchMedia('(display-mode: standalone)').matches ||
  // Safari's own way of saying so.
  (navigator as { standalone?: boolean }).standalone === true;
