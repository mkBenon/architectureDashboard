import { defineConfig, devices } from "@playwright/test";

const frontendUrl = process.env.QA_FRONTEND_URL || process.env.PLAYWRIGHT_BASE_URL || "http://localhost:5173";
const outputDir = process.env.QA_PLAYWRIGHT_OUTPUT_DIR || "data/playwright-output";

export default defineConfig({
  expect: {
    timeout: 10_000,
  },
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  outputDir,
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
      },
    },
  ],
  reporter: [
    ["html", { open: "never", outputFolder: process.env.QA_PLAYWRIGHT_HTML_REPORT || "data/playwright-report" }],
    ["json", { outputFile: process.env.QA_PLAYWRIGHT_JSON_REPORT || "data/playwright-report/results.json" }],
  ],
  retries: process.env.CI ? 1 : 0,
  testDir: "./tests/e2e",
  timeout: 60_000,
  use: {
    baseURL: frontendUrl,
    screenshot: "only-on-failure",
    trace: "on-first-retry",
    video: "retain-on-failure",
  },
  webServer:
    process.env.QA_FRONTEND_URL || process.env.PLAYWRIGHT_BASE_URL
      ? undefined
      : [
          {
            command: "npm run dev:api",
            reuseExistingServer: !process.env.CI,
            url: "http://localhost:5174/api/health",
          },
          {
            command: "npm run dev:web",
            reuseExistingServer: !process.env.CI,
            url: frontendUrl,
          },
        ],
  workers: Number(process.env.QA_PLAYWRIGHT_WORKERS || 2),
});
