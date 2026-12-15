import { defineConfig, devices } from "@playwright/test"

// Isolated stack: Postgres 127.0.0.1:55432 (tmpfs, recreated each run),
// API 127.0.0.1:2126 (temp .env, fake LLM), web 127.0.0.1:3100.
// See scripts/e2e-up.sh. The dev database and backend/.env are never used.
const API = "http://127.0.0.1:2126"
const WEB = "http://127.0.0.1:3100"
// Where the API finds "OpenAI": nothing listens there unless a spec starts a
// server, so no test can reach the real one.
export const FAKE_OPENAI_PORT = 2127

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  globalSetup: "./e2e/support/global-setup.ts",
  use: {
    baseURL: WEB,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "../scripts/e2e-up.sh backend",
      env: { OPENAI_BASE_URL: `http://127.0.0.1:${FAKE_OPENAI_PORT}/v1` },
      url: `${API}/api/v1/setup/status`,
      // Never reuse: `make e2e` recreated the database under it.
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: process.env.E2E_DEBUG ? "pipe" : "ignore",
    },
    {
      command: "npm run dev -- --host 127.0.0.1 --port 3100 --strictPort",
      url: WEB,
      env: { VITE_API_URL: API },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
})
