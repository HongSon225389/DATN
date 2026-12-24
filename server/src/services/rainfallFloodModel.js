const EARTH_RADIUS_METERS = 6_371_008.8;

const finite = (value, name) => {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`${name} phải là số hữu hạn`);
  return number;
};

const clamp = (value, minimum, maximum) =>
  Math.min(maximum, Math.max(minimum, value));

export const DEFAULT_RAINFALL_FLOOD_CONFIG = Object.freeze({
  runoffCoefficient: 0.85, // lượng nước mưa chảy tràn trên bề mặt (0-1)
  drainageRateMmH: 35, // tốc độ thoát nước mưa qua hệ thống thoát nước (mm/h)
  infiltrationRateMmH: 3, // tốc độ thấm nước (mm/h)
  pondingAreaRatio: 0.1, // tỷ lệ diện tích bị ngập úng (tỷ lệ phần trăm)
  minimumFloodDepthCm: 30, // độ sâu ngập tối thiểu (cm)
  recededFloodDepthCm: 10, // độ sâu ngập khi nước rút (cm)
  minimumObservationDepthChangeCm: 2, // thay đổi độ sâu quan sát tối thiểu (cm)
  minimumRadiusMeters: 150, // bán kính tối thiểu của vùng ngập (m)
  radiusMetersPerDepthCm: 20, // hệ số tăng bán kính theo độ sâu ngập (m/cm)
  maximumRadiusMeters: 1_500, // bán kính tối đa của vùng ngập (m)
  circleSteps: 32, // số bước tạo đa giác tròn (8-360)
  maximumIntervalHours: 6, // khoảng thời gian tối đa giữa các quan sát (giờ)
  automaticAvoidanceReviewMinutes: 20, // tự hết hiệu lực nếu không có dữ liệu mới
  automaticAvoidanceVehicleTypes: ["car", "motorcycle", "walking"],
});

// gộp câu hình mặc định với cáu hình truyền vào và kiểm tra tính hợp lệ
export const validateRainfallFloodConfig = (raw = {}) => {
  const config = { ...DEFAULT_RAINFALL_FLOOD_CONFIG, ...raw };

  for (const key of [
    "runoffCoefficient",
    "drainageRateMmH",
    "infiltrationRateMmH",
    "pondingAreaRatio",
    "minimumFloodDepthCm",
    "recededFloodDepthCm",
    "minimumObservationDepthChangeCm",
    "minimumRadiusMeters",
    "radiusMetersPerDepthCm",
    "maximumRadiusMeters",
    "circleSteps",
    "maximumIntervalHours",
    "automaticAvoidanceReviewMinutes",
  ]) {
    config[key] = finite(config[key], key);
  }

  if (config.runoffCoefficient < 0 || config.runoffCoefficient > 1)
    throw new Error("runoffCoefficient phải trong [0, 1]");
  if (config.drainageRateMmH < 0 || config.infiltrationRateMmH < 0)
    throw new Error("Tốc độ thoát/thấm không được âm");
  if (config.pondingAreaRatio <= 0 || config.pondingAreaRatio > 1)
    throw new Error("pondingAreaRatio phải trong (0, 1]");
  if (config.minimumFloodDepthCm < 0)
    throw new Error("minimumFloodDepthCm không được âm");
  if (
    config.recededFloodDepthCm < 0 ||
    config.recededFloodDepthCm >= config.minimumFloodDepthCm
  )
    throw new Error(
      "recededFloodDepthCm phải không âm và nhỏ hơn minimumFloodDepthCm",
    );
  if (config.minimumObservationDepthChangeCm < 0)
    throw new Error("minimumObservationDepthChangeCm không được âm");
  if (config.minimumRadiusMeters <= 0 || config.radiusMetersPerDepthCm < 0)
    throw new Error("Bán kính phải dương và hệ số tăng bán kính không được âm");
  if (config.maximumRadiusMeters < config.minimumRadiusMeters)
    throw new Error(
      "maximumRadiusMeters phải lớn hơn hoặc bằng minimumRadiusMeters",
    );
  if (
    !Number.isInteger(config.circleSteps) ||
    config.circleSteps < 8 ||
    config.circleSteps > 360
  )
    throw new Error("circleSteps phải là số nguyên trong [8, 360]");
  if (config.maximumIntervalHours <= 0)
    throw new Error("maximumIntervalHours phải lớn hơn 0");
  if (config.automaticAvoidanceReviewMinutes <= 0)
    throw new Error("automaticAvoidanceReviewMinutes phải lớn hơn 0");
  if (
    !Array.isArray(config.automaticAvoidanceVehicleTypes) ||
    !config.automaticAvoidanceVehicleTypes.length ||
    new Set(config.automaticAvoidanceVehicleTypes).size !==
      config.automaticAvoidanceVehicleTypes.length ||
    !config.automaticAvoidanceVehicleTypes.every((value) =>
      ["car", "motorcycle", "walking"].includes(value),
    )
  )
    throw new Error(
      "automaticAvoidanceVehicleTypes cần ít nhất một phương tiện hợp lệ và không lặp",
    );
  return config;
};

