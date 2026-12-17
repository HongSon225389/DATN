const { spawnSync } = require("node:child_process");
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const parseEnvFile = (filePath) => {
  try {
    return Object.fromEntries(
      readFileSync(filePath, "utf8")
        .split(/\r?\n/)
        .map((line) => line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*)\s*$/))
        .filter(Boolean)
        .map((match) => {
          const value = match[2].replace(/^("|')|("|')$/g, "").trim();
          return [match[1], value];
        }),
    );
  } catch {
    return {};
  }
};

const placeholders = new Set([
  "email-admin",
  "admin@example.com",
  "mat-khau-admin",
]);
const serverEnv = parseEnvFile(path.resolve("server", ".env"));

const suppliedEmail = process.env.E2E_ADMIN_EMAIL?.trim() || "";
const suppliedPassword = process.env.E2E_ADMIN_PASSWORD?.trim() || "";
const emailCameFromServer = !suppliedEmail || placeholders.has(suppliedEmail);
const passwordCameFromServer = !suppliedPassword || placeholders.has(suppliedPassword);

if (emailCameFromServer) process.env.E2E_ADMIN_EMAIL = serverEnv.ADMIN_EMAIL || "";
if (passwordCameFromServer) process.env.E2E_ADMIN_PASSWORD = serverEnv.ADMIN_PASSWORD || "";

const required = ["E2E_ADMIN_EMAIL", "E2E_ADMIN_PASSWORD"];
const missing = required.filter((name) => !process.env[name]?.trim());
if (missing.length) {
  console.error(`Thiếu biến môi trường: ${missing.join(", ")}`);
  console.error("Xem hướng dẫn tại docs/E2E_TESTING.md.");
  process.exit(2);
}

if (
  (!emailCameFromServer && placeholders.has(process.env.E2E_ADMIN_EMAIL.trim())) ||
  (!passwordCameFromServer && placeholders.has(process.env.E2E_ADMIN_PASSWORD.trim()))
) {
  console.error("Thông tin admin E2E vẫn là giá trị ví dụ. Hãy cấu hình tài khoản admin thật trong server/.env.");
  process.exit(2);
}

const runId = new Date().toISOString().replace(/[:.]/g, "-");
const artifactRoot = path.resolve("data", "e2e-artifacts", runId);
mkdirSync(artifactRoot, { recursive: true });

const startedAt = new Date();
const result = spawnSync(
  process.execPath,
  [path.resolve("node_modules", "@playwright", "test", "cli.js"), "test"],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      E2E_RUN_ID: runId,
      E2E_TEST_MODE: "true",
      E2E_MAIL_OUTBOX: `../data/e2e-artifacts/${runId}/mail-outbox.jsonl`,
      CRAWLER_SCHEDULER_ENABLED: "false",
    },
  },
);
const finishedAt = new Date();
const exitCode = Number.isInteger(result.status) ? result.status : 1;

if (result.error) {
  console.error(`Không khởi chạy được Playwright: ${result.error.message}`);
}

writeFileSync(
  path.join(artifactRoot, "run-summary.json"),
  JSON.stringify({
    runId,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: finishedAt - startedAt,
    exitCode,
    reports: {
      json: "results.json",
      html: "html/index.html",
      evidence: "evidence/",
    },
  }, null, 2),
);

console.log(`Bằng chứng E2E: ${artifactRoot}`);
process.exit(exitCode);
