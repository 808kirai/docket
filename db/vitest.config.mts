import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Starting an in-process Postgres takes a few seconds per test file.
    hookTimeout: 60_000,
    testTimeout: 60_000,
  },
});
