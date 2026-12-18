import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  fullyParallel: false,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:15173",
    timezoneId: "America/Chicago",
    trace: "retain-on-failure",
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ["--use-gl=angle", "--use-angle=swiftshader"] },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    { command: "../.venv/bin/python e2e/backend.py", url: "http://127.0.0.1:18000/api/health/", timeout: 20_000, reuseExistingServer: false },
    { command: "npm run dev -- --port 15173 --strictPort --config e2e/vite.config.ts", url: "http://127.0.0.1:15173", timeout: 20_000, reuseExistingServer: false },
  ],
});
