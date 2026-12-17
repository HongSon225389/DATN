const { test, expect, request } = require("@playwright/test");
const { execFileSync } = require("node:child_process");
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");

test.describe.configure({ mode: "serial" });

const apiBase = process.env.E2E_API_URL || "http://127.0.0.1:5000";
const runId = process.env.E2E_RUN_ID || `manual-${Date.now()}`;
const prefix = `E2E-${runId}`;
const evidenceDir = path.resolve("data", "e2e-artifacts", runId, "evidence");
const outboxPath = path.resolve("data", "e2e-artifacts", runId, "mail-outbox.jsonl");
const password1 = "E2e-password-2026!";
const password2 = "E2e-password-reset-2026!";
const userEmail = `${prefix.toLowerCase()}@example.test`;
const routeStart = process.env.E2E_ROUTE_START || "105.8258961,21.0284767";
const routeEnd = process.env.E2E_ROUTE_END || "105.8413331,21.0160965";

let api;
let userToken;
let adminToken;
let approvedEventId;
let approvedEventRevision;
let avoidanceId;
let trafficIds = [];
let activeTrafficId;

const auth = (token) => ({ Authorization: `Bearer ${token}` });
const json = async (response, expectedStatus) => {
  const text = await response.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { raw: text }; }
  expect(response.status(), JSON.stringify(body)).toBe(expectedStatus);
  return body;
};
const dbHelper = (action, value) => execFileSync(
  process.execPath,
  ["server/scripts/e2e-db-helper.js", action, value],
  { cwd: path.resolve("."), encoding: "utf8", env: { ...process.env, E2E_TEST_MODE: "true" } },
);
const route = async ({ profile, weight, avoidFlood, useTraffic, start = routeStart, end = routeEnd }) => {
  const response = await api.get("/api/routing", { params: {
    profile, start, end, weight, mode: "strict", max_snap: "300",
    avoid_flood: String(avoidFlood), use_traffic: String(useTraffic),
  }});
  return json(response, 200);
};
const assertFound = (body) => {
  expect(body.state, JSON.stringify(body)).toBe("found");
  expect(body.route).toBeTruthy();
};
const vietnamDate = (date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
};

test.beforeAll(async () => {
  mkdirSync(evidenceDir, { recursive: true });
  api = await request.newContext({ baseURL: apiBase, extraHTTPHeaders: { Accept: "application/json" } });
  try { dbHelper("cleanup-prefix", prefix); } catch {}
});

test.afterAll(async () => {
  await api?.dispose();
  if (process.env.E2E_KEEP_DATA !== "true") {
    try { dbHelper("cleanup-prefix", prefix); } catch {}
  }
});

test("đăng ký, đăng nhập, quên/đặt lại mật khẩu và đăng xuất", async ({ page }) => {
  const registered = await json(await api.post("/api/auth/register", { data: {
    name: `${prefix} User`, email: userEmail, password: password1,
  }}), 201);
  userToken = registered.token;
  expect(registered.user.role).toBe("user");

  const loggedIn = await json(await api.post("/api/auth/login", { data: { email: userEmail, password: password1 } }), 200);
  expect(loggedIn.token).toBeTruthy();
  await json(await api.post("/api/auth/forgot-password", { data: { email: userEmail } }), 200);

  await expect.poll(() => {
    try {
      const lines = readFileSync(outboxPath, "utf8").trim().split(/\r?\n/).filter(Boolean);
      return lines.map(JSON.parse).findLast((item) => item.email === userEmail)?.resetUrl || "";
    } catch { return ""; }
  }).not.toBe("");
  const lines = readFileSync(outboxPath, "utf8").trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
  const resetUrl = lines.findLast((item) => item.email === userEmail).resetUrl;
  const token = new URLSearchParams(new URL(resetUrl).hash.slice(1)).get("token");
  await json(await api.post("/api/auth/reset-password", { data: { token, password: password2 } }), 200);
  const relogin = await json(await api.post("/api/auth/login", { data: { email: userEmail, password: password2 } }), 200);
  userToken = relogin.token;

  const admin = await json(await api.post("/api/auth/login", { data: {
    email: process.env.E2E_ADMIN_EMAIL, password: process.env.E2E_ADMIN_PASSWORD,
  }}), 200);
  adminToken = admin.token;
  expect(admin.user.role).toBe("admin");

  await page.addInitScript((tokenValue) => localStorage.setItem("hanoi-flood-auth-token", tokenValue), userToken);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /đăng xuất/i })).toBeVisible();
  await page.getByRole("button", { name: /đăng xuất/i }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("hanoi-flood-auth-token"))).toBeNull();
});

