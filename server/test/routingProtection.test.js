import assert from "node:assert/strict";
import test from "node:test";

import {
  RoutingCapacityError,
  clearRouteCache,
  createOverlayVersion,
  createRouteCacheKey,
  createRoutingSemaphore,
  getCachedRoute,
  setCachedRoute,
} from "../src/services/routingProtectionService.js";

test("semaphore giới hạn xử lý đồng thời và số request chờ", async () => {
  const semaphore = createRoutingSemaphore({
    maxConcurrent: 1,
    maxQueue: 1,
    queueTimeoutMs: 1_000,
  });
  const releaseFirst = await semaphore.acquire();
  const second = semaphore.acquire();

  await assert.rejects(
    semaphore.acquire(),
    (error) =>
      error instanceof RoutingCapacityError && error.code === "routing_queue_full",
  );
  assert.deepEqual(semaphore.stats(), {
    active: 1,
    queued: 1,
    maxConcurrent: 1,
    maxQueue: 1,
  });

  releaseFirst();
  const releaseSecond = await second;
  assert.equal(semaphore.stats().active, 1);
  releaseSecond();
  assert.equal(semaphore.stats().active, 0);
});

test("request đang chờ được loại khỏi hàng đợi khi client hủy", async () => {
  const semaphore = createRoutingSemaphore({
    maxConcurrent: 1,
    maxQueue: 2,
    queueTimeoutMs: 1_000,
  });
  const release = await semaphore.acquire();
  const controller = new AbortController();
  const waiting = semaphore.acquire(controller.signal);
  controller.abort(new Error("client_closed"));
  await assert.rejects(waiting, /client_closed/);
  assert.equal(semaphore.stats().queued, 0);
  release();
});

test("cache phân biệt tham số tuyến, thời gian và phiên bản overlay", () => {
  clearRouteCache();
  const query = new URLSearchParams({
    profile: "car",
    weight: "time",
    start: "105.80,21.00",
    end: "105.90,21.10",
    mode: "strict",
  });
  const versionOne = createOverlayVersion({ flood: ["event-1"] });
  const versionTwo = createOverlayVersion({ flood: ["event-2"] });
  const firstKey = createRouteCacheKey({ query, overlayVersion: versionOne, now: 1 });
  const sameKey = createRouteCacheKey({ query, overlayVersion: versionOne, now: 2 });
  const changedOverlayKey = createRouteCacheKey({
    query,
    overlayVersion: versionTwo,
    now: 2,
  });
  const changedProfile = new URLSearchParams(query);
  changedProfile.set("profile", "walking");
  const changedProfileKey = createRouteCacheKey({
    query: changedProfile,
    overlayVersion: versionOne,
    now: 2,
  });

  assert.equal(firstKey, sameKey);
  assert.notEqual(firstKey, changedOverlayKey);
  assert.notEqual(firstKey, changedProfileKey);
  assert.equal(
    setCachedRoute(firstKey, {
      status: 200,
      contentType: "application/json",
      body: '{"state":"found"}',
    }, 1),
    true,
  );
  assert.equal(getCachedRoute(firstKey, 2)?.status, 200);
  clearRouteCache();
});
