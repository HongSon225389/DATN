const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api").replace(/\/+$/, "");
const request = async (path, { token, method = "GET", data } = {}) => {
  const response = await fetch(`${API_BASE_URL}${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(data ? { "Content-Type": "application/json" } : {}) }, ...(data ? { body: JSON.stringify(data) } : {}), cache: "no-store" });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || `HTTP ${response.status}`);
  return payload;
};
export default {
  list: ({ token, page = 1 }) => request(`/admin/traffic-events?page=${page}&limit=20`, { token }),
  create: ({ token, data }) => request("/admin/traffic-events", { token, method: "POST", data }),
  publish: ({ token, id, revision }) => request(`/admin/traffic-events/${id}/publish`, { token, method: "POST", data: { revision } }),
  end: ({ token, id, revision }) => request(`/admin/traffic-events/${id}/end`, { token, method: "POST", data: { revision } }),
};
