import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  parseRainfallMonitorNdjson,
  runRainfallFloodModel,
} from "../src/services/rainfallFloodModel.js";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const serverDirectory = path.resolve(scriptDirectory, "..");
const valueOf = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
};

const input = path.resolve(valueOf("--input", path.join(serverDirectory, "tmp/ihanoi-flood-monitor.ndjson")));
const output = path.resolve(valueOf("--output", path.join(serverDirectory, "tmp/ihanoi-predicted-flood.geojson")));
const reportOutput = path.resolve(valueOf("--report", path.join(serverDirectory, "tmp/ihanoi-rainfall-model-report.json")));
const configPath = valueOf("--config", "");

const config = configPath
  ? JSON.parse(await readFile(path.resolve(configPath), "utf8"))
  : {};
const records = parseRainfallMonitorNdjson(await readFile(input, "utf8"));
const result = runRainfallFloodModel(records, config);

await mkdir(path.dirname(output), { recursive: true });
await mkdir(path.dirname(reportOutput), { recursive: true });
await writeFile(output, `${JSON.stringify(result.regions, null, 2)}\n`, "utf8");
await writeFile(reportOutput, `${JSON.stringify({ ...result, regions: undefined }, null, 2)}\n`, "utf8");

console.log(`Đã đọc ${result.stationCount} trạm từ ${records.length} snapshot.`);
console.log(`Vùng ngập dự đoán: ${result.predictedRegionCount}.`);
console.log(`GeoJSON: ${output}`);
console.log(`Báo cáo trạm: ${reportOutput}`);
if (!result.predictedRegionCount) {
  console.log("Không sinh polygon vì lượng nước tồn đọng chưa vượt ngưỡng; đây là kết quả hợp lệ khi trạm đang báo 0.");
}
