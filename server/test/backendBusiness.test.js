import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHash } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import supertest from "supertest";
import { syncRainfallFloodEvents } from "../src/services/rainfallFloodEventService.js";

const jwtSecret = "backend-business-test-secret-".repeat(4);
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outboxPath = path.join(serverRoot, "tmp", "backend-business-mail.jsonl");
const password1 = "Backend-test-password-1!";
const password2 = "Backend-test-password-2!";

let replSet;
let request;
let User;
let FloodEvent;
let FloodObservation;
let FloodReport;
let RoutingAvoidance;
let TrafficEvent;
let AdminAuditLog;
let adminToken;
let userToken;
let userId;
let reportFloodEventId;
let routerHealthServer;

const bearer = (token) => ({ Authorization: `Bearer ${token}` });
const vietnamDate = (date) => {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
};

const createAdmin = async () => {
  const admin = await User.create({
    name: "Backend Admin",
    email: "backend-admin@example.test",
    passwordHash: await bcrypt.hash(password1, 4),
    role: "admin",
  });
  const response = await request.post("/api/auth/login").send({ email: admin.email, password: password1 });
  assert.equal(response.status, 200);
  adminToken = response.body.token;
};

const configuredTestUri = async () => {
  const explicit = process.env.BACKEND_TEST_MONGODB_URI?.trim();
  if (explicit) {
    const url = new URL(explicit);
    if (!url.pathname.toLowerCase().includes("test")) {
      throw new Error("BACKEND_TEST_MONGODB_URI phải dùng database có chữ test trong tên");
    }
    return explicit;
  }
  return null;
};

before(async () => {
  process.env.MONGOMS_DOWNLOAD_DIR = path.join(serverRoot, "tmp", "mongodb-binaries");
  process.env.MONGOMS_VERSION = process.env.MONGOMS_VERSION || "7.0.14";
  process.env.NODE_ENV = "test";
  process.env.JWT_SECRET = jwtSecret;
  process.env.PASSWORD_RESET_ORIGIN = "http://localhost:5173";
  process.env.E2E_TEST_MODE = "true";
  process.env.E2E_MAIL_OUTBOX = outboxPath;
  process.env.CRAWLER_SCHEDULER_ENABLED = "false";
  await rm(outboxPath, { force: true });

  routerHealthServer = http.createServer((req, res) => {
    if (req.url === "/api/info") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ready", graph: "test" }));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve, reject) => {
    routerHealthServer.once("error", reject);
    routerHealthServer.listen(0, "127.0.0.1", resolve);
  });
  const routerAddress = routerHealthServer.address();
  process.env.ROUTER_BASE_URL = `http://127.0.0.1:${routerAddress.port}`;

  const mongoUri = await configuredTestUri();
  if (mongoUri) {
    await mongoose.connect(mongoUri);
  } else {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
    await mongoose.connect(replSet.getUri("hanoi_backend_business_test"));
  }

  ({ default: User } = await import("../src/models/User.js"));
  ({ default: FloodEvent } = await import("../src/models/FloodEvent.js"));
  ({ default: FloodObservation } = await import("../src/models/FloodObservation.js"));
  ({ default: FloodReport } = await import("../src/models/FloodReport.js"));
  ({ default: RoutingAvoidance } = await import("../src/models/RoutingAvoidance.js"));
  ({ default: TrafficEvent } = await import("../src/models/TrafficEvent.js"));
  ({ default: AdminAuditLog } = await import("../src/models/AdminAuditLog.js"));
  const { default: app } = await import("../src/app.js");
  request = supertest(app);
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  await createAdmin();
});

after(async () => {
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await replSet?.stop();
  await new Promise((resolve) => routerHealthServer?.close(resolve));
  await rm(outboxPath, { force: true });
});

test("health phân biệt liveness và readiness của MongoDB/router", async () => {
  const live = await request.get("/api/health/live");
  assert.equal(live.status, 200);
  assert.equal(live.body.status, "alive");

  const ready = await request.get("/api/health/ready");
  assert.equal(ready.status, 200);
  assert.equal(ready.body.status, "ready");
  assert.equal(ready.body.dependencies.database, "connected");
  assert.equal(ready.body.dependencies.router, "ready");
});

