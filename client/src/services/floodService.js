const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");

const RECEDED_VISIBLE_MS = 24 * 60 * 60 * 1000;

export const isVisibleFloodEvent = (event, now = Date.now()) => {
  if (event?.latestObservation?.status !== "receded") return true;

  const statusChangedAt = Date.parse(
    event.lastStatusPublishedAt || event.latestObservation?.publishedAt || "",
  );

  return Number.isFinite(statusChangedAt)
    && statusChangedAt <= now
    && now - statusChangedAt < RECEDED_VISIBLE_MS;
};

const getFloodEvents = async ({ signal } = {}) => {
  const response = await fetch(`${API_BASE_URL}/flood-events`, {
    signal,
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Không tải được dữ liệu: HTTP ${response.status}`);
  }

  const result = await response.json();

  if (!Array.isArray(result.data)) {
    throw new Error("Dữ liệu API không đúng định dạng");
  }

  return {
    data: result.data.filter((event) => isVisibleFloodEvent(event)),
    truncated: result.truncated === true,
  };
};

export default {
  getFloodEvents,
};
