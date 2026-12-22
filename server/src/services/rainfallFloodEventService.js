import FloodEvent from "../models/FloodEvent.js";
import FloodObservation from "../models/FloodObservation.js";

const vietnamDate = (date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

const timestampCode = (date) =>
  date.toISOString().replace(/[-:.]/g, "").replace("Z", "Z");

export const decideAutomaticFloodStatus = ({
  depthCm,
  previousStatus,
  activationDepthCm,
  recededDepthCm,
}) => {
  if (previousStatus === "flooded")
    return depthCm <= recededDepthCm ? "receded" : "flooded";
  return depthCm >= activationDepthCm ? "flooded" : "receded";
};

const observationNeeded = (latest, status, depthCm, minimumChange) => {
  if (!latest || latest.status !== status) return true;
  if (status === "receded") return false;
  const previousDepth = latest.depthMaxCm ?? latest.depthMinCm;
  return (
    previousDepth == null || Math.abs(previousDepth - depthCm) >= minimumChange
  );
};

export const syncRainfallFloodEvents = async (stations, config) => {
  const summary = {
    createdEvents: 0,
    updatedEvents: 0,
    floodedObservations: 0,
    recededObservations: 0,
    unchanged: 0,
  };
  for (const station of stations) {
    const eventCode = `HN-RAIN-STATION-${station.stationId}`;
    let event = await FloodEvent.findOne({
      code: eventCode,
      isDeleted: { $ne: true },
    });
    let latest = event?.latestObservationId
      ? await FloodObservation.findById(event.latestObservationId)
      : null;
    const status = decideAutomaticFloodStatus({
      depthCm: station.depthCm,
      previousStatus: latest?.status,
      activationDepthCm: config.minimumFloodDepthCm,
      recededDepthCm: config.recededFloodDepthCm,
    });

    // Không tạo bản ghi cho một trạm chưa từng vượt ngưỡng.
    if (!event && status === "receded") {
      summary.unchanged += 1;
      continue;
    }

    const observedAt = new Date(station.observedAt);
    const now = new Date();
    if (!event) {
      event = await FloodEvent.create({
        code: eventCode,
        regionCode: "HN",
        title: `Ngập tự động quanh trạm ${station.name}`,
        address: station.address || station.name,
        location: { type: "Point", coordinates: [station.lng, station.lat] },
        locationNote: `Tự động tạo bởi mô hình mưa iHanoi; trạm ${station.stationId}.`,
        dataMode: "current",
        isPublished: true,
        publishedAt: now,
        lastStatusPublishedAt: now,
        createdBy: null,
        updatedBy: null,
      });
      summary.createdEvents += 1;
    } else {
      event.title = `Ngập tự động quanh trạm ${station.name}`;
      event.address = station.address || station.name;
      event.location = {
        type: "Point",
        coordinates: [station.lng, station.lat],
      };
      event.isPublished = true;
      event.publishedAt ||= now;
      summary.updatedEvents += 1;
    }

    if (
      !observationNeeded(
        latest,
        status,
        station.depthCm,
        config.minimumObservationDepthChangeCm,
      )
    ) {
      await event.save();
      summary.unchanged += 1;
      continue;
    }

    const observationCode = `${eventCode}-${timestampCode(observedAt)}-${status.toUpperCase()}`;
    let observation = await FloodObservation.findOne({ code: observationCode });
    if (!observation) {
      const depth =
        status === "receded" ? 0 : Math.round(station.depthCm * 10) / 10;
      observation = await FloodObservation.create({
        code: observationCode,
        floodEventId: event._id,
        status,
        trend:
          status === "receded"
            ? "unknown"
            : latest?.status === "flooded" &&
                depth < (latest.depthMaxCm ?? depth)
              ? "falling"
              : "rising",
        depthMinCm: depth,
        depthMaxCm: depth,
        depthMethod: "estimated",
        observedAt,
        observedDate: vietnamDate(observedAt),
        timePrecision: "exact",
        sourceType: "rainfall_model",
        reportId: null,
        sourceArticleId: null,
        note: `Tự động từ trạm iHanoi ${station.stationId}; mưa khoảng đo ${station.intervalRainMm.toFixed(1)} mm; nước tồn ${station.storageMm.toFixed(1)} mm.`,
        createdBy: null,
        publishedAt: now,
      });
    }
    event.latestObservationId = observation._id;
    event.lastStatusPublishedAt = now;
    await event.save();
    latest = observation;
    summary[
      status === "flooded" ? "floodedObservations" : "recededObservations"
    ] += 1;
  }
  return summary;
};
