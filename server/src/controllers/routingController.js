import FloodEvent from "../models/FloodEvent.js";
import FloodObservation from "../models/FloodObservation.js";
import RoutingAvoidance from "../models/RoutingAvoidance.js";
import TrafficEvent from "../models/TrafficEvent.js";
import {
  RoutingCapacityError,
  acquireRoutingSlot,
  createOverlayVersion,
  createRouteCacheKey,
  getCachedRoute,
  routingProtectionConfig,
  setCachedRoute,
} from "../services/routingProtectionService.js";

const ROUTER_BASE_URL = (
  process.env.ROUTER_BASE_URL || "http://127.0.0.1:8777"
).replace(/\/+$/, "");

const allowedParams = new Set([
  "profile", "start", "end", "weight", "max_snap", "avoid_flood",
  "use_traffic", "schedule_mode", "schedule_at",
]);

const loadTrafficOverlay = async (now, profile) => {
  const events = await TrafficEvent.find({
    isPublished: true,
    isDeleted: { $ne: true },
    endedAt: null,
    "location.type": "LineString",
    validFrom: { $lte: now },
    validUntil: { $gt: now },
    vehicleTypes: profile,
  }).lean();
  const features = events.map((event) => ({
    type: "Feature",
    geometry: event.location,
    properties: {
      event_id: String(event._id),
      title: event.title,
      corridor_width_m: event.corridorWidthMeters,
      direction: event.direction,
      time_multiplier: event.timeMultiplier,
      severity: event.severity,
      profiles: event.vehicleTypes,
      valid_from: event.validFrom.toISOString(),
      valid_until: event.validUntil.toISOString(),
    },
  }));
  features.sort((left, right) =>
    left.properties.event_id.localeCompare(right.properties.event_id),
  );
  return {
    type: "FeatureCollection",
    data_mode: "admin_reviewed_database",
    features,
  };
};

const loadFloodOverlay = async (now, profile) => {
  const areas = await RoutingAvoidance.find({
    isActive: true,
    endedAt: null,
    validFrom: { $lte: now },
    reviewAt: { $gt: now },
    vehicleTypes: profile,
  }).lean();
  const eventIds = [
    ...new Set(areas.map((area) => area.floodEventId?.toString()).filter(Boolean)),
  ];
  const events = eventIds.length
    ? await FloodEvent.find({
      _id: { $in: eventIds },
      isPublished: true,
      isDeleted: { $ne: true },
      latestObservationId: { $ne: null },
    })
      .select("_id latestObservationId")
      .lean()
    : [];
  const eventsById = new Map(events.map((event) => [String(event._id), event]));
  const observationIds = [
    ...new Set(events.map((event) => event.latestObservationId?.toString()).filter(Boolean)),
  ];
  const observations = observationIds.length
    ? await FloodObservation.find({
      _id: { $in: observationIds },
      floodEventId: { $in: events.map((event) => event._id) },
      status: "flooded",
      publishedAt: { $lte: now },
    })
      .select("_id floodEventId observedAt publishedAt depthMinCm depthMaxCm")
      .lean()
    : [];
  const observationsById = new Map(
    observations.map((observation) => [String(observation._id), observation]),
  );

  const features = [];
  for (const area of areas) {
    const event = eventsById.get(area.floodEventId?.toString());
    const observation = event?.latestObservationId
      ? observationsById.get(event.latestObservationId.toString())
      : null;
    if (!observation || String(observation.floodEventId) !== String(event._id)) continue;
    const observedAt = observation.observedAt || observation.publishedAt || area.validFrom;
    const depth =
      observation.depthMinCm == null || observation.depthMaxCm == null
        ? null
        : (observation.depthMinCm + observation.depthMaxCm) / 2;
    features.push({
      type: "Feature",
      geometry: area.geometry,
      properties: {
        event_id: String(area._id),
        review_status: "approved",
        published: true,
        status: "flooded",
        action: "block",
        profiles: area.vehicleTypes,
        observed_at: observedAt.toISOString(),
        valid_from: area.validFrom.toISOString(),
        valid_until: area.reviewAt.toISOString(),
        depth_cm: depth,
        source_type: area.sourceType,
        station_id: area.stationId || null,
        reviewer: area.createdBy ? String(area.createdBy) : null,
        reason: area.reason,
      },
    });
  }
  features.sort((left, right) =>
    left.properties.event_id.localeCompare(right.properties.event_id),
  );
  return {
    type: "FeatureCollection",
    data_mode: "admin_reviewed_database",
    features,
  };
};

