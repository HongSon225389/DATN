const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");

const call = async (path, { token, method = "GET", body, signal } = {}) => {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.message || "Không thể xử lý bài crawler");
    error.status = response.status;
    throw error;
  }
  return result;
};

const list = ({ token, signal, page = 1, status = "", type = "", q = "" }) => {
  const query = new URLSearchParams({ page: String(page), limit: "10" });
  if (status) query.set("status", status);
  if (type) query.set("type", type);
  if (q) query.set("q", q);
  return call(`/admin/source-articles?${query}`, { token, signal });
};

const review = ({ token, id, revision, status, note = "" }) => call(
  `/admin/source-articles/${encodeURIComponent(id)}/review`,
  { token, method: "PATCH", body: { revision, status, note } },
);

export default { list, review };
