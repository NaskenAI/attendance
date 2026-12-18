import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { WEBHOOK_SECRET } from "./tests/helpers/webhooks";

const port = 3100;
const servicesPort = 3199;

/** Settings for the app under test: made up, or from the local database. Workers do not need them. */
function testSettings(): Record<string, string> {
  if (process.env.TEST_WORKER_INDEX !== undefined) return {};
  const status = execFileSync("npx", ["supabase", "status", "-o", "json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const key = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  return {
    SUPABASE_SECRET_KEY: JSON.parse(status).SECRET_KEY,
    CRON_SECRET: "test-cron-secret",
    // Team emails go to the stand-in. Without a sender, the app's own emails are off.
    RESEND_API_KEY: "test-key",
    RESEND_TEST_URL: `http://localhost:${servicesPort}`,
    RESEND_WEBHOOK_SECRET: WEBHOOK_SECRET,
    EMAIL_FROM: "",
    ACCESS_REQUEST_EMAIL_FROM: "",
    GITHUB_TEST_URL: `http://localhost:${servicesPort}`,
    GITHUB_APP_ID: "1",
    GITHUB_APP_INSTALLATION_ID: "1",
    GITHUB_APP_CLIENT_ID: "test-client",
    GITHUB_APP_CLIENT_SECRET: "test-client-secret",
    GITHUB_APP_PRIVATE_KEY: key.export({ type: "pkcs1", format: "pem" }).toString(),
    ANTHROPIC_API_KEY: "test-key",
    ANTHROPIC_BASE_URL: `http://localhost:${servicesPort}/anthropic`,
  };
}

// Runs against a production build: `npm run build` first.
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  // No traces or videos: CI output of this repository is public.
  reporter: "list",
  // The first sign-in saves the browser's time zone, so every browser is in India unless a test says otherwise.
  use: { ...devices["Pixel 7"], viewport: { width: 360, height: 740 }, baseURL: `http://localhost:${port}`, timezoneId: "Asia/Kolkata" },
  webServer: [
    {
      command: `node tests/helpers/fake-services.mts ${servicesPort}`,
      url: `http://localhost:${servicesPort}/ready`,
      reuseExistingServer: false,
    },
    {
      command: `npm run start -- --port ${port}`,
      url: `http://localhost:${port}/privacy`,
      reuseExistingServer: false,
      env: testSettings(),
    },
  ],
});