const sendCachedRoute = (res, cached) => {
  res.set("X-Route-Cache", "HIT");
  res.status(cached.status);
  res.type(cached.contentType);
  return res.send(cached.body);
};

const getRoute = async (req, res, next) => {
  const abortController = new AbortController();
  let clientDisconnected = false;
  let routerTimedOut = false;
  let releaseSlot = null;
  let timeout = null;
  const abortForClient = () => {
    if (res.writableEnded) return;
    clientDisconnected = true;
    abortController.abort(new Error("routing_client_disconnected"));
  };
  req.once("aborted", abortForClient);
  res.once("close", abortForClient);

  try {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(req.query)) {
      if (allowedParams.has(key) && typeof value === "string") query.set(key, value);
    }
    query.set("mode", "strict");

    const avoidFlood = query.get("avoid_flood") === "true";
    const useTraffic = query.get("use_traffic") === "true";
    const now = new Date();
    const profile = query.get("profile") || "car";
    const flood = avoidFlood ? await loadFloodOverlay(now, profile) : null;
    const traffic = useTraffic ? await loadTrafficOverlay(now, profile) : null;
    if (abortController.signal.aborted) return;

    let routerUrl = `${ROUTER_BASE_URL}/api/route?${query}`;
    let routerOptions = {};
    const overlays = flood || traffic ? { flood, traffic } : null;
    if (overlays) {
      routerUrl = `${ROUTER_BASE_URL}/api/route-with-overlays`;
      routerOptions = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          params: Object.fromEntries(query),
          evaluated_at: now.toISOString(),
          flood,
          traffic,
        }),
      };
    }

    const cacheKey = createRouteCacheKey({
      query,
      overlayVersion: createOverlayVersion(overlays),
    });
    let cached = getCachedRoute(cacheKey);
    if (cached) return sendCachedRoute(res, cached);

    releaseSlot = await acquireRoutingSlot(abortController.signal);
    cached = getCachedRoute(cacheKey);
    if (cached) return sendCachedRoute(res, cached);

    timeout = setTimeout(() => {
      routerTimedOut = true;
      abortController.abort(new Error("routing_router_timeout"));
    }, routingProtectionConfig.routerTimeoutMs);
    const response = await fetch(routerUrl, {
      ...routerOptions,
      signal: abortController.signal,
    });
    const body = await response.text();
    const contentType = response.headers.get("content-type") || "application/json";
    if (response.ok) setCachedRoute(cacheKey, { status: response.status, contentType, body });

    res.set("X-Route-Cache", "MISS");
    res.status(response.status);
    res.type(contentType);
    return res.send(body);
  } catch (error) {
    if (clientDisconnected || res.destroyed) return;
    if (routerTimedOut) {
      return res.status(504).json({ message: "Bộ tìm đường phản hồi quá chậm" });
    }
    if (error instanceof RoutingCapacityError) {
      res.set("Retry-After", "1");
      return res.status(error.status).json({ message: error.message, code: error.code });
    }
    if (error?.cause?.code === "ECONNREFUSED") {
      return res.status(503).json({
        message: "Dịch vụ tìm đường đang khởi động. Vui lòng chờ vài giây rồi thử lại",
      });
    }
    if (["UND_ERR_SOCKET", "ECONNRESET"].includes(error?.cause?.code)) {
      return res.status(503).json({
        message: "Dịch vụ tìm đường vừa được làm mới. Vui lòng tìm lại tuyến",
      });
    }
    return next(error);
  } finally {
    clearTimeout(timeout);
    releaseSlot?.();
    req.removeListener("aborted", abortForClient);
    res.removeListener("close", abortForClient);
  }
};

export default { getRoute };