test("đăng ký, JWT, khóa tài khoản và phân quyền admin", async () => {
  const registered = await request.post("/api/auth/register").send({
    name: "Backend User",
    email: "BACKEND-USER@example.test",
    password: password1,
    role: "admin",
    isActive: false,
  });
  assert.equal(registered.status, 201);
  assert.equal(registered.body.user.email, "backend-user@example.test");
  assert.equal(registered.body.user.role, "user");
  assert.equal(registered.body.user.isActive, true);
  assert.equal("passwordHash" in registered.body.user, false);
  userToken = registered.body.token;
  userId = String(registered.body.user.id);

  const me = await request.get("/api/auth/me").set(bearer(userToken));
  assert.equal(me.status, 200);
  assert.equal(me.body.user.id, userId);
  assert.equal("tokenVersion" in me.body.user, false);
  assert.equal((await request.get("/api/auth/admin-check").set(bearer(userToken))).status, 403);
  assert.equal((await request.get("/api/auth/admin-check").set(bearer(adminToken))).status, 200);
  assert.equal((await request.get("/api/auth/me").set("Authorization", "Bearer invalid-token")).status, 401);
  const expiredJwt = jwt.sign({ tokenVersion: 0 }, jwtSecret, {
    subject: userId, algorithm: "HS256", expiresIn: -1,
    issuer: "hanoi-flood-api", audience: "hanoi-flood-web",
  });
  assert.equal((await request.get("/api/auth/me").set(bearer(expiredJwt))).status, 401);

  const locked = await request.patch(`/api/admin/users/${userId}/status`)
    .set(bearer(adminToken)).send({ isActive: false, reason: "Kiểm thử khóa tài khoản" });
  assert.equal(locked.status, 200);
  assert.equal((await request.get("/api/auth/me").set(bearer(userToken))).status, 401);
  assert.equal((await request.post("/api/auth/login").send({ email: "backend-user@example.test", password: password1 })).status, 401);

  const unlocked = await request.patch(`/api/admin/users/${userId}/status`)
    .set(bearer(adminToken)).send({ isActive: true });
  assert.equal(unlocked.status, 200);
  const login = await request.post("/api/auth/login").send({ email: "backend-user@example.test", password: password1 });
  assert.equal(login.status, 200);
  userToken = login.body.token;
});

