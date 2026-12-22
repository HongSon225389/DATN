import { createHash } from "node:crypto";

const positiveInteger = (name, fallback, { minimum = 1 } = {}) => {
  const value = Number.parseInt(process.env[name] || "", 10);
  return Number.isInteger(value) && value >= minimum ? value : fallback;
};

export const routingProtectionConfig = Object.freeze({
  maxConcurrent: positiveInteger("ROUTING_MAX_CONCURRENT", 4),
  maxQueue: positiveInteger("ROUTING_MAX_QUEUE", 20, { minimum: 0 }),
  queueTimeoutMs: positiveInteger("ROUTING_QUEUE_TIMEOUT_MS", 10_000),
  routerTimeoutMs: positiveInteger("ROUTING_REQUEST_TIMEOUT_MS", 65_000),
  cacheTtlMs: positiveInteger("ROUTING_CACHE_TTL_MS", 30_000),
  cacheMaxEntries: positiveInteger("ROUTING_CACHE_MAX_ENTRIES", 200),
  cacheMaxBodyBytes: positiveInteger(
    "ROUTING_CACHE_MAX_BODY_BYTES",
    2 * 1024 * 1024,
  ),
});

export class RoutingCapacityError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "RoutingCapacityError";
    this.code = code;
    this.status = 503;
  }
}

export const createRoutingSemaphore = ({
  maxConcurrent,
  maxQueue,
  queueTimeoutMs,
}) => {
  let active = 0;
  const queue = [];

  const removeWaiter = (waiter) => {
    const index = queue.indexOf(waiter);
    if (index >= 0) queue.splice(index, 1);
  };

  const cleanupWaiter = (waiter) => {
    clearTimeout(waiter.timer);
    waiter.signal?.removeEventListener("abort", waiter.onAbort);
  };

  const makeRelease = () => {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      active -= 1;

      while (queue.length) {
        const waiter = queue.shift();
        cleanupWaiter(waiter);
        if (waiter.signal?.aborted) continue;
        active += 1;
        waiter.resolve(makeRelease());
        break;
      }
    };
  };

  const acquire = (signal) => {
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (active < maxConcurrent) {
      active += 1;
      return Promise.resolve(makeRelease());
    }
    if (queue.length >= maxQueue) {
      return Promise.reject(
        new RoutingCapacityError(
          "routing_queue_full",
          "Hệ thống tìm đường đang quá tải. Vui lòng thử lại sau",
        ),
      );
    }

    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject, signal, timer: null, onAbort: null };
      waiter.onAbort = () => {
        removeWaiter(waiter);
        cleanupWaiter(waiter);
        reject(signal.reason);
      };
      waiter.timer = setTimeout(() => {
        removeWaiter(waiter);
        cleanupWaiter(waiter);
        reject(
          new RoutingCapacityError(
            "routing_queue_timeout",
            "Thời gian chờ tìm đường quá lâu. Vui lòng thử lại",
          ),
        );
      }, queueTimeoutMs);
      signal?.addEventListener("abort", waiter.onAbort, { once: true });
      queue.push(waiter);
    });
  };

  return {
    acquire,
    stats: () => ({ active, queued: queue.length, maxConcurrent, maxQueue }),
  };
};

const semaphore = createRoutingSemaphore(routingProtectionConfig);
const routeCache = new Map();

export const acquireRoutingSlot = (signal) => semaphore.acquire(signal);
export const getRoutingCapacity = () => semaphore.stats();

export const createOverlayVersion = (overlay) =>
  createHash("sha256")
    .update(JSON.stringify(overlay || null))
    .digest("hex")
    .slice(0, 20);

export const createRouteCacheKey = ({ query, overlayVersion, now = Date.now() }) => {
  const normalizedQuery = [...query.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join("&");
  const timeBucket = Math.floor(now / routingProtectionConfig.cacheTtlMs);
  return `${normalizedQuery}|time=${timeBucket}|overlay=${overlayVersion}`;
};

export const getCachedRoute = (key, now = Date.now()) => {
  const entry = routeCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    routeCache.delete(key);
    return null;
  }
  routeCache.delete(key);
  routeCache.set(key, entry);
  return entry;
};

export const setCachedRoute = (key, value, now = Date.now()) => {
  if (!value || Buffer.byteLength(value.body || "", "utf8") > routingProtectionConfig.cacheMaxBodyBytes) {
    return false;
  }
  routeCache.delete(key);
  routeCache.set(key, {
    ...value,
    expiresAt: now + routingProtectionConfig.cacheTtlMs,
  });
  while (routeCache.size > routingProtectionConfig.cacheMaxEntries) {
    routeCache.delete(routeCache.keys().next().value);
  }
  return true;
};

export const clearRouteCache = () => routeCache.clear();
