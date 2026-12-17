const { spawn, spawnSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

const envFile = path.resolve("server", ".env");
let envText = "";
try { envText = readFileSync(envFile, "utf8"); } catch {}
const configuredUri = process.env.MONGODB_URI || envText.match(/^MONGODB_URI\s*=\s*(.+)$/m)?.[1]?.trim();
if (!configuredUri) {
  console.error("Không tìm thấy MONGODB_URI trong môi trường hoặc server/.env");
  process.exit(2);
}

let databaseName = "";
try { databaseName = new URL(configuredUri).pathname.replace(/^\//, "").split("?")[0]; } catch {}
// Mongoose/MongoDB dùng database "test" khi URI không khai báo pathname.
if (!databaseName) databaseName = "test";
const safeName = /(^|[-_])(test|e2e)([-_]|$)/i.test(databaseName);
if (!safeName && process.env.E2E_ALLOW_DATABASE_MUTATION !== "true") {
  console.error(`Từ chối chạy E2E trên database '${databaseName || "không xác định"}'.`);
  console.error("Dùng database có tên test/e2e, hoặc xác nhận bằng E2E_ALLOW_DATABASE_MUTATION=true.");
  process.exit(2);
}

const canConnect = (host, port) => new Promise((resolve) => {
  const socket = net.createConnection({ host, port });
  const finish = (open) => {
    socket.destroy();
    resolve(open);
  };
  socket.setTimeout(500);
  socket.once("connect", () => finish(true));
  socket.once("timeout", () => finish(false));
  socket.once("error", () => finish(false));
});
const isPortOpen = async (port) =>
  (await Promise.all([
    canConnect("127.0.0.1", port),
    canConnect("::1", port),
  ])).some(Boolean);

const stopProcessTree = (child, signal) => {
  if (!child?.pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
    return;
  }
  child.kill(signal);
};

const services = [
  {
    name: "ROUTER",
    port: 8777,
    command: "set PYTHONUTF8=1&& py -3 tools/routing-rules/graph_viewer.py --compact data/routing-compact-allhanoi/20261210T115104576338Z --port 8777",
  },
  { name: "API", port: 5000, command: "npm run dev --prefix server" },
  {
    name: "WEB",
    port: 5173,
    command: "npm run dev --prefix client -- --host 127.0.0.1 --port 5173 --strictPort",
  },
];

const main = async () => {
  const readinessServer = http.createServer(async (request, response) => {
    if (request.url !== "/ready") {
      response.writeHead(404).end();
      return;
    }
    const ready = (await Promise.all(services.map(({ port }) => isPortOpen(port)))).every(Boolean);
    response.writeHead(ready ? 200 : 503, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ ready }));
  });
  await new Promise((resolve, reject) => {
    readinessServer.once("error", reject);
    readinessServer.listen(4399, "127.0.0.1", resolve);
  });

  const missing = [];
  for (const service of services) {
    if (await isPortOpen(service.port)) {
      console.log(`[E2E] Tái sử dụng ${service.name} đang chạy ở cổng ${service.port}.`);
    } else {
      missing.push(service);
    }
  }

  if (!missing.length) {
    console.log("[E2E] Cả ba dịch vụ đã sẵn sàng; không cần khởi động thêm.");
    const hold = setInterval(() => {}, 60_000);
    for (const signal of ["SIGINT", "SIGTERM"]) {
      process.on(signal, () => {
        clearInterval(hold);
        readinessServer.close(() => process.exit(0));
      });
    }
    return;
  }

  console.log(`[E2E] Khởi động phần còn thiếu: ${missing.map(({ name }) => name).join(", ")}.`);
  const args = missing.length === 1
    ? [missing[0].command]
    : [
        `npx concurrently -k -n ${missing.map(({ name }) => name).join(",")}`,
        ...missing.map(({ command }) => `"${command}"`),
      ];
  const command = args.join(" ");
  const child = spawn(command, [], {
    cwd: path.resolve("."),
    stdio: "inherit",
    shell: true,
    env: {
      ...process.env,
      E2E_TEST_MODE: "true",
      CRAWLER_SCHEDULER_ENABLED: "false",
    },
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      stopProcessTree(child, signal);
      readinessServer.close();
    });
  }
  child.on("exit", (code) => readinessServer.close(() => process.exit(code ?? 1)));
};

main().catch((error) => {
  console.error(`[E2E] Không thể chuẩn bị dịch vụ: ${error.message}`);
  process.exit(1);
});
