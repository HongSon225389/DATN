const { spawn, spawnSync } = require("node:child_process");
const { existsSync, readFileSync } = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const devMode = process.argv.includes("--dev");

const parseEnvFile = (filePath) => {
  try {
    return Object.fromEntries(
      readFileSync(filePath, "utf8")
        .split(/\r?\n/)
        .map((line) => line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*)\s*$/))
        .filter(Boolean)
        .map((match) => [
          match[1],
          match[2].replace(/^("|')|("|')$/g, "").trim(),
        ]),
    );
  } catch {
    return {};
  }
};

const fileEnv = parseEnvFile(path.join(root, "server", ".env"));
const env = { ...fileEnv, ...process.env };
const compactPath = path.resolve(
  root,
  env.ROUTER_COMPACT_PATH ||
    "data/routing-compact-allhanoi/20261210T115104576338Z",
);
const routerPort = Number(env.ROUTER_PORT || 8777);
const apiPort = Number(env.PORT || 5000);
const webPort = Number(env.WEB_PORT || 5173);
const routerRestartLimit = Number(env.ROUTER_RESTART_LIMIT || 5);
const routerRestartDelayMs = Number(env.ROUTER_RESTART_DELAY_MS || 2000);
const startupTimeoutMs = Number(env.STARTUP_TIMEOUT_MS || 240000);
const npmCliPath = process.env.npm_execpath || path.join(
  path.dirname(process.execPath),
  "node_modules",
  "npm",
  "bin",
  "npm-cli.js",
);

if (!existsSync(npmCliPath)) {
  throw new Error(`Không tìm thấy npm CLI tại ${npmCliPath}`);
}

for (const [name, value] of Object.entries({
  ROUTER_PORT: routerPort,
  PORT: apiPort,
  WEB_PORT: webPort,
  ROUTER_RESTART_LIMIT: routerRestartLimit,
  ROUTER_RESTART_DELAY_MS: routerRestartDelayMs,
  STARTUP_TIMEOUT_MS: startupTimeoutMs,
})) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} phải là số nguyên không âm`);
  }
}

if (!existsSync(path.join(compactPath, "metadata.json"))) {
  throw new Error(`Không tìm thấy compact graph hợp lệ tại ${compactPath}`);
}

const pythonSpec = () => {
  if (env.PYTHON_COMMAND?.trim()) {
    const [command, ...args] = env.PYTHON_COMMAND.trim().split(/\s+/);
    return { command, args };
  }
  return process.platform === "win32"
    ? { command: "py", args: ["-3"] }
    : { command: "python3", args: [] };
};

const children = new Map();
let stopping = false;
let routerRestarts = 0;

const log = (name, message) => console.log(`[${name}] ${message}`);

const stopProcessTree = (child) => {
  if (!child?.pid || child.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
  } else {
    child.kill("SIGTERM");
  }
};

const shutdown = (exitCode = 0) => {
  if (stopping) return;
  stopping = true;
  for (const child of children.values()) stopProcessTree(child);
  setTimeout(() => process.exit(exitCode), 100);
};

const spawnService = (name, command, args, options = {}) => {
  log(name, `${command} ${args.join(" ")}`);
  const child = spawn(command, args, {
    cwd: root,
    stdio: "inherit",
    windowsHide: true,
    env: {
      ...process.env,
      ...options.env,
    },
  });
  children.set(name, child);
  child.once("error", (error) => {
    console.error(`[${name}] Không thể khởi động: ${error.message}`);
    shutdown(1);
  });
  return child;
};

const waitForHttp = async (url, label) => {
  const deadline = Date.now() + startupTimeoutMs;
  let lastError = "chưa phản hồi";
  while (!stopping && Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (response.ok) {
        log(label, `Sẵn sàng: ${url}`);
        return;
      }
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error.message;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`${label} không sẵn sàng sau ${startupTimeoutMs} ms (${lastError})`);
};

const startRouter = () => {
  const python = pythonSpec();
  const child = spawnService(
    "ROUTER",
    python.command,
    [
      ...python.args,
      "tools/routing-rules/graph_viewer.py",
      "--compact",
      compactPath,
      "--port",
      String(routerPort),
    ],
    {
      env: {
        PYTHONUTF8: "1",
        ...(env.ROUTER_PRELOAD ? { ROUTER_PRELOAD: env.ROUTER_PRELOAD } : {}),
      },
    },
  );

  child.once("exit", (code, signal) => {
    children.delete("ROUTER");
    if (stopping) return;
    if (routerRestarts >= routerRestartLimit) {
      console.error(`[ROUTER] Đã vượt giới hạn ${routerRestartLimit} lần khởi động lại`);
      shutdown(code || 1);
      return;
    }
    routerRestarts += 1;
    log(
      "ROUTER",
      `Dừng bất thường (code=${code}, signal=${signal}); khởi động lại lần ${routerRestarts}/${routerRestartLimit}`,
    );
    setTimeout(startRouter, routerRestartDelayMs);
  });
  return child;
};

const main = async () => {
  startRouter();
  await waitForHttp(`http://127.0.0.1:${routerPort}/api/info`, "ROUTER");

  const api = spawnService(
    "API",
    process.execPath,
    [npmCliPath, "run", devMode ? "dev" : "start", "--prefix", "server"],
    {
      env: {
        ROUTER_BASE_URL: `http://127.0.0.1:${routerPort}`,
        NODE_ENV: env.NODE_ENV || (devMode ? "development" : "production"),
      },
    },
  );
  api.once("exit", (code, signal) => {
    if (!stopping) {
      console.error(`[API] Dừng bất thường (code=${code}, signal=${signal})`);
      shutdown(code || 1);
    }
  });
  await waitForHttp(`http://127.0.0.1:${apiPort}/api/health/ready`, "API");

  const web = spawnService(
    "WEB",
    process.execPath,
    devMode
      ? [
          npmCliPath, "run", "dev", "--prefix", "client", "--",
          "--host", "0.0.0.0", "--port", String(webPort), "--strictPort",
        ]
      : [
          npmCliPath, "run", "preview", "--prefix", "client", "--",
          "--host", "0.0.0.0", "--port", String(webPort), "--strictPort",
        ],
    { env: { NODE_ENV: env.NODE_ENV || (devMode ? "development" : "production") } },
  );
  web.once("exit", (code, signal) => {
    if (!stopping) {
      console.error(`[WEB] Dừng bất thường (code=${code}, signal=${signal})`);
      shutdown(code || 1);
    }
  });
  await waitForHttp(`http://127.0.0.1:${webPort}`, "WEB");

  log("SYSTEM", "Router, API và web đã sẵn sàng");
};

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => shutdown(0));
}

process.on("uncaughtException", (error) => {
  console.error(`[SYSTEM] ${error.stack || error.message}`);
  shutdown(1);
});

main().catch((error) => {
  console.error(`[SYSTEM] Không thể khởi động: ${error.message}`);
  shutdown(1);
});
