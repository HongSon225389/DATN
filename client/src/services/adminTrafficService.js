const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api").replace(/\/+$/, "");
const request = async (path, { token, method = "GET", data } = {}) => {
  const response = await fetch(`${API_BASE_URL}${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(data ? { "Content-Type": "application/json" } : {}) }, ...(data ? { body: JSON.stringify(data) } : {}), cache: "no-store" });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || `HTTP ${response.status}`);
  return payload;
};
export default {
  list: ({ token, page = 1, limit = 10, q = "", published = "", severity = "" }) => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (q) query.set("q", q);
    if (published !== "") query.set("published", published);
    if (severity) query.set("severity", severity);
    return request(`/admin/traffic-events?${query}`, { token });
  },
  getById: ({ token, id }) => request(`/admin/traffic-events/${encodeURIComponent(id)}`, { token }),
  create: ({ token, data }) => request("/admin/traffic-events", { token, method: "POST", data }),
  update: ({ token, id, data }) => request(`/admin/traffic-events/${encodeURIComponent(id)}`, { token, method: "PATCH", data }),
  remove: ({ token, id, revision, reason = "" }) => request(`/admin/traffic-events/${encodeURIComponent(id)}`, { token, method: "DELETE", data: { revision, reason } }),
  publish: ({ token, id, revision }) => request(`/admin/traffic-events/${id}/publish`, { token, method: "POST", data: { revision } }),
  end: ({ token, id, revision }) => request(`/admin/traffic-events/${id}/end`, { token, method: "POST", data: { revision } }),
};
