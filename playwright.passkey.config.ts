import { defineConfig, devices } from "@playwright/test";
import { PORT } from "./tests/passkey/ports";

// The passkey tests talk to the real Stellar Testnet, so they are run by hand (npm run test:passkey), not in CI.
export default defineConfig({
  testDir: "tests/passkey",
  testMatch: /.*\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 240_000,
  expect: { timeout: 60_000 },
  reporter: [["list"]],
  use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: {
    command: "npx tsx --conditions=react-server --tsconfig tsconfig.json tests/passkey/server.ts",
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 240_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
