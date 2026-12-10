import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['{shared,api,web,infra}/src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['{shared,api,web,infra}/src/**/*.{ts,tsx}'],
      thresholds: {
        lines: 80,
        'shared/src/**': { lines: 100 },
      },
    },
  },
});