test("thao tác thay đổi dữ liệu admin được ghi audit nhưng không ghi nội dung nhạy cảm", async () => {
  const deadline = Date.now() + 2_000;
  let audit;
  while (!audit && Date.now() < deadline) {
    audit = await AdminAuditLog.findOne({
      method: "PATCH",
      path: `/api/admin/users/${userId}/status`,
      statusCode: 200,
    }).lean();
    if (!audit) await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.ok(audit, "phải ghi audit cho thao tác admin");
  assert.equal(String(audit.actorId).length, 24);
  assert.equal(audit.actorEmail, "backend-admin@example.test");
  assert.equal(audit.outcome, "success");
  const serialized = JSON.stringify(audit);
  for (const forbidden of ["authorization", "password", "token", password1]) {
    assert.equal(serialized.toLowerCase().includes(forbidden.toLowerCase()), false);
  }
});

test("quên mật khẩu không lộ email; token hết hạn, dùng một lần và thu hồi JWT cũ", async () => {
  const known = await request.post("/api/auth/forgot-password").send({ email: "backend-user@example.test" });
  const unknown = await request.post("/api/auth/forgot-password").send({ email: "khong-ton-tai@example.test" });
  assert.equal(known.status, 200);
  assert.equal(unknown.status, 200);
  assert.deepEqual(known.body, unknown.body);

  let messages = (await readFile(outboxPath, "utf8")).trim().split(/\r?\n/).map(JSON.parse);
  const expiredToken = new URL(messages.at(-1).resetUrl).hash.slice("#token=".length);
  await User.updateOne({ _id: userId }, { $set: { passwordResetExpiresAt: new Date(Date.now() - 1_000) } });
  assert.equal((await request.post("/api/auth/reset-password").send({ token: expiredToken, password: password2 })).status, 400);

  await User.updateOne({ _id: userId }, { $set: { passwordResetRequestedAt: null } });
  assert.equal((await request.post("/api/auth/forgot-password").send({ email: "backend-user@example.test" })).status, 200);
  messages = (await readFile(outboxPath, "utf8")).trim().split(/\r?\n/).map(JSON.parse);
  const token = new URL(messages.at(-1).resetUrl).hash.slice("#token=".length);
  const [first, second] = await Promise.all([
    request.post("/api/auth/reset-password").send({ token, password: password2 }),
    request.post("/api/auth/reset-password").send({ token, password: password2 }),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [200, 400]);
  assert.equal((await request.post("/api/auth/reset-password").send({ token, password: password1 })).status, 400);
  assert.equal((await request.get("/api/auth/me").set(bearer(userToken))).status, 401);
  const login = await request.post("/api/auth/login").send({ email: "backend-user@example.test", password: password2 });
  assert.equal(login.status, 200);
  userToken = login.body.token;
});

test("tạo, sửa, công bố, thêm lịch sử và xóa mềm điểm ngập", async () => {
  const created = await request.post("/api/admin/flood-events").set(bearer(adminToken)).send({
    title: "Điểm ngập nháp backend",
    address: "Đường kiểm thử",
    coordinates: [105.83, 21.02],
    locationNote: "ghi chú nội bộ tuyệt mật",
    dataMode: "current",
    isPublished: false,
    status: "flooded",
    trend: "unknown",
    depthMinCm: null,
    depthMaxCm: null,
    depthMethod: "unknown",
    timePrecision: "unknown",
    note: "Quan sát ban đầu",
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = String(created.body.data.floodEvent._id);
  let event = await FloodEvent.findById(id);

  const updated = await request.patch(`/api/admin/flood-events/${id}/draft`).set(bearer(adminToken)).send({
    revision: event.revision,
    title: "Điểm ngập đã sửa",
    address: "Đường kiểm thử đã sửa",
    coordinates: [105.831, 21.021],
    locationNote: "ghi chú nội bộ đã sửa",
  });
  assert.equal(updated.status, 200, JSON.stringify(updated.body));
  event = await FloodEvent.findById(id);

  const published = await request.post(`/api/admin/flood-events/${id}/publish`).set(bearer(adminToken)).send({ revision: event.revision });
  assert.equal(published.status, 200, JSON.stringify(published.body));
  event = await FloodEvent.findById(id);
  assert.equal(event.isPublished, true);

  const observed = await request.post(`/api/admin/flood-events/${id}/observations`).set(bearer(adminToken)).send({
    revision: event.revision,
    status: "receded",
    trend: "unknown",
    depthMinCm: 0,
    depthMaxCm: 0,
    depthMethod: "estimated",
    timePrecision: "exact",
    observedAt: new Date(Date.now() - 1_000).toISOString(),
    observedDate: vietnamDate(new Date(Date.now() - 1_000)),
    note: "Nước đã rút",
  });
  assert.equal(observed.status, 201, JSON.stringify(observed.body));
  const history = await request.get(`/api/admin/flood-events/${id}/observations`).set(bearer(adminToken));
  assert.equal(history.status, 200);
  assert.equal(history.body.data.length, 2);

  event = await FloodEvent.findById(id);
  const removed = await request.delete(`/api/admin/flood-events/${id}`).set(bearer(adminToken)).send({ revision: event.revision, reason: "Dọn dữ liệu kiểm thử" });
  assert.equal(removed.status, 200, JSON.stringify(removed.body));
  assert.equal((await FloodEvent.findById(id)).isDeleted, true);
  assert.equal((await request.get(`/api/flood-events/${id}`)).status, 404);
});

test("hai admin duyệt đồng thời: chỉ một lần tạo sự kiện và liên kết báo cáo", async () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const submitted = await request.post("/api/flood-reports").set(bearer(userToken))
    .field("address", "Địa chỉ báo cáo concurrency")
    .field("coordinates", JSON.stringify([105.834, 21.022]))
    .field("description", "Báo cáo ngập backend concurrency")
    .field("observedAt", new Date(Date.now() - 60_000).toISOString())
    .field("estimatedDepthCm", "20")
    .attach("images", png, { filename: "flood.png", contentType: "image/png" });
  assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
  const report = await FloodReport.findById(submitted.body.data.id);
  assert.ok(report);
  const payload = {
    revision: report.revision,
    action: "create",
    title: "Điểm ngập từ báo cáo đồng thời",
    status: "flooded",
    trend: "stable",
    depthCm: 20,
    note: "Admin xác minh qua backend test",
  };
  const [one, two] = await Promise.all([
    request.post(`/api/admin/flood-reports/${report._id}/approve`).set(bearer(adminToken)).send(payload),
    request.post(`/api/admin/flood-reports/${report._id}/approve`).set(bearer(adminToken)).send(payload),
  ]);
  assert.deepEqual([one.status, two.status].sort(), [200, 409]);
  const saved = await FloodReport.findById(report._id);
  assert.equal(saved.status, "approved");
  assert.ok(saved.floodEventId);
  assert.ok(saved.floodObservationId);
  assert.equal(await FloodEvent.countDocuments({ _id: saved.floodEventId }), 1);
  assert.equal(await FloodObservation.countDocuments({ reportId: report._id }), 1);
  reportFloodEventId = String(saved.floodEventId);
});

test("tạo, sửa và kết thúc RoutingAvoidance có kiểm soát revision", async () => {
  let event = await FloodEvent.findById(reportFloodEventId);
  const vertices = [[105.8338, 21.0218], [105.8342, 21.0218], [105.8342, 21.0222], [105.8338, 21.0222]];
  const created = await request.post("/api/admin/routing-avoidances").set(bearer(adminToken)).send({
    floodEventId: reportFloodEventId,
    eventRevision: event.revision,
    vertices,
    hours: 24,
    reason: "Vùng tránh backend",
    vehicleTypes: ["car", "motorcycle"],
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = String(created.body.data.id);
  let area = await RoutingAvoidance.findById(id);

  const updated = await request.patch(`/api/admin/routing-avoidances/${id}`).set(bearer(adminToken)).send({
    revision: area.revision,
    vertices: vertices.map(([lng, lat]) => [lng + 0.00002, lat]),
    hours: 12,
    reason: "Vùng tránh đã hiệu chỉnh",
    vehicleTypes: ["car", "motorcycle", "walking"],
  });
  assert.equal(updated.status, 200, JSON.stringify(updated.body));
  area = await RoutingAvoidance.findById(id);
  assert.equal(area.reason, "Vùng tránh đã hiệu chỉnh");
  assert.deepEqual(area.vehicleTypes, ["car", "motorcycle", "walking"]);
  assert.equal((await request.patch(`/api/admin/routing-avoidances/${id}`).set(bearer(adminToken)).send({
    revision: 0, vertices, hours: 12, reason: "revision cũ", vehicleTypes: ["car"],
  })).status, 409);

  const ended = await request.post(`/api/admin/routing-avoidances/${id}/end`).set(bearer(adminToken)).send({ revision: area.revision });
  assert.equal(ended.status, 200);
  area = await RoutingAvoidance.findById(id);
  assert.equal(area.isActive, false);
  assert.ok(area.endedAt);
});

test("tạo, sửa, công bố, kết thúc và xóa mềm TrafficEvent", async () => {
  const now = Date.now();
  const base = {
    title: "Tắc nghẽn backend",
    description: "Kiểm thử nghiệp vụ",
    start: [105.82, 21.02],
    end: [105.83, 21.02],
    corridorWidthMeters: 30,
    direction: "both",
    timeMultiplier: 2,
    severity: "congested",
    vehicleTypes: ["car", "motorcycle"],
    validFrom: new Date(now - 60_000).toISOString(),
    validUntil: new Date(now + 3_600_000).toISOString(),
    evidence: "Admin xác minh",
    publish: false,
  };
  const created = await request.post("/api/admin/traffic-events").set(bearer(adminToken)).send(base);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = String(created.body.data.id);
  let event = await TrafficEvent.findById(id);
  const updated = await request.patch(`/api/admin/traffic-events/${id}`).set(bearer(adminToken)).send({
    ...base, revision: event.revision, title: "Tắc nghẽn đã sửa", timeMultiplier: 3,
  });
  assert.equal(updated.status, 200, JSON.stringify(updated.body));
  event = await TrafficEvent.findById(id);
  assert.equal((await request.post(`/api/admin/traffic-events/${id}/publish`).set(bearer(adminToken)).send({ revision: event.revision })).status, 200);
  event = await TrafficEvent.findById(id);
  assert.equal((await request.post(`/api/admin/traffic-events/${id}/end`).set(bearer(adminToken)).send({ revision: event.revision })).status, 200);
  event = await TrafficEvent.findById(id);
  const editEnded = await request.patch(`/api/admin/traffic-events/${id}`).set(bearer(adminToken)).send({
    ...base, revision: event.revision, title: "Không được sửa sự kiện đã kết thúc",
  });
  assert.equal(editEnded.status, 409);
  const republishEnded = await request.post(`/api/admin/traffic-events/${id}/publish`).set(bearer(adminToken)).send({ revision: event.revision });
  assert.equal(republishEnded.status, 409);
  assert.equal((await request.delete(`/api/admin/traffic-events/${id}`).set(bearer(adminToken)).send({ revision: event.revision, reason: "Dọn test" })).status, 200);
  event = await TrafficEvent.findById(id);
  assert.equal(event.isDeleted, true);
});

test("routing chỉ gửi vùng tránh đã duyệt và tắc nghẽn đã công bố còn hiệu lực", async () => {
  const now = new Date();
  const event = await FloodEvent.findById(reportFloodEventId);
  const validArea = await RoutingAvoidance.create({
    floodEventId: event._id,
    title: event.title,
    geometry: { type: "Polygon", coordinates: [[[105.8338, 21.0218], [105.8342, 21.0218], [105.8342, 21.0222], [105.8338, 21.0222], [105.8338, 21.0218]]] },
    vehicleTypes: ["car"], isActive: true, validFrom: new Date(now - 60_000), reviewAt: new Date(now.getTime() + 3_600_000),
    reason: "Vùng hợp lệ", createdBy: new mongoose.Types.ObjectId(),
  });
  await RoutingAvoidance.create({
    floodEventId: event._id, title: event.title,
    geometry: validArea.geometry, vehicleTypes: ["car"], isActive: false,
    validFrom: new Date(now - 60_000), reviewAt: new Date(now.getTime() + 3_600_000), reason: "Vùng tắt", createdBy: new mongoose.Types.ObjectId(),
  });

  const trafficBase = {
    description: "routing filter", location: { type: "LineString", coordinates: [[105.82, 21.02], [105.83, 21.02]] },
    corridorWidthMeters: 25, direction: "both", timeMultiplier: 2, severity: "congested", vehicleTypes: ["car"],
    evidence: "backend test", createdBy: new mongoose.Types.ObjectId(), validFrom: new Date(now - 60_000), validUntil: new Date(now.getTime() + 3_600_000),
  };
  const active = await TrafficEvent.create({ ...trafficBase, title: "active", isPublished: true });
  await TrafficEvent.create({ ...trafficBase, title: "draft", isPublished: false });
  await TrafficEvent.create({ ...trafficBase, title: "expired", isPublished: true, validFrom: new Date(now.getTime() - 7_200_000), validUntil: new Date(now.getTime() - 3_600_000) });
  await TrafficEvent.create({ ...trafficBase, title: "walking-only", isPublished: true, vehicleTypes: ["walking"] });

  const originalFetch = globalThis.fetch;
  let routerPayload;
  let routerFetchCount = 0;
  globalThis.fetch = async (_url, options) => {
    routerFetchCount += 1;
    routerPayload = JSON.parse(options.body);
    return new Response(JSON.stringify({ state: "found", route: { type: "Feature" } }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const response = await request.get("/api/routing").query({
      profile: "car", start: "105.82,21.02", end: "105.83,21.02", weight: "time", avoid_flood: "true", use_traffic: "true",
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers["x-route-cache"], "MISS");
    const cachedResponse = await request.get("/api/routing").query({
      profile: "car", start: "105.82,21.02", end: "105.83,21.02", weight: "time", avoid_flood: "true", use_traffic: "true",
    });
    assert.equal(cachedResponse.status, 200);
    assert.equal(cachedResponse.headers["x-route-cache"], "HIT");
    assert.equal(routerFetchCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.deepEqual(routerPayload.flood.features.map((item) => item.properties.event_id), [String(validArea._id)]);
  assert.deepEqual(routerPayload.traffic.features.map((item) => item.properties.event_id), [String(active._id)]);
});

test("API công khai không trả trường nội bộ", async () => {
  const response = await request.get(`/api/flood-events/${reportFloodEventId}`);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  const serialized = JSON.stringify(response.body);
  for (const forbidden of ["locationNote", "createdBy", "updatedBy", "deletedBy", "note", "sourceArticleId", "reportId", "revision"]) {
    assert.equal(serialized.includes(`\"${forbidden}\"`), false, `Lộ trường ${forbidden}`);
  }
  assert.equal(serialized.includes("Admin xác minh qua backend test"), false);
});

test("mô hình mưa tự tạo, công bố và kết thúc điểm ngập không cần admin", async () => {
  const observedAt = new Date().toISOString();
  const wetStation = {
    stationId: "AUTO-TEST-43", name: "Trạm mưa tự động", address: "Hà Nội",
    lat: 21.086397, lng: 105.67513, observedAt,
    intervalRainMm: 25, storageMm: 26, depthCm: 32.5,
  };
  const config = { minimumFloodDepthCm: 5, recededFloodDepthCm: 2, minimumObservationDepthChangeCm: 2 };

  const first = await syncRainfallFloodEvents([wetStation], config);
  assert.equal(first.createdEvents, 1);
  assert.equal(first.floodedObservations, 1);
  const event = await FloodEvent.findOne({ code: "HN-RAIN-STATION-AUTO-TEST-43" });
  assert.equal(event.isPublished, true);
  let observation = await FloodObservation.findById(event.latestObservationId);
  assert.equal(observation.status, "flooded");
  assert.equal(observation.sourceType, "rainfall_model");
  assert.equal(observation.createdBy, null);
  assert.equal(observation.depthMaxCm, 32.5);
  let avoidance = await RoutingAvoidance.findOne({
    floodEventId: event._id,
    sourceType: "rainfall_model",
    endedAt: null,
  });
  assert.ok(avoidance, "phải tự tạo vùng tránh từ mô hình mưa");
  assert.equal(avoidance.stationId, wetStation.stationId);
  assert.equal(avoidance.isActive, true);
  assert.deepEqual(avoidance.vehicleTypes, ["car", "motorcycle", "walking"]);
  assert.equal(avoidance.createdBy, null);
  assert.equal(avoidance.geometry.type, "Polygon");
  assert.equal(avoidance.geometry.coordinates[0].length, 33);
  assert.ok(avoidance.reviewAt > avoidance.validFrom);

  const publicResponse = await request.get(`/api/flood-events/${event._id}`);
  assert.equal(publicResponse.status, 200, JSON.stringify(publicResponse.body));
  assert.equal(publicResponse.body.data.latestObservation.sourceType, "rainfall_model");

  const repeated = await syncRainfallFloodEvents([wetStation], config);
  assert.equal(repeated.updatedAvoidances, 1);
  assert.equal(await FloodObservation.countDocuments({ floodEventId: event._id }), 1, "chạy lại không được tạo trùng");
  assert.equal(await RoutingAvoidance.countDocuments({ floodEventId: event._id }), 1, "chạy lại không được tạo vùng tránh trùng");

  const originalFetch = globalThis.fetch;
  let automaticPayload;
  globalThis.fetch = async (_url, options) => {
    automaticPayload = JSON.parse(options.body);
    return new Response(JSON.stringify({ state: "found", route: { type: "Feature" } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    const routeResponse = await request.get("/api/routing").query({
      profile: "car",
      start: "105.67,21.08",
      end: "105.68,21.09",
      weight: "distance",
      avoid_flood: "true",
      use_traffic: "false",
    });
    assert.equal(routeResponse.status, 200);
  } finally {
    globalThis.fetch = originalFetch;
  }
  const automaticFeature = automaticPayload.flood.features.find(
    (feature) => feature.properties.event_id === String(avoidance._id),
  );
  assert.ok(automaticFeature, "router phải nhận vùng tránh tự động");
  assert.equal(automaticFeature.properties.source_type, "rainfall_model");
  assert.equal(automaticFeature.properties.station_id, wetStation.stationId);
  assert.equal(automaticFeature.properties.reviewer, null);

  const dryStation = { ...wetStation, observedAt: new Date(Date.now() + 60_000).toISOString(), intervalRainMm: 0, storageMm: 0, depthCm: 0 };
  const dry = await syncRainfallFloodEvents([dryStation], config);
  assert.equal(dry.recededObservations, 1);
  const updatedEvent = await FloodEvent.findById(event._id);
  observation = await FloodObservation.findById(updatedEvent.latestObservationId);
  assert.equal(observation.status, "receded");
  assert.equal(observation.depthMaxCm, 0);
  avoidance = await RoutingAvoidance.findOne({ floodEventId: event._id });
  assert.equal(avoidance.isActive, false);
  assert.ok(avoidance.endedAt, "nước rút phải kết thúc vùng tránh ngay");
  assert.match(avoidance.endedReason, /nước đã rút/i);
});

test("đăng nhập sai liên tiếp bị rate limit", async () => {
  let limitedResponse = null;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const response = await request.post("/api/auth/login").send({
      email: "backend-user@example.test",
      password: `wrong-password-${attempt}`,
    });
    if (response.status === 429) {
      limitedResponse = response;
      break;
    }
    assert.equal(response.status, 401);
  }
  assert.ok(limitedResponse, "phải chặn sau nhiều lần đăng nhập sai");
  assert.match(limitedResponse.body.message, /quá nhiều lần/i);
  assert.ok(limitedResponse.headers["ratelimit-policy"]);
});
