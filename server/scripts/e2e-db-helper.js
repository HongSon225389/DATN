import dotenv from "dotenv";
import mongoose from "mongoose";

import FloodEvent from "../src/models/FloodEvent.js";
import FloodObservation from "../src/models/FloodObservation.js";
import FloodReport from "../src/models/FloodReport.js";
import RoutingAvoidance from "../src/models/RoutingAvoidance.js";
import TrafficEvent from "../src/models/TrafficEvent.js";
import User from "../src/models/User.js";

dotenv.config({ path: new URL("../.env", import.meta.url), quiet: true });

if (process.env.E2E_TEST_MODE !== "true") {
  throw new Error("e2e-db-helper chỉ được chạy khi E2E_TEST_MODE=true");
}

const [action, value] = process.argv.slice(2);
await mongoose.connect(process.env.MONGODB_URI);

try {
  if (action === "backdate-receded") {
    if (!mongoose.isObjectIdOrHexString(value)) throw new Error("ID không hợp lệ");
    const event = await FloodEvent.findById(value).select("latestObservationId");
    if (!event?.latestObservationId) throw new Error("Không tìm thấy điểm hoặc quan sát mới nhất");
    const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
    await Promise.all([
      FloodEvent.updateOne({ _id: event._id }, { $set: { lastStatusPublishedAt: old } }),
      FloodObservation.updateOne({ _id: event.latestObservationId }, { $set: { publishedAt: old } }),
    ]);
    console.log(JSON.stringify({ ok: true, backdatedTo: old.toISOString() }));
  } else if (action === "cleanup-prefix") {
    if (!value?.startsWith("E2E-")) throw new Error("Tiền tố dọn dữ liệu không an toàn");
    const events = await FloodEvent.find({ title: { $regex: `^${value}` } }).select("_id").lean();
    const eventIds = events.map((item) => item._id);
    const result = await Promise.all([
      RoutingAvoidance.deleteMany({ floodEventId: { $in: eventIds } }),
      FloodObservation.deleteMany({ floodEventId: { $in: eventIds } }),
      FloodReport.deleteMany({ address: { $regex: `^${value}` } }),
      FloodEvent.deleteMany({ _id: { $in: eventIds } }),
      TrafficEvent.deleteMany({ title: { $regex: `^${value}` } }),
      User.deleteMany({ email: { $regex: `^${value.toLowerCase()}` } }),
    ]);
    console.log(JSON.stringify({ ok: true, deleted: result.map((item) => item.deletedCount) }));
  } else {
    throw new Error("Hành động e2e-db-helper không được hỗ trợ");
  }
} finally {
  await mongoose.disconnect();
}