// đọc dữ liệu NDJSON từ chuỗi văn bản, bỏ qua các dòng trống và các bản ghi không hợp lệ
export const parseRainfallMonitorNdjson = (text) =>
  String(text)
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line, index) => {
      try {
        return JSON.parse(line);
      } catch (error) {
        throw new Error(
          `NDJSON dòng ${index + 1} không hợp lệ: ${error.message}`,
        );
      }
    })
    .filter(
      (record) => record && !record.error && Array.isArray(record.locations),
    );

//cấu hình riêng cho từng trạm
const stationParameters = (config, stationId) => ({
  runoffCoefficient:
    config.stationOverrides?.[stationId]?.runoffCoefficient ??
    config.runoffCoefficient,
  drainageRateMmH:
    config.stationOverrides?.[stationId]?.drainageRateMmH ??
    config.drainageRateMmH,
  infiltrationRateMmH:
    config.stationOverrides?.[stationId]?.infiltrationRateMmH ??
    config.infiltrationRateMmH,
  pondingAreaRatio:
    config.stationOverrides?.[stationId]?.pondingAreaRatio ??
    config.pondingAreaRatio,
});

// lấy lượng mưa hợp lệ
const rainfallValue = (location) => {
  if (location.display_data_code !== "rainfall") return null;
  const value = Number(location.display_value);
  return Number.isFinite(value) && value >= 0 ? value : null;
};

//tình trạng thái ngập từng trạm
export const estimateStationFloodState = (records, rawConfig = {}) => {
  const config = validateRainfallFloodConfig(rawConfig);
  config.stationOverrides = rawConfig.stationOverrides || {};
  const states = new Map();
  const ordered = [...records].sort(
    (a, b) => Date.parse(a.checkedAt) - Date.parse(b.checkedAt),
  );

  for (const record of ordered) {
    const observedAtMs = Date.parse(record.checkedAt);
    if (!Number.isFinite(observedAtMs)) continue;
    for (const location of record.locations) {
      const value = rainfallValue(location);
      const stationId = String(location.location_id ?? "");
      const lat = Number(location.lat);
      const lng = Number(location.lng);
      if (
        !stationId ||
        value === null ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lng)
      )
        continue;

      const previous = states.get(stationId);
      const elapsedHours = previous
        ? clamp(
            (observedAtMs - previous.observedAtMs) / 3_600_000,
            0,
            config.maximumIntervalHours,
          )
        : 0;
      // iHanoi trả lượng mưa của kỳ đo hiện tại, không phải bộ đếm tích lũy.
      const intervalRainMm = value;

      const parameters = stationParameters(config, stationId);
      const runoffMm = intervalRainMm * parameters.runoffCoefficient;
      const removedMm =
        (parameters.drainageRateMmH + parameters.infiltrationRateMmH) *
        elapsedHours;
      const storageMm = Math.max(
        0,
        (previous?.storageMm || 0) + runoffMm - removedMm,
      );
      const depthCm = storageMm / parameters.pondingAreaRatio / 10;
      states.set(stationId, {
        stationId,
        name: location.location_name || stationId,
        address: location.address || "",
        lat,
        lng,
        observedAt: new Date(observedAtMs).toISOString(),
        observedAtMs,
        rawRainfallMm: value,
        intervalRainMm,
        runoffMm,
        removedMm,
        storageMm,
        depthCm,
        ...parameters,
      });
    }
  }
  return [...states.values()].sort((a, b) =>
    a.stationId.localeCompare(b.stationId, "en", { numeric: true }),
  );
};

