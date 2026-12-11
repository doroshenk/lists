import type { Stage } from './github-deploy-stack';

/** Each stage's hostname: the app is served there, and sign-in codes are emailed from it. */
export const APP_DOMAINS: Record<Stage, string> = {
  dev: 'dev.lists.doroshenk.com',
  prod: 'lists.doroshenk.com',
};
