import dotenv from "dotenv";
import mongoose from "mongoose";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import connectDB from "../src/config/db.js";
import {
  parseRainfallMonitorNdjson,
  runRainfallFloodModel,
  validateRainfallFloodConfig,
} from "../src/services/rainfallFloodModel.js";
import { syncRainfallFloodEvents } from "../src/services/rainfallFloodEventService.js";

dotenv.config({ path: new URL("../.env", import.meta.url), quiet: true });
const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const serverDirectory = path.resolve(scriptDirectory, "..");
const valueOf = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
};
const input = path.resolve(valueOf("--input", path.join(serverDirectory, "tmp/ihanoi-flood-monitor.ndjson")));
const configPath = path.resolve(valueOf("--config", path.join(serverDirectory, "config/rainfall-flood-model.example.json")));

try {
  const config = validateRainfallFloodConfig(JSON.parse(await readFile(configPath, "utf8")));
  const records = parseRainfallMonitorNdjson(await readFile(input, "utf8"));
  const result = runRainfallFloodModel(records, config);
  await connectDB();
  const summary = await syncRainfallFloodEvents(result.stations, config);
  console.log(JSON.stringify({ stationCount: result.stationCount, ...summary }, null, 2));
} finally {
  await mongoose.disconnect();
}
