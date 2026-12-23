#!/usr/bin/env node
'use strict';

const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const GRAPH = path.resolve(ROOT, process.env.ROUTER_COMPACT_PATH || 'data/routing-compact-allhanoi/20261210T115104576338Z');
const PORT = Number(process.env.LOAD_TEST_ROUTER_PORT || 8788);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const LEVELS = (process.env.LOAD_TEST_CONCURRENCY || '1,5,10,20').split(',').map(Number);
const PER_LEVEL = Number(process.env.LOAD_TEST_REQUESTS_PER_LEVEL || 9);
const TIMEOUT_MS = Number(process.env.LOAD_TEST_TIMEOUT_MS || 65000);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const OUTPUT = path.resolve(ROOT, process.env.LOAD_TEST_OUTPUT || `docs/benchmarks/routing-load-${stamp}`);
const routerLog = [];
let router;

const shortStart = [105.8258961, 21.0284767];
const shortEnd = [105.8413331, 21.0160965];
const alternateEnd = [105.8279782, 21.0270836];
const longEnd = [105.3002147, 21.1780387];
const districtStart = [105.813533, 20.998173];
const districtEnd = [105.841535, 21.005882];
const now = new Date();
const before = new Date(now.getTime() - 3600000).toISOString();
const after = new Date(now.getTime() + 86400000).toISOString();

const flood = { type: 'FeatureCollection', data_mode: 'synthetic', features: [{
  type: 'Feature', geometry: { type: 'Polygon', coordinates: [[
    [105.83388, 21.02188], [105.83412, 21.02188], [105.83412, 21.02212],
    [105.83388, 21.02212], [105.83388, 21.02188]
  ]] }, properties: { event_id: 'load-test-flood', review_status: 'approved', published: true,
    status: 'flooded', action: 'block', profiles: ['car', 'motorcycle', 'walking'],
    valid_from: before, valid_until: after, observed_at: before, depth_cm: 30 }
}] };
const traffic = { type: 'FeatureCollection', features: [{
  type: 'Feature', geometry: { type: 'LineString', coordinates: [shortStart, shortEnd] },
  properties: { event_id: 'load-test-traffic', profiles: ['car', 'motorcycle', 'walking'],
    corridor_width_m: 50, time_multiplier: 5, direction: 'both' }
}] };

const scenarios = [
  ['short-car-distance', 'car', 'distance', shortStart, shortEnd, null],
  ['short-motorcycle-time', 'motorcycle', 'time', shortStart, shortEnd, null],
  ['short-walking-distance', 'walking', 'distance', shortStart, alternateEnd, null],
  ['long-car-time', 'car', 'time', shortStart, longEnd, null],
  ['district-motorcycle-distance', 'motorcycle', 'distance', districtStart, districtEnd, null],
  ['district-walking-time', 'walking', 'time', districtStart, districtEnd, null],
  ['short-car-flood', 'car', 'distance', shortStart, shortEnd, 'flood'],
  ['short-car-traffic', 'car', 'time', shortStart, shortEnd, 'traffic'],
  ['short-motorcycle-both', 'motorcycle', 'time', shortStart, shortEnd, 'both']
].map(([name, profile, weight, start, end, overlay]) => ({ name, profile, weight, start, end, overlay }));

function pythonExecutable() {
  const candidates = process.platform === 'win32' ? [['py', ['-3']], ['python', []]] : [['python3', []], ['python', []]];
  for (const [cmd, prefix] of candidates) {
    const result = spawnSync(cmd, [...prefix, '-c', 'import sys;print(sys.executable)'], { encoding: 'utf8' });
    if (result.status === 0 && result.stdout.trim()) return result.stdout.trim();
  }
  throw new Error('Không tìm thấy Python 3.');
}

