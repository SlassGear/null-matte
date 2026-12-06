import { defineConfig, devices } from "@playwright/test";

const staticUrl = process.env.KEYER_TEST_URL;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 45_000,
  workers: 2,
  reporter: "line",
  use: { baseURL: staticUrl ?? "http://127.0.0.1:18772/", trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], launchOptions: { args: ["--disable-gpu"] } } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
  ],
  webServer: staticUrl ? undefined : {
    command: "pnpm preview --port 18772",
    url: "http://127.0.0.1:18772/",
    timeout: 30_000,
    reuseExistingServer: false,
  },
});
