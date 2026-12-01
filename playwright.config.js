import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./test/browser",
  timeout: 70000,
  workers: 3,
  fullyParallel: true,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:4198",
    headless: true,
    launchOptions: process.env.CHROME_BIN
      ? { executablePath: process.env.CHROME_BIN }
      : {},
  },
  webServer: {
    command: "node scripts/serve.js",
    env: { PORT: "4198" },
    url: "http://127.0.0.1:4198",
    reuseExistingServer: false,
  },
});