function memory(label) {
  let rss = null;
  if (router?.pid) {
    if (process.platform === 'win32') {
      const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${router.pid}).WorkingSet64`], { encoding: 'utf8' });
      if (r.status === 0) rss = Number(r.stdout.trim());
    } else {
      try { rss = Number((fs.readFileSync(`/proc/${router.pid}/status`, 'utf8').match(/^VmRSS:\s+(\d+)/m) || [])[1]) * 1024; } catch (_) {}
    }
  }
  return { label, at: new Date().toISOString(), system_total_bytes: os.totalmem(), system_free_bytes: os.freemem(), system_used_bytes: os.totalmem() - os.freemem(), router_rss_bytes: Number.isFinite(rss) ? rss : null };
}

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil((p / 100) * sorted.length) - 1];
}

async function request(scenario, timeoutMs = TIMEOUT_MS) {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const params = { profile: scenario.profile, start: scenario.start.join(','), end: scenario.end.join(','), weight: scenario.weight, mode: 'strict', max_snap: 100, avoid_flood: (scenario.overlay === 'flood' || scenario.overlay === 'both') ? 'true' : 'false' };
  try {
    let response;
    if (scenario.overlay) {
      response = await fetch(`${BASE_URL}/api/route-with-overlays`, { method: 'POST', signal: controller.signal,
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ params, evaluated_at: now.toISOString(), flood: ['flood', 'both'].includes(scenario.overlay) ? flood : null, traffic: ['traffic', 'both'].includes(scenario.overlay) ? traffic : null }) });
    } else {
      response = await fetch(`${BASE_URL}/api/route?${new URLSearchParams(params)}`, { signal: controller.signal });
    }
    const body = await response.json();
    return { scenario: scenario.name, profile: scenario.profile, weight: scenario.weight, overlay: scenario.overlay || 'none', duration_ms: Math.round((performance.now() - started) * 100) / 100, http_status: response.status, state: body.state || null, timeout: false, body };
  } catch (error) {
    return { scenario: scenario.name, profile: scenario.profile, weight: scenario.weight, overlay: scenario.overlay || 'none', duration_ms: Math.round((performance.now() - started) * 100) / 100, http_status: null, state: null, timeout: error.name === 'AbortError', error: error.cause?.message || error.message };
  } finally { clearTimeout(timer); }
}

async function waitReady() {
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    try { const r = await fetch(`${BASE_URL}/api/info?profile=car&weight=distance&kind=wcc`); if (r.ok) return; } catch (_) {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error('Router không sẵn sàng sau 180 giây.');
}

function signature(r) {
  const b = r.body || {};
  return JSON.stringify({ state: b.state, edge_ids: b.edge_ids, partial_edges: b.partial_edges,
    snapped_start: b.snapped_start, snapped_end: b.snapped_end, length_m: b.length_m,
    total_cost: b.total_cost, traffic_adjusted: b.traffic_adjusted, traffic_multiplier_edges: b.traffic_multiplier_edges });
}

async function isolationChecks() {
  const baseScenario = scenarios[0];
  const baseBefore = await request(baseScenario);
  const floodResult = await request(scenarios.find(s => s.overlay === 'flood'));
  const afterFlood = await request(baseScenario);
  const trafficResult = await request(scenarios.find(s => s.overlay === 'traffic'));
  const afterTraffic = await request(baseScenario);
  const concurrentDifferentEndpoints = await Promise.all([
    request(baseScenario), request({ ...baseScenario, name: 'virtual-node-alternate', end: alternateEnd })
  ]);
  const afterVirtual = await request(baseScenario);
  const blocked = Object.keys(floodResult.body?.flood_overlay?.blocked_edges || {}).length;
  const multiplied = Object.keys(trafficResult.body?.traffic_overlay?.edge_time_multipliers || {}).length;
  const baselineClean = r => !r.body?.traffic_adjusted && Object.keys(r.body?.traffic_multiplier_edges || {}).length === 0;
  return {
    passed: signature(baseBefore) === signature(afterFlood) && signature(baseBefore) === signature(afterTraffic) && signature(baseBefore) === signature(afterVirtual) && baselineClean(afterFlood) && baselineClean(afterTraffic) && baselineClean(afterVirtual) && blocked > 0 && multiplied > 0,
    blocked_edges_matched: blocked,
    traffic_multiplier_edges_matched: multiplied,
    blocked_edges_isolated: signature(baseBefore) === signature(afterFlood),
    traffic_multiplier_isolated: signature(baseBefore) === signature(afterTraffic) && baselineClean(afterTraffic),
    virtual_nodes_isolated: signature(baseBefore) === signature(afterVirtual),
    concurrent_endpoint_states: concurrentDifferentEndpoints.map(r => r.state)
  };
}

async function runLevel(concurrency, allRows) {
  const count = Math.max(PER_LEVEL, concurrency);
  let next = 0;
  async function worker() {
    while (next < count) {
      const index = next++;
      const row = await request(scenarios[index % scenarios.length]);
      row.concurrency = concurrency; row.request_index = index + 1; allRows.push(row);
    }
  }
  const started = performance.now();
  await Promise.all(Array.from({ length: concurrency }, worker));
  const rows = allRows.filter(r => r.concurrency === concurrency);
  const durations = rows.map(r => r.duration_ms);
  const successfulDurations = rows.filter(r => r.http_status === 200).map(r => r.duration_ms);
  return { concurrency, requests: rows.length, wall_time_ms: Math.round(performance.now() - started),
    p50_ms: percentile(successfulDurations, 50), p95_ms: percentile(successfulDurations, 95), p99_ms: percentile(successfulDurations, 99),
    all_request_p50_ms: percentile(durations, 50), connection_error: rows.filter(r => r.http_status == null && !r.timeout).length,
    api_success: rows.filter(r => r.http_status === 200).length, found: rows.filter(r => r.state === 'found').length,
    search_limit: rows.filter(r => r.state === 'search_limit').length, timeout: rows.filter(r => r.timeout).length,
    api_success_rate_pct: Math.round(rows.filter(r => r.http_status === 200).length / rows.length * 10000) / 100,
    route_found_rate_pct: Math.round(rows.filter(r => r.state === 'found').length / rows.length * 10000) / 100 };
}

function csv(rows) {
  const keys = ['concurrency','request_index','scenario','profile','weight','overlay','duration_ms','http_status','state','timeout','error'];
  const quote = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
  return [keys.join(','), ...rows.map(r => keys.map(k => quote(r[k])).join(','))].join('\n');
}

function mb(bytes) { return bytes == null ? 'N/A' : (bytes / 1048576).toFixed(1); }
function markdown(result) {
  const lines = [`# Báo cáo kiểm thử tải compact graph Hà Nội`, '', `- Thời gian: ${result.finished_at}`, `- Graph: \`${result.graph.path}\``, `- Graph version: \`${result.graph.version}\``, `- Kích thước dataset: ${(result.graph.size_bytes / 1048576).toFixed(1)} MB`, `- Máy chạy: ${result.environment.platform}, ${result.environment.cpus} logical CPUs, Node ${process.version}, Python ${result.environment.python}`, `- Mỗi mức chạy ít nhất ${result.config.requests_per_level} request và không ít hơn mức đồng thời; timeout: ${result.config.timeout_ms} ms/request.`, '', '## Kết quả tải', '', '| Đồng thời | Request | p50 (ms) | p95 (ms) | p99 (ms) | API 200 | Tìm thấy tuyến | search_limit | Timeout | Tổng thời gian (ms) |', '|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|'];
  for (const x of result.levels) lines.push(`| ${x.concurrency} | ${x.requests} | ${x.p50_ms} | ${x.p95_ms} | ${x.p99_ms} | ${x.api_success_rate_pct}% | ${x.route_found_rate_pct}% | ${x.search_limit} | ${x.timeout} | ${x.wall_time_ms} |`);
  lines.push('', 'p50/p95/p99 chỉ tính request nhận được HTTP 200; lỗi kết nối và timeout được báo riêng để không làm percentile thấp giả tạo. “Tìm thấy tuyến” chỉ tính trạng thái `found`. `search_limit` được báo riêng, không bị che trong tỷ lệ thành công.', '', '## Bộ nhớ', '', '| Mốc đo | Router RSS (MB) | RAM hệ thống đã dùng (MB) | RAM hệ thống trống (MB) |', '|---|---:|---:|---:|');
  for (const x of result.memory) lines.push(`| ${x.label} | ${mb(x.router_rss_bytes)} | ${mb(x.system_used_bytes)} | ${mb(x.system_free_bytes)} |`);
  const i = result.isolation;
  lines.push('', '## Cô lập trạng thái giữa request', '', `Kết luận: **${i.passed ? 'ĐẠT' : 'KHÔNG ĐẠT'}**`, '', `- Flood overlay khớp ${i.blocked_edges_matched} directed edges; không rò sang request thường: ${i.blocked_edges_isolated ? 'Đạt' : 'Không đạt'}.`, `- Traffic overlay khớp ${i.traffic_multiplier_edges_matched} directed edges; hệ số không rò sang request thường: ${i.traffic_multiplier_isolated ? 'Đạt' : 'Không đạt'}.`, `- Node ảo/partial edge không rò giữa hai endpoint chạy đồng thời: ${i.virtual_nodes_isolated ? 'Đạt' : 'Không đạt'}.`, '', '## Phạm vi kịch bản', '', 'Bộ tải luân phiên ô tô, xe máy, đi bộ; tuyến ngắn và dài; tối ưu khoảng cách và thời gian; không overlay, flood overlay, traffic overlay và cả hai overlay.', '', 'Chi tiết từng request nằm trong `requests.csv`; dữ liệu máy đọc và trạng thái đầy đủ nằm trong `results.json`.');
  return lines.join('\n') + '\n';
}

function directorySize(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).reduce((sum, e) => sum + (e.isDirectory() ? directorySize(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size), 0);
}

async function main() {
  if (!fs.existsSync(GRAPH)) throw new Error(`Không tìm thấy compact graph: ${GRAPH}`);
  const python = pythonExecutable();
  const metadata = JSON.parse(fs.readFileSync(path.join(GRAPH, 'metadata.json'), 'utf8'));
  const memoryPoints = [memory('Trước khi khởi động router')];
  router = spawn(python, [path.join(ROOT, 'tools/routing-rules/graph_viewer.py'), '--compact', GRAPH, '--port', String(PORT), '--preload', 'car'], { cwd: ROOT, env: { ...process.env, PYTHONUTF8: '1' }, windowsHide: true });
  for (const stream of [router.stdout, router.stderr]) stream.on('data', chunk => { const text = chunk.toString(); routerLog.push(text); process.stdout.write(text); });
  router.on('exit', code => routerLog.push(`\n[router exited ${code}]\n`));
  try {
    await waitReady();
    memoryPoints.push(memory('Sau khi nạp compact graph (preload car)'));
    console.log('Warm-up ba phương tiện...');
    for (const profile of ['car', 'motorcycle', 'walking']) await request({ ...scenarios[0], name: `warmup-${profile}`, profile });
    memoryPoints.push(memory('Sau warm-up ba phương tiện'));
    const isolation = await isolationChecks();
    const rows = [], levels = [];
    for (const level of LEVELS) {
      console.log(`Benchmark concurrency=${level}...`);
      levels.push(await runLevel(level, rows));
      console.log(levels.at(-1));
    }
    memoryPoints.push(memory('Sau toàn bộ benchmark'));
    const result = { started_at: now.toISOString(), finished_at: new Date().toISOString(),
      graph: { path: path.relative(ROOT, GRAPH).replace(/\\/g, '/'), version: metadata.source?.graph_version || metadata.profile_metadata?.car?.graph_version, size_bytes: directorySize(GRAPH), profiles: metadata.profiles },
      environment: { platform: `${os.platform()} ${os.release()} ${os.arch()}`, cpus: os.cpus().length, node: process.version, python },
      config: { concurrency: LEVELS, requests_per_level: PER_LEVEL, timeout_ms: TIMEOUT_MS }, memory: memoryPoints, isolation, levels,
      scenario_summary: scenarios.map(s => ({ ...s, start: s.start.join(','), end: s.end.join(',') })), requests: rows.map(({ body, ...r }) => ({ ...r, traffic_adjusted: body?.traffic_adjusted, blocked_edges: Object.keys(body?.flood_overlay?.blocked_edges || {}).length, traffic_edges: Object.keys(body?.traffic_overlay?.edge_time_multipliers || {}).length })) };
    fs.mkdirSync(OUTPUT, { recursive: true });
    fs.writeFileSync(path.join(OUTPUT, 'results.json'), JSON.stringify(result, null, 2));
    fs.writeFileSync(path.join(OUTPUT, 'requests.csv'), csv(result.requests));
    fs.writeFileSync(path.join(OUTPUT, 'router.log'), routerLog.join(''));
    fs.writeFileSync(path.join(OUTPUT, 'REPORT.md'), markdown(result));
    console.log(`Báo cáo: ${path.join(OUTPUT, 'REPORT.md')}`);
    if (!isolation.passed) process.exitCode = 2;
  } finally {
    if (router && !router.killed) router.kill();
  }
}

main().catch(error => { console.error(error.stack || error); if (router && !router.killed) router.kill(); process.exitCode = 1; });