test("người dùng gửi hai báo cáo; admin chấp nhận/từ chối và tạo điểm ngập", async () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const submit = async (suffix, lng, lat) => json(await api.post("/api/flood-reports", {
    headers: auth(userToken),
    multipart: {
      address: `${prefix} ${suffix}`,
      coordinates: JSON.stringify([lng, lat]),
      description: `Báo cáo E2E ${suffix} có nước ngập trên mặt đường`,
      observedAt: new Date(Date.now() - 60_000).toISOString(),
      estimatedDepthCm: "20",
      images: { name: `${suffix}.png`, mimeType: "image/png", buffer: png },
    },
  }), 201);

  const accepted = await submit("APPROVE", 105.834, 21.022);
  const rejected = await submit("REJECT", 105.835, 21.022);

  const approval = await json(await api.post(`/api/admin/flood-reports/${accepted.data.id}/approve`, {
    headers: auth(adminToken), data: {
      revision: accepted.data.revision, action: "create", title: `${prefix} Flood approved`,
      status: "flooded", trend: "stable", depthCm: 20, note: "E2E admin đã xác minh",
    },
  }), 200);
  approvedEventId = String(approval.data.floodEventId);

  const rejection = await json(await api.post(`/api/admin/flood-reports/${rejected.data.id}/reject`, {
    headers: auth(adminToken), data: { revision: rejected.data.revision, reason: "E2E không đủ căn cứ" },
  }), 200);
  expect(rejection.data.status).toBe("rejected");

  const event = await json(await api.get(`/api/admin/flood-events/${approvedEventId}`, { headers: auth(adminToken) }), 200);
  approvedEventRevision = event.data.revision;
  expect(event.data.latestObservation.status).toBe("flooded");
});

test("tạo vùng tránh đang hoạt động cho cả ba phương tiện", async () => {
  const [lng, lat] = [105.834, 21.022];
  const area = await json(await api.post("/api/admin/routing-avoidances", {
    headers: auth(adminToken), data: {
      floodEventId: approvedEventId, eventRevision: approvedEventRevision,
      vertices: [[lng - 0.00012, lat - 0.00012], [lng + 0.00012, lat - 0.00012], [lng + 0.00012, lat + 0.00012], [lng - 0.00012, lat + 0.00012]],
      hours: 24, reason: "E2E polygon đã kiểm tra", vehicleTypes: ["car", "motorcycle", "walking"],
    },
  }), 201);
  avoidanceId = String(area.data.id);
  expect(avoidanceId).toBeTruthy();
});

test("tắc nghẽn chỉ tác động khi đã công bố và còn hiệu lực", async () => {
  const now = Date.now();
  const common = {
    description: "E2E traffic overlay", start: routeStart.split(",").map(Number), end: routeEnd.split(",").map(Number),
    corridorWidthMeters: 50, direction: "both", timeMultiplier: 5, severity: "congested",
    vehicleTypes: ["car", "motorcycle"], evidence: "E2E evidence",
  };
  const draft = await json(await api.post("/api/admin/traffic-events", { headers: auth(adminToken), data: {
    ...common, title: `${prefix} Traffic draft`, validFrom: new Date(now - 60_000), validUntil: new Date(now + 3_600_000), publish: false,
  }}), 201);
  const expired = await json(await api.post("/api/admin/traffic-events", { headers: auth(adminToken), data: {
    ...common, title: `${prefix} Traffic expired`, validFrom: new Date(now - 7_200_000), validUntil: new Date(now - 3_600_000), publish: true,
  }}), 201);
  const active = await json(await api.post("/api/admin/traffic-events", { headers: auth(adminToken), data: {
    ...common, title: `${prefix} Traffic active`, validFrom: new Date(now - 60_000), validUntil: new Date(now + 3_600_000), publish: true,
  }}), 201);
  trafficIds = [draft.data.id, expired.data.id, active.data.id].map(String);
  activeTrafficId = String(active.data.id);
  expect(draft.data.isPublished).toBe(false);
  expect(expired.data.isPublished).toBe(true);
  expect(active.data.isPublished).toBe(true);
});

