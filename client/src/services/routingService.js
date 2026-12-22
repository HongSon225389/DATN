const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");
const MAX_ATTEMPTS = 3;

const waitForRouter = (signal) =>
  new Promise((resolve, reject) => {
    const finish = () => {
      signal?.removeEventListener("abort", abort);
      resolve();
    };
    const abort = () => {
      window.clearTimeout(timer);
      reject(signal.reason || new DOMException("Đã hủy yêu cầu", "AbortError"));
    };
    const timer = window.setTimeout(finish, 1_000);
    signal?.addEventListener("abort", abort, { once: true });
  });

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
    mode: "strict",
    max_snap: "300",
    avoid_flood: avoidFlood ? "true" : "false",
    use_traffic: useTraffic ? "true" : "false",
  });

  if (scheduleMode !== "none") {
    query.set("schedule_mode", scheduleMode);
    query.set("schedule_at", `${scheduleAt}:00+07:00`);
  }

  let response;
  let payload;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    response = await fetch(`${API_BASE_URL}/routing?${query}`, {
      signal,
      cache: "no-store",
    });
    payload = await response.json().catch(() => ({}));
    if (response.status !== 503 || attempt === MAX_ATTEMPTS - 1) break;
    await waitForRouter(signal);
  }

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
