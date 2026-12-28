import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  workers: 3,
  fullyParallel: true,
  timeout: 30_000,
  use: {
    baseURL: "http://localhost:3000",
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
  webServer: { command: "npm run start", url: "http://localhost:3000/sign-in", reuseExistingServer: true },
});
