const { defineConfig, devices } = require("@playwright/test");
const path = require("node:path");

const runId = process.env.E2E_RUN_ID || "manual";
const artifactRoot = path.join("data", "e2e-artifacts", runId);

module.exports = defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 15_000 },
  outputDir: path.join(artifactRoot, "test-results"),
  reporter: [
    ["line"],
    ["json", { outputFile: path.join(artifactRoot, "results.json") }],
    ["html", { outputFolder: path.join(artifactRoot, "html"), open: "never" }],
  ],
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://localhost:5173",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: process.env.E2E_REUSE_SERVER === "true" ? undefined : {
    command: "node scripts/start-e2e-services.js",
    url: "http://127.0.0.1:4399/ready",
    timeout: 240_000,
    reuseExistingServer: false,
    stdout: "pipe",
    stderr: "pipe",
  },
});
