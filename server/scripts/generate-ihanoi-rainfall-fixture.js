import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parseRainfallMonitorNdjson } from "../src/services/rainfallFloodModel.js";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const serverDirectory = path.resolve(scriptDirectory, "..");
const valueOf = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
};

const input = path.resolve(valueOf("--input", path.join(serverDirectory, "tmp/ihanoi-flood-monitor.ndjson")));
const output = path.resolve(valueOf("--output", path.join(serverDirectory, "test/fixtures/ihanoi-rainfall-flood.synthetic.ndjson")));
const stationId = String(valueOf("--station-id", "43"));
const intervalValues = valueOf("--rain-values", "0,25,25").split(",").map(Number);
const intervalMinutes = Number(valueOf("--interval-minutes", "15"));
const startAt = new Date(valueOf("--start-at", "2026-12-18T08:00:00+07:00"));

if (!intervalValues.length || intervalValues.some((value) => !Number.isFinite(value) || value < 0)) {
  throw new Error("--rain-values phải là danh sách lượng mưa từng kỳ, ví dụ 0,25,25");
}
if (!Number.isFinite(intervalMinutes) || intervalMinutes <= 0) throw new Error("--interval-minutes phải lớn hơn 0");
if (!Number.isFinite(startAt.getTime())) throw new Error("--start-at không hợp lệ");

const records = parseRainfallMonitorNdjson(await readFile(input, "utf8"));
if (!records.length) throw new Error("Không tìm thấy snapshot iHanoi hợp lệ trong file nguồn");
const source = records.at(-1);
const target = source.locations.find((location) => String(location.location_id) === stationId);
if (!target) throw new Error(`Không tìm thấy trạm ${stationId} trong dữ liệu thật`);

const syntheticRecords = intervalValues.map((rainfallMm, index) => ({
  checkedAt: new Date(startAt.getTime() + index * intervalMinutes * 60_000).toISOString(),
  endpoint: source.endpoint,
  status: 200,
  synthetic: true,
  scenario: `Mưa theo từng kỳ tại trạm ${stationId}: ${intervalValues.join(" → ")} mm`,
  sourceSnapshotAt: source.checkedAt,
  locationCount: source.locations.length,
  locations: source.locations.map((location) => ({
    ...location,
    display_value: String(location.location_id) === stationId ? rainfallMm : 0,
  })),
}));

await mkdir(path.dirname(output), { recursive: true });
await writeFile(output, `${syntheticRecords.map((record) => JSON.stringify(record)).join("\n")}\n`, "utf8");

console.log(`Đã tạo ${syntheticRecords.length} snapshot giả từ ${source.locations.length} trạm thật.`);
console.log(`Trạm gây ngập: ${target.location_name} (${stationId}) tại [${target.lng}, ${target.lat}].`);
console.log(`Mưa từng kỳ: ${intervalValues.join(" → ")} mm, mỗi ${intervalMinutes} phút.`);
console.log(`Fixture: ${output}`);
