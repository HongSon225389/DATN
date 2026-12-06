const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");

const findRoute = async ({
  profile,
  start,
  end,
  weight,
  avoidFlood,
  useTraffic,
  scheduleMode,
  scheduleAt,
  signal,
}) => {
  const query = new URLSearchParams({
    profile,
    start: start.join(","),
    end: end.join(","),
    weight,
    mode: profile === "walking" ? "strict" : "diagnostic",
    max_snap: "300",
    avoid_flood: avoidFlood ? "true" : "false",
    use_traffic: useTraffic ? "true" : "false",
  });

  if (scheduleMode !== "none") {
    query.set("schedule_mode", scheduleMode);
    query.set("schedule_at", `${scheduleAt}:00+07:00`);
  }

  const response = await fetch(`${API_BASE_URL}/routing?${query}`, {
    signal,
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      avoidFlood && response.status === 400
        ? "Chưa có polygon ngập thật đã được admin duyệt để tính tuyến tránh ngập"
        : payload.message || `Không tính được tuyến: HTTP ${response.status}`,
    );
  }

  return payload;
};

export default { findRoute };