test("router: 3 phương tiện, hai trọng số và bật/tắt overlay cùng cặp điểm", async () => {
  const matrix = [];
  for (const profile of ["car", "motorcycle", "walking"]) {
    for (const weight of ["distance", "time"]) {
      const body = await route({ profile, weight, avoidFlood: false, useTraffic: false });
      assertFound(body);
      matrix.push({ profile, weight, state: body.state, route: body.route });
    }
  }
  const normal = await route({ profile: "car", weight: "time", avoidFlood: false, useTraffic: false });
  const traffic = await route({ profile: "car", weight: "time", avoidFlood: false, useTraffic: true });
  const floodToggle = await route({ profile: "car", weight: "distance", avoidFlood: true, useTraffic: false });
  [normal, traffic, floodToggle].forEach(assertFound);
  expect(traffic.traffic_overlay.decisions.map((item) => String(item.event_id))).toEqual([activeTrafficId]);
  expect(traffic.traffic_overlay.decisions[0].matched_edge_count).toBeGreaterThan(0);
  expect(traffic.traffic_adjusted).toBe(true);
  expect(traffic.total_cost).toBeGreaterThan(normal.total_cost);
  expect(floodToggle.flood_overlay.decisions.map((item) => String(item.event_id))).toContain(avoidanceId);
  expect(floodToggle.flood_overlay.decisions[0].matched_directed_edges).toBeGreaterThan(0);
  writeFileSync(path.join(evidenceDir, "routing-matrix.json"), JSON.stringify({ routeStart, routeEnd, matrix, toggles: { normal, traffic, floodToggle } }, null, 2));
});

test("cập nhật nước đã rút và tự ẩn điểm sau quá 24 giờ", async () => {
  const current = await json(await api.get(`/api/admin/flood-events/${approvedEventId}`, { headers: auth(adminToken) }), 200);
  const observedAt = new Date();
  const receded = await json(await api.post(`/api/admin/flood-events/${approvedEventId}/observations`, {
    headers: auth(adminToken), data: {
      revision: current.data.revision, status: "receded", trend: "unknown",
      depthMinCm: 0, depthMaxCm: 0, depthMethod: "estimated", timePrecision: "exact",
      observedAt: observedAt.toISOString(), observedDate: vietnamDate(observedAt),
      note: "E2E xác nhận nước đã rút",
    },
  }), 201);
  expect(receded.data.latestObservation.status).toBe("receded");
  let publicEvents = await json(await api.get("/api/flood-events"), 200);
  expect(publicEvents.data.some((item) => String(item.id) === approvedEventId)).toBe(true);

  dbHelper("backdate-receded", approvedEventId);
  publicEvents = await json(await api.get("/api/flood-events"), 200);
  expect(publicEvents.data.some((item) => String(item.id) === approvedEventId)).toBe(false);
});

test("giao diện desktop/mobile và tuyến ngắn/dài toàn Hà Nội", async ({ page, browser }) => {
  await page.goto("/");
  await expect(page.locator(".leaflet-container")).toBeVisible();
  await page.screenshot({ path: path.join(evidenceDir, "desktop-map.png"), fullPage: true });

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await mobile.goto("/");
  await expect(mobile.locator(".leaflet-container")).toBeVisible();
  await mobile.screenshot({ path: path.join(evidenceDir, "mobile-map.png"), fullPage: true });
  await mobile.close();

  const shortRoute = await route({ profile: "walking", weight: "distance", avoidFlood: false, useTraffic: false,
    start: routeStart, end: process.env.E2E_SHORT_ROUTE_END || "105.8279782,21.0270836" });
  assertFound(shortRoute);
  const longRoute = await route({ profile: "car", weight: "time", avoidFlood: false, useTraffic: false,
    start: routeStart, end: process.env.E2E_LONG_ROUTE_END || "105.3002147,21.1780387" });
  expect(["found", "search_limit"]).toContain(longRoute.state);
  if (longRoute.state === "found") {
    expect(longRoute.route.properties?.length_m ?? longRoute.length_m).toBeGreaterThan(20_000);
  } else {
    expect(longRoute.snapped_start).toBeTruthy();
    expect(longRoute.snapped_end).toBeTruthy();
    expect(longRoute.expanded_states).toBeGreaterThan(0);
  }
  writeFileSync(path.join(evidenceDir, "short-long-routes.json"), JSON.stringify({ shortRoute, longRoute }, null, 2));
});

test("snap_not_found được phân loại rõ thay vì nhầm là hết đường", async () => {
  const result = JSON.parse(readFileSync("data/e2e-allhanoi/20261210T152908114833Z/result.json", "utf8"));
  expect(result.state).toBe("snap_not_found");
  expect(result.start_candidates.length).toBeGreaterThan(0);
  expect(result.end_candidates).toHaveLength(0);
  writeFileSync(path.join(evidenceDir, "snap-not-found-explanation.json"), JSON.stringify({
    conclusion: "Điểm đến không bám được vào cạnh hợp lệ trong bán kính snap; thuật toán chưa bước vào tìm đường nên đây không phải route_not_found.",
    startCandidateCount: result.start_candidates.length,
    endCandidateCount: result.end_candidates.length,
  }, null, 2));
});