const riskLevel = (depthCm) => {
  if (depthCm >= 30) return "very_high";
  if (depthCm >= 20) return "high";
  if (depthCm >= 10) return "medium";
  if (depthCm >= 5) return "low";
  return "none";
};

const destination = (lat, lng, distanceMeters, bearingRadians) => {
  const angularDistance = distanceMeters / EARTH_RADIUS_METERS;
  const latitude = (lat * Math.PI) / 180;
  const longitude = (lng * Math.PI) / 180;
  const destinationLatitude = Math.asin(
    Math.sin(latitude) * Math.cos(angularDistance) +
      Math.cos(latitude) * Math.sin(angularDistance) * Math.cos(bearingRadians),
  );
  const destinationLongitude =
    longitude +
    Math.atan2(
      Math.sin(bearingRadians) * Math.sin(angularDistance) * Math.cos(latitude),
      Math.cos(angularDistance) -
        Math.sin(latitude) * Math.sin(destinationLatitude),
    );
  return [
    (destinationLongitude * 180) / Math.PI,
    (destinationLatitude * 180) / Math.PI,
  ];
};

const circlePolygon = (station, radiusMeters, steps) => {
  const ring = Array.from({ length: steps }, (_, index) =>
    destination(
      station.lat,
      station.lng,
      radiusMeters,
      (index * 2 * Math.PI) / steps,
    ),
  );
  ring.push([...ring[0]]);
  return { type: "Polygon", coordinates: [ring] };
};

export const calculateFloodRadiusMeters = (station, rawConfig = {}) => {
  const config = validateRainfallFloodConfig(rawConfig);
  return Math.min(
    config.maximumRadiusMeters,
    config.minimumRadiusMeters +
      Math.max(0, station.depthCm - config.minimumFloodDepthCm) *
        config.radiusMetersPerDepthCm,
  );
};

export const createFloodCircleGeometry = (station, rawConfig = {}) => {
  const config = validateRainfallFloodConfig(rawConfig);
  return circlePolygon(
    station,
    calculateFloodRadiusMeters(station, config),
    config.circleSteps,
  );
};

export const createPredictedFloodGeoJson = (stations, rawConfig = {}) => {
  const config = validateRainfallFloodConfig(rawConfig);
  const features = stations
    .filter((station) => station.depthCm >= config.minimumFloodDepthCm)
    .map((station) => {
      const radiusMeters = calculateFloodRadiusMeters(station, config);
      return {
        type: "Feature",
        geometry: createFloodCircleGeometry(station, config),
        properties: {
          event_id: `rain-model-station-${station.stationId}`,
          source: "ihanoi_rainfall_model",
          verification_status: "predicted",
          station_id: station.stationId,
          station_name: station.name,
          station_address: station.address,
          center_lat: station.lat,
          center_lng: station.lng,
          radius_m: Math.round(radiusMeters),
          estimated_depth_cm: Math.round(station.depthCm * 10) / 10,
          risk_level: riskLevel(station.depthCm),
          interval_rain_mm: Math.round(station.intervalRainMm * 10) / 10,
          stored_water_mm: Math.round(station.storageMm * 10) / 10,
          observed_at: station.observedAt,
        },
      };
    });
  return { type: "FeatureCollection", features };
};

export const runRainfallFloodModel = (records, rawConfig = {}) => {
  const config = validateRainfallFloodConfig(rawConfig);
  const stations = estimateStationFloodState(records, rawConfig);
  const regions = createPredictedFloodGeoJson(stations, rawConfig);
  const latestAt = stations.reduce(
    (latest, station) =>
      station.observedAt > latest ? station.observedAt : latest,
    "",
  );
  return {
    model: "ihanoi-rainfall-water-balance-v1",
    generatedAt: new Date().toISOString(),
    latestObservationAt: latestAt || null,
    status: "predicted_not_verified",
    assumptions: {
      rainfallMeasurementMode: "interval",
      defaultRunoffCoefficient: config.runoffCoefficient,
      defaultDrainageRateMmH: config.drainageRateMmH,
      defaultInfiltrationRateMmH: config.infiltrationRateMmH,
      defaultPondingAreaRatio: config.pondingAreaRatio,
      note: "Các tham số mặc định phải được hiệu chỉnh bằng quan trắc ngập và dữ liệu hạ tầng thoát nước.",
    },
    stationCount: stations.length,
    predictedRegionCount: regions.features.length,
    stations,
    regions,
  };
};
