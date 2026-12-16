import { defineConfig, devices } from "@playwright/test";

const port = 3100;

// Runs against a production build: `npm run build` first.
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  // No traces or videos: CI output of this repository is public.
  reporter: "list",
  use: { ...devices["Pixel 7"], viewport: { width: 360, height: 740 }, baseURL: `http://localhost:${port}` },
  webServer: {
    command: `npm run start -- --port ${port}`,
    url: `http://localhost:${port}/privacy`,
    reuseExistingServer: false,
  },
});
