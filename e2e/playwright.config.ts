// End-to-end tests (WP19). They run against the web app. The setup project makes the advocate link and drafted order
// the persona flows need (specs/prepare.setup.ts), from the seeded demo database. A spec that depends on a work package
// not yet merged is marked test.fixme, with the reason, so the suite says what is not covered.
import { defineConfig, devices } from "@playwright/test";
import { loadE2eEnv } from "./support/load-env";

// Read web/.env.local before the workers start, so every process sees the same values.
loadE2eEnv();

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "./specs",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // 15 s for each expectation. A dev server compiles a page on its first request, which on a slow machine takes longer
  // than the 5 s default; a production build does not. The assertions are unchanged; only the wait is longer.
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    // A local Chrome for machines where Playwright's own browser cannot be downloaded (E2E_CHROME_PATH). CI leaves it unset.
    launchOptions: process.env.E2E_CHROME_PATH ? { executablePath: process.env.E2E_CHROME_PATH } : {},
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /prepare\.setup\.ts$/ },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
      testIgnore: /prepare\.setup\.ts$/,
    },
  ],
  // E2E_PROD=1 runs the web app as a production build (the same build the live demo runs). It is the recommended way on
  // a slow machine: the build takes a few minutes once, and then no page compiles while a test waits for it.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : process.env.E2E_PROD
      ? {
          command: "npm --prefix ../web run build && npm --prefix ../web run start",
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 600_000,
        }
      : {
          command: "npm --prefix ../web run dev",
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
});
