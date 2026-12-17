import { createHash } from "node:crypto";
import { appendFile, mkdir, rename, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ENDPOINT = "https://ngapung-hanoi.vais.vn/_serverFn/e5206c6e00464924a4555a84dfaa295466901c8a7e5d216b92651868dc5751a1";
const DEFAULT_INTERVAL_MINUTES = 5;
const MAX_LOG_BYTES = 5 * 1024 * 1024;
const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const defaultOutput = path.resolve(scriptDirectory, "../tmp/ihanoi-flood-monitor.ndjson");

const valueOf = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
};

const endpoint = valueOf("--endpoint", process.env.IHANOI_FLOOD_ENDPOINT || DEFAULT_ENDPOINT);
const intervalMinutes = Number(valueOf("--interval-minutes", String(DEFAULT_INTERVAL_MINUTES)));
const output = path.resolve(valueOf("--output", defaultOutput));
const runOnce = process.argv.includes("--once");

if (!Number.isFinite(intervalMinutes) || intervalMinutes <= 0) {
  throw new Error("--interval-minutes phải là số lớn hơn 0");
}

const fingerprint = (value) => createHash("sha256").update(value).digest("hex");

const deserializeNode = (node) => {
  if (!node || typeof node !== "object") return node;

  if (node.t === 0 || node.t === 1) return node.s;
  if (node.t === 2) return [null, undefined, true, false][node.s];
  if (node.t === 9) return (node.a || []).map(deserializeNode);
  if (node.t === 10 || node.t === 11) {
    const keys = node.p?.k || [];
    const values = node.p?.v || [];
    return Object.fromEntries(keys.map((key, index) => [key, deserializeNode(values[index])]));
  }

  return node;
};

const deserializeResponse = (body) => {
  const envelope = deserializeNode(JSON.parse(body));
  if (envelope?.error) throw new Error(`Server Function error: ${JSON.stringify(envelope.error)}`);
  return envelope?.result;
};

const rotateLogIfNeeded = async () => {
  const info = await stat(output).catch(() => null);
  if (!info || info.size < MAX_LOG_BYTES) return;

  const archive = `${output}.${new Date().toISOString().replaceAll(":", "-")}`;
  await rename(output, archive);
  console.log(`Đã chuyển log cũ sang ${archive}`);
};

const appendRecord = async (record) => {
  await mkdir(path.dirname(output), { recursive: true });
  await rotateLogIfNeeded();
  await appendFile(output, `${JSON.stringify(record)}\n`, "utf8");
};

let lastFingerprint = null;
let stopped = false;

const poll = async () => {
  const checkedAt = new Date().toISOString();

  try {
    const response = await fetch(endpoint, {
      headers: {
        accept: "application/x-tss-framed, application/x-ndjson, application/json",
        referer: "https://ngapung-hanoi.vais.vn/",
        "sec-fetch-site": "same-origin",
        "x-tsr-serverfn": "true",
      },
      signal: AbortSignal.timeout(15_000),
    });
    const body = await response.text();
    const currentFingerprint = fingerprint(`${response.status}:${body}`);

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${body.slice(0, 300)}`);
    }

    if (currentFingerprint !== lastFingerprint) {
      let data;
      try {
        data = deserializeResponse(body);
      } catch (error) {
        throw new Error(`Không giải mã được response: ${error.message}`);
      }

      const locations = Array.isArray(data) ? data : [];
      const nonRainfallLocations = locations.filter((location) =>
        location.data_types?.some((type) => type.data_code !== "rainfall")
        || location.display_data_code !== "rainfall"
      );

      await appendRecord({
        checkedAt,
        endpoint,
        status: response.status,
        locationCount: locations.length,
        nonRainfallLocationCount: nonRainfallLocations.length,
        nonRainfallLocations,
        locations,
      });
      lastFingerprint = currentFingerprint;
      console.log(
        `[${checkedAt}] Có ${locations.length} địa điểm, ${nonRainfallLocations.length} địa điểm không phải trạm mưa; đã ghi vào ${output}`,
      );
    } else {
      console.log(`[${checkedAt}] Không thay đổi`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const currentFingerprint = fingerprint(`error:${message}`);

    if (currentFingerprint !== lastFingerprint) {
      await appendRecord({ checkedAt, endpoint, error: message });
      lastFingerprint = currentFingerprint;
    }
    console.error(`[${checkedAt}] Kiểm tra thất bại: ${message}`);
  }
};

const stop = () => {
  stopped = true;
  console.log("Đã dừng monitor.");
};

process.once("SIGINT", stop);
process.once("SIGTERM", stop);

await poll();

while (!runOnce && !stopped) {
  await new Promise((resolve) => setTimeout(resolve, intervalMinutes * 60_000));
  if (!stopped) await poll();
}
