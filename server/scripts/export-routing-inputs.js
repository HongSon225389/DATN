import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../src/config/db.js";
import FloodEvent from "../src/models/FloodEvent.js";
import FloodObservation from "../src/models/FloodObservation.js";
import RoutingAvoidance from "../src/models/RoutingAvoidance.js";
import TrafficEvent from "../src/models/TrafficEvent.js";

dotenv.config({ path: new URL("../.env", import.meta.url), quiet: true });

const argumentValue = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
};

const asId = (value) => (value == null ? null : String(value));

const main = async () => {
  const outputPath = path.resolve(
    argumentValue("--output", "../data/routing-inputs.json"),
  );
  const evaluatedAt = new Date();

  await connectDB();
  // export dữ liệu ngập lụt
  const avoidances = await RoutingAvoidance.find({
    isActive: true,
    endedAt: null,
    validFrom: { $lte: evaluatedAt },
    reviewAt: { $gt: evaluatedAt },
  })
    .sort({ validFrom: 1, _id: 1 })
    .lean();

  const floodFeatures = [];
  const floodAudit = [];
  for (const area of avoidances) {
    const event = await FloodEvent.findOne({
      _id: area.floodEventId,
      isPublished: true,
      isDeleted: { $ne: true },
    }).lean();
    const observation = event?.latestObservationId
      ? await FloodObservation.findOne({
          _id: event.latestObservationId,
          floodEventId: event._id,
          status: "flooded",
          publishedAt: { $lte: evaluatedAt },
        }).lean()
      : null;

    if (!event || !observation) {
      floodAudit.push({
        avoidanceId: asId(area._id),
        floodEventId: asId(area.floodEventId),
        included: false,
        reason: !event
          ? "event_not_published_or_deleted"
          : "latest_observation_not_flooded_or_not_published",
      });
      continue;
    }

    const observedAt =
      observation.observedAt || observation.publishedAt || area.validFrom;
    const depth =
      observation.depthMinCm == null || observation.depthMaxCm == null
        ? null
        : (observation.depthMinCm + observation.depthMaxCm) / 2;

    floodFeatures.push({
      type: "Feature",
      geometry: area.geometry,
      properties: {
        event_id: asId(area._id),
        flood_event_id: asId(event._id),
        title: event.title,
        review_status: "approved",
        published: true,
        status: "flooded",
        action: "block",
        profiles: area.vehicleTypes,
        observed_at: observedAt.toISOString(),
        valid_from: area.validFrom.toISOString(),
        valid_until: area.reviewAt.toISOString(),
        depth_cm: depth,
        reason: area.reason,
      },
    });
    floodAudit.push({
      avoidanceId: asId(area._id),
      floodEventId: asId(event._id),
      observationId: asId(observation._id),
      included: true,
    });
  }

  // export dữ liệu tắc nghẽn
  const trafficEvents = await TrafficEvent.find({
    isPublished: true,
    isDeleted: { $ne: true },
    endedAt: null,
    "location.type": "LineString",
    validFrom: { $lte: evaluatedAt },
    validUntil: { $gt: evaluatedAt },
  })
    .sort({ validFrom: 1, _id: 1 })
    .lean();

  const payload = {
    schemaVersion: "routing-input-export-1.0.0",
    evaluatedAt: evaluatedAt.toISOString(),
    description:
      "Snapshot dữ liệu MongoDB đang đủ điều kiện đưa vào bộ tìm đường; không chứa thông tin tài khoản.",
    flood: {
      type: "FeatureCollection",
      data_mode: "admin_reviewed_database",
      features: floodFeatures,
    },
    traffic: {
      type: "FeatureCollection",
      data_mode: "admin_reviewed_database",
      features: trafficEvents.map((event) => ({
        type: "Feature",
        geometry: event.location,
        properties: {
          event_id: asId(event._id),
          title: event.title,
          description: event.description,
          corridor_width_m: event.corridorWidthMeters,
          direction: event.direction,
          time_multiplier: event.timeMultiplier,
          severity: event.severity,
          profiles: event.vehicleTypes,
          valid_from: event.validFrom.toISOString(),
          valid_until: event.validUntil.toISOString(),
          evidence: event.evidence,
        },
      })),
    },
    audit: {
      activeAvoidancesExamined: avoidances.length,
      floodFeaturesIncluded: floodFeatures.length,
      trafficFeaturesIncluded: trafficEvents.length,
      flood: floodAudit,
    },
  };

  // Ghi ra file JSON
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.log(
    JSON.stringify(
      {
        output: outputPath,
        floodFeatures: floodFeatures.length,
        trafficFeatures: trafficEvents.length,
        evaluatedAt: payload.evaluatedAt,
      },
      null,
      2,
    ),
  );
};

main()
  .catch((error) => {
    console.error("Xuất dữ liệu định tuyến thất bại:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
