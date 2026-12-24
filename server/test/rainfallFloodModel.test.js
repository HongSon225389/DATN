import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateFloodRadiusMeters,
  createFloodCircleGeometry,
  createPredictedFloodGeoJson,
  estimateStationFloodState,
  parseRainfallMonitorNdjson,
  runRainfallFloodModel,
} from "../src/services/rainfallFloodModel.js";

const location = (id, rainfall, lat = 21.02, lng = 105.83) => ({
  location_id: id,
  location_name: `Trạm ${id}`,
  lat,
  lng,
  display_data_code: "rainfall",
  display_value: rainfall,
});

test("parse monitor NDJSON and ignore recorded errors", () => {
  const records = parseRainfallMonitorNdjson([
    JSON.stringify({ checkedAt: "2026-01-01T00:00:00Z", locations: [location(1, 0)] }),
    JSON.stringify({ checkedAt: "2026-01-01T00:05:00Z", error: "timeout" }),
  ].join("\n"));
  assert.equal(records.length, 1);
});

test("interval rainfall above drainage creates stored water and estimated depth", () => {
  const states = estimateStationFloodState([
    { checkedAt: "2026-01-01T00:00:00Z", locations: [location(1, 0)] },
    { checkedAt: "2026-01-01T00:30:00Z", locations: [location(1, 40)] },
  ], {
    runoffCoefficient: 0.85,
    drainageRateMmH: 35,
    infiltrationRateMmH: 3,
    pondingAreaRatio: 0.1,
  });
  assert.equal(states.length, 1);
  assert.equal(states[0].intervalRainMm, 40);
  assert.equal(states[0].storageMm, 15);
  assert.equal(states[0].depthCm, 15);
});

test("water recedes during a dry interval", () => {
  const states = estimateStationFloodState([
    { checkedAt: "2026-01-01T00:00:00Z", locations: [location(1, 0)] },
    { checkedAt: "2026-01-01T00:30:00Z", locations: [location(1, 40)] },
    { checkedAt: "2026-01-01T01:00:00Z", locations: [location(1, 0)] },
  ]);
  assert.equal(states[0].storageMm, 0);
  assert.equal(states[0].depthCm, 0);
});

test("each display value is used directly as rainfall for its interval", () => {
  const states = estimateStationFloodState([
    { checkedAt: "2026-01-01T23:55:00Z", locations: [location(1, 50)] },
    { checkedAt: "2026-01-02T00:05:00Z", locations: [location(1, 4)] },
  ]);
  assert.equal(states[0].intervalRainMm, 4);
});

test("station above threshold produces a circle centered on the station", () => {
  const regions = createPredictedFloodGeoJson([
    { stationId: "1", name: "Trạm 1", address: "Hà Nội", observedAt: "2026-01-01T00:30:00Z", lat: 21.02, lng: 105.83, depthCm: 40, intervalRainMm: 40, storageMm: 40 },
  ], { minimumRadiusMeters: 150, radiusMetersPerDepthCm: 20, maximumRadiusMeters: 1_500 });
  assert.equal(regions.features.length, 1);
  assert.equal(regions.features[0].properties.verification_status, "predicted");
  assert.equal(regions.features[0].properties.center_lat, 21.02);
  assert.equal(regions.features[0].properties.center_lng, 105.83);
  assert.equal(regions.features[0].properties.radius_m, 350);
  assert.equal(regions.features[0].geometry.type, "Polygon");
  assert.equal(regions.features[0].geometry.coordinates[0].length, 33);
});

test("automatic avoidance keeps minimum radius while flooded in hysteresis range", () => {
  const station = { lat: 21.02, lng: 105.83, depthCm: 20 };
  assert.equal(calculateFloodRadiusMeters(station), 150);
  const geometry = createFloodCircleGeometry(station);
  assert.equal(geometry.type, "Polygon");
  assert.equal(geometry.coordinates[0].length, 33);
});

test("station below threshold does not produce a flood circle", () => {
  const regions = createPredictedFloodGeoJson([
    { stationId: "1", lat: 21.02, lng: 105.83, depthCm: 4.9, intervalRainMm: 10, storageMm: 1 },
  ]);
  assert.equal(regions.features.length, 0);
});

test("zero rainfall produces no predicted flood region", () => {
  const result = runRainfallFloodModel([
    { checkedAt: "2026-01-01T00:00:00Z", locations: [location(1, 0)] },
    { checkedAt: "2026-01-01T00:05:00Z", locations: [location(1, 0)] },
  ]);
  assert.equal(result.stationCount, 1);
  assert.equal(result.predictedRegionCount, 0);
});
