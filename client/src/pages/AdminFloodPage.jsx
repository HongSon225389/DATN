import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { useAuth } from "../contexts/authContextValue";
import AdminFloodDetails from "../components/AdminFloodDetails";
import Pagination from "../components/Pagination";
import adminFloodService from "../services/adminFloodService";

export default function AdminFloodPage({ embedded = false }) {
  const { user, token, logout } = useAuth();
  const location = useLocation();
  const restoreScrollRef = useRef(null);
  const [lastViewedId, setLastViewedId] = useState(null);

  const [keyword, setKeyword] = useState("");
  const [filters, setFilters] = useState({
    q: "",
    mode: "",
    published: "",
    page: 1,
    limit: 10,
  });

  const [result, setResult] = useState(null);
  const [selectedEvent, setSelectedEvent] = useState(location.state?.selectedEvent ?? null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const handleUnauthorized = useCallback(() => {
    logout();
  }, [logout]);

  useEffect(() => {
    const controller = new AbortController();

    const load = async () => {
      setLoading(true);
      setError("");
      setResult(null);

      try {
        const data = await adminFloodService.getFloodEvents({
          ...filters,
          token,
          signal: controller.signal,
        });

        if (!controller.signal.aborted) {
          setResult(data);
        }
      } catch (error) {
        if (controller.signal.aborted) return;

        if (error.status === 401 || error.status === 403) {
          handleUnauthorized();
          return;
        }

        setError(error.message);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    load();

    return () => controller.abort();
  }, [filters, token, reloadKey, handleUnauthorized]);

  useEffect(() => {
    if (selectedEvent || loading || !result || restoreScrollRef.current === null) return;
    const top = restoreScrollRef.current;
    restoreScrollRef.current = null;
    requestAnimationFrame(() => window.scrollTo({ top, behavior: "instant" }));
  }, [selectedEvent, loading, result]);

  const openAction = (eventId, mode) => {
    restoreScrollRef.current = window.scrollY;
    setLastViewedId(eventId);
    setSelectedEvent({ id: eventId, mode });
  };

  const changeFilter = (key, value) => {
    setSelectedEvent(null);

    setFilters((previous) => ({
      ...previous,
      [key]: value,
      page: 1,
    }));
  };

  const search = (event) => {
    event.preventDefault();
    changeFilter("q", keyword.trim());
  };

  const pagination = result?.pagination;

  return (
    <div className={embedded ? "admin-embedded" : "admin-page"}>
      <header className="admin-heading">
        <div>
          <h1>Quản lý điểm ngập</h1>
          <p>Xin chào, {user.name}</p>
        </div>
      </header>

      {location.state?.successMessage && (
        <p className="admin-success-message" role="status">
          {location.state.successMessage}
        </p>
      )}

      {selectedEvent ? (
        <AdminFloodDetails
          key={`${selectedEvent.id}-${selectedEvent.mode}`}
          id={selectedEvent.id}
          initialMode={selectedEvent.mode}
          token={token}
          onClose={() => {
            setLastViewedId(selectedEvent.id);
            setSelectedEvent(null);
            setReloadKey((value) => value + 1);
          }}
          onUnauthorized={handleUnauthorized}
        />
      ) : (
        <section className="admin-panel">
          <form className="admin-search" onSubmit={search}>
            <label htmlFor="admin-keyword">Tìm điểm ngập</label>

            <div className="admin-search-row">
              <input
                id="admin-keyword"
                type="search"
                placeholder="Tên, địa chỉ hoặc mã"
                maxLength={200}
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
              />

              <button type="submit" className="refresh-button">
                Tìm kiếm
              </button>
            </div>
          </form>

          <div className="admin-filters">
            <label>
              Loại dữ liệu
              <select
                value={filters.mode}
                onChange={(event) => changeFilter("mode", event.target.value)}
              >
                <option value="">Tất cả</option>
                <option value="current">Hiện tại</option>
                <option value="historical">Lịch sử</option>
              </select>
            </label>

            <label>
              Công bố
              <select
                value={filters.published}
                onChange={(event) =>
                  changeFilter("published", event.target.value)
                }
              >
                <option value="">Tất cả</option>
                <option value="false">Chưa công khai</option>
                <option value="true">Đã đăng</option>
              </select>
            </label>

            <label>
              Số mục mỗi trang
              <select
                value={filters.limit}
                disabled={loading}
                onChange={(event) =>
                  changeFilter("limit", Number(event.target.value))
                }
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
              </select>
            </label>

            <button
              type="button"
              className="refresh-button"
              disabled={loading}
              onClick={() => setReloadKey((value) => value + 1)}
            >
              Tải lại
            </button>
          </div>

          {loading && <p role="status">Đang tải danh sách…</p>}

          {error && (
            <p className="error-message" role="alert">
              {error}
            </p>
          )}

          {!loading && !error && result && (
            <>
              <p>Tổng cộng: {pagination.total} địa điểm</p>

              {result.data.length === 0 ? (
                <p className="notice">Không có địa điểm phù hợp.</p>
              ) : (
                <div className="admin-table-wrapper">
                  <table className="admin-table">
                    <caption className="visually-hidden">
                      Danh sách điểm ngập
                    </caption>

                    <thead>
                      <tr>
                        <th scope="col">Địa điểm</th>
                        <th scope="col">Loại</th>
                        <th scope="col">Công bố</th>
                        <th scope="col">Tình trạng</th>
                        <th scope="col">Thao tác</th>
                      </tr>
                    </thead>

                    <tbody>
                      {result.data.map((event) => (
                        <tr key={event.id} className={event.id === lastViewedId ? "recently-viewed-row" : ""}>
                          <td>
                            <strong>{event.title}</strong>
                            <span>{event.address || "Chưa có địa chỉ"}</span>
                            <small>{event.code}</small>
                          </td>

                          <td>
                            {event.dataMode === "historical"
                              ? "Lịch sử"
                              : "Hiện tại"}
                          </td>

                          <td>
                            {event.isPublished
                              ? "Đã đăng"
                              : event.publishedAt
                                ? "Đã ẩn"
                                : "Nháp"}
                          </td>

                          <td>
                            {event.latestObservation?.status === "flooded"
                              ? "Đang ngập"
                              : event.latestObservation?.status === "receded"
                                ? "Đã rút"
                                : "Chưa rõ"}
                          </td>

                          <td className="flood-row-actions">
                            <button
                              type="button"
                              className="refresh-button"
                              aria-label={`Xem chi tiết ${event.title}`}
                              onClick={() => openAction(event.id, "details")}
                            >
                              Chi tiết
                            </button>
                            <button type="button" className="refresh-button" onClick={() => openAction(event.id, "edit")}>Sửa</button>
                            <button type="button" className="danger-button" onClick={() => openAction(event.id, "delete")}>Xóa</button>
                            <button
                              type="button"
                              className="publish-button"
                              disabled={!(event.dataMode === "current" && event.isPublished && event.latestObservation?.status === "flooded")}
                              title={event.dataMode !== "current"
                                ? "Dữ liệu lịch sử không tạo vùng tránh"
                                : !event.isPublished
                                  ? "Cần đăng điểm ngập trước khi tạo vùng tránh"
                                  : event.latestObservation?.status !== "flooded"
                                    ? "Điểm đã rút nước nên không cần vùng tránh"
                                    : "Tạo vùng tránh cho điểm này"}
                              onClick={() => openAction(event.id, "avoidance")}
                            >Vùng tránh</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <Pagination
                page={filters.page}
                totalPages={pagination.totalPages}
                onPageChange={(page) => setFilters((previous) => ({ ...previous, page }))}
              />
            </>
          )}
        </section>
      )}
    </div>
  );
}
