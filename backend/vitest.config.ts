import { defineConfig } from 'vitest/config';

// Each database test starts a fresh in-memory Postgres (WebAssembly), which takes a few seconds
// on a busy machine, so setup hooks get more time than vitest's 10 s default.
export default defineConfig({
  test: {
    hookTimeout: 60000,
    testTimeout: 60000,
  },
});
