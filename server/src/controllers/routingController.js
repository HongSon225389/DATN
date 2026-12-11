const ROUTER_BASE_URL = (
  process.env.ROUTER_BASE_URL || "http://127.0.0.1:8777"
).replace(/\/+$/, "");

const allowedParams = new Set([
  "profile",
  "start",
  "end",
  "weight",
  "max_snap",
  "avoid_flood",
  "use_traffic",
  "schedule_mode",
  "schedule_at",
]);

const getRoute = async (req, res, next) => {
  try {
    const query = new URLSearchParams();

    for (const [key, value] of Object.entries(req.query)) {
      if (allowedParams.has(key) && typeof value === "string") {
        query.set(key, value);
      }
    }
    query.set("mode", "strict");

    let response;
    if (query.get("avoid_flood") === "true") {
      const now = new Date();
      const profile = query.get("profile") || "car";
      const areas = await RoutingAvoidance.find({
        isActive: true,
        endedAt: null,
        validFrom: { $lte: now },
        reviewAt: { $gt: now },
        vehicleTypes: profile,
      }).lean();
      const features = [];
      for (const area of areas) {
        const event = await FloodEvent.findOne({
          _id: area.floodEventId,
          isPublished: true,
          isDeleted: { $ne: true },
        }).lean();
        if (!event?.latestObservationId) continue;
        const observation = await FloodObservation.findOne({
          _id: event.latestObservationId,
          floodEventId: event._id,
          status: "flooded",
          publishedAt: { $lte: now },
        }).lean();
        if (!observation) continue;
        const observedAt =
          observation.observedAt || observation.publishedAt || area.validFrom;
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
            reviewer: String(area.createdBy),
            reason: area.reason,
          },
        });
      }
      let traffic = null;
      if (query.get("use_traffic") === "true") {
        const events = await TrafficEvent.find({
          isPublished: true,
          isDeleted: { $ne: true },
          endedAt: null,
          "location.type": "LineString",
          validFrom: { $lte: now },
          validUntil: { $gt: now },
          vehicleTypes: profile,
        }).lean();
        traffic = {
          type: "FeatureCollection",
          data_mode: "admin_reviewed_database",
          features: events.map((event) => ({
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
          })),
        };
      }
      response = await fetch(`${ROUTER_BASE_URL}/api/route-with-overlays`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          params: Object.fromEntries(query),
          evaluated_at: now.toISOString(),
          flood: {
            type: "FeatureCollection",
            data_mode: "admin_reviewed_database",
            features,
          },
          traffic,
        }),
        signal: AbortSignal.timeout(180_000),
      });
    } else if (query.get("use_traffic") === "true") {
      const now = new Date();
      const profile = query.get("profile") || "car";
      const events = await TrafficEvent.find({
        isPublished: true,
        isDeleted: { $ne: true },
        endedAt: null,
        "location.type": "LineString",
        validFrom: { $lte: now },
        validUntil: { $gt: now },
        vehicleTypes: profile,
      }).lean();
      const traffic = {
        type: "FeatureCollection",
        data_mode: "admin_reviewed_database",
        features: events.map((event) => ({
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
        })),
      };
      response = await fetch(`${ROUTER_BASE_URL}/api/route-with-overlays`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          params: Object.fromEntries(query),
          evaluated_at: now.toISOString(),
          traffic,
        }),
        signal: AbortSignal.timeout(180_000),
      });
    } else {
      response = await fetch(`${ROUTER_BASE_URL}/api/route?${query}`, {
        signal: AbortSignal.timeout(180_000),
      });
    }
    const body = await response.text();

    res.status(response.status);
    res.type(response.headers.get("content-type") || "application/json");
    res.send(body);
  } catch (error) {
    if (error?.name === "TimeoutError") {
      return res
        .status(504)
        .json({ message: "Bộ tìm đường phản hồi quá chậm" });
    }

    if (error?.cause?.code === "ECONNREFUSED") {
      return res.status(503).json({
        message:
          "Dịch vụ tìm đường đang khởi động. Vui lòng chờ vài giây rồi thử lại",
      });
    }

    if (["UND_ERR_SOCKET", "ECONNRESET"].includes(error?.cause?.code)) {
      return res.status(503).json({
        message: "Dịch vụ tìm đường vừa được làm mới. Vui lòng tìm lại tuyến",
      });
    }

    next(error);
  }
};

export default { getRoute };
import FloodEvent from "../models/FloodEvent.js";
import FloodObservation from "../models/FloodObservation.js";
import RoutingAvoidance from "../models/RoutingAvoidance.js";
import TrafficEvent from "../models/TrafficEvent.js";
