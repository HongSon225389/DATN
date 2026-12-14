import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";

import { useAuth } from "../contexts/authContextValue";
import adminSourceArticleService from "../services/adminSourceArticleService";
import Pagination from "../components/Pagination";
import AdminDialog from "../components/AdminDialog";

const statusLabel = {
  pending: "Chờ duyệt",
  accepted: "Đã chấp nhận",
  rejected: "Đã từ chối",
};

export default function AdminSourceArticlesPage() {
  const { token, logout } = useAuth();
  const navigate = useNavigate();
  const [keyword, setKeyword] = useState("");
  const [filters, setFilters] = useState({
    q: "",
    status: "pending",
    type: "",
    page: 1,
  });
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectNote, setRejectNote] = useState("");
  const [reviewing, setReviewing] = useState(false);

  const unauthorized = useCallback(() => logout(), [logout]);

  useEffect(() => {
    const controller = new AbortController();
    adminSourceArticleService
      .list({ ...filters, token, signal: controller.signal })
      .then((data) => !controller.signal.aborted && setResult(data))
      .catch((requestError) => {
        if (controller.signal.aborted) return;
        if ([401, 403].includes(requestError.status)) return unauthorized();
        setError(requestError.message);
      })
      .finally(() => !controller.signal.aborted && setLoading(false));
    return () => controller.abort();
  }, [filters, token, reloadKey, unauthorized]);

  const review = async (article, status, note = "") => {
    const trafficArticle = String(article.informationType || "").startsWith(
      "traffic_",
    );
    const reviewNote = status === "accepted"
      ? trafficArticle
        ? "Đã kiểm tra nguồn; tiếp tục xác định đoạn đường trước khi tạo tắc nghẽn"
        : "Đã kiểm tra nguồn; tiếp tục xác định tọa độ trước khi tạo điểm ngập"
      : note.trim();
    if (status === "rejected" && !reviewNote) return;
    setError("");
    setReviewing(true);
    try {
      const response = await adminSourceArticleService.review({
        token,
        id: article.id,
        revision: article.revision,
        status,
        note: reviewNote,
      });
      if (status === "accepted") {
        navigate(`/admin/events/new?type=${trafficArticle ? "traffic" : "flood"}`, {
          state: {
            sourceArticle: response.data,
            eventType: trafficArticle ? "traffic" : "flood",
          },
        });
        return;
      }
      setMessage(response.message);
      setRejectTarget(null);
      setRejectNote("");
      setLoading(true);
      setReloadKey((value) => value + 1);
    } catch (requestError) {
      if ([401, 403].includes(requestError.status)) return unauthorized();
      setError(requestError.message);
    } finally {
      setReviewing(false);
    }
  };

  const openRejectForm = (article) => {
    const trafficArticle = String(article.informationType || "").startsWith(
      "traffic_",
    );
    setRejectTarget(article);
    setRejectNote(
      trafficArticle
        ? "Không đủ căn cứ xác định đoạn tắc nghẽn tại Hà Nội"
        : "Không đủ căn cứ xác định điểm ngập tại Hà Nội",
    );
  };

  const pagination = result?.pagination;
  return (
    <main className="admin-page">
      <header className="admin-heading">
        <div>
          <h1>Bài crawler giao thông Hà Nội</h1>
          <p>
            Duyệt nguồn trước khi tạo điểm ngập hoặc đoạn tắc nghẽn. Bài crawler
            không tự công khai và chưa ảnh hưởng đến kết quả tìm đường.
          </p>
        </div>
      </header>

      {message && (
        <p className="admin-success-message" role="status">
          {message}
        </p>
      )}
      <section className="admin-panel">
        <form
          className="admin-search"
          onSubmit={(event) => {
            event.preventDefault();
            setLoading(true);
            setError("");
            setFilters((previous) => ({
              ...previous,
              q: keyword.trim(),
              page: 1,
            }));
          }}
        >
          <label htmlFor="source-keyword">Tìm bài nguồn</label>
          <div className="admin-search-row">
            <input
              id="source-keyword"
              type="search"
              value={keyword}
              maxLength={200}
              placeholder="Tiêu đề hoặc địa điểm"
              onChange={(event) => setKeyword(event.target.value)}
            />
            <button className="refresh-button" type="submit">
              Tìm kiếm
            </button>
          </div>
        </form>

        <div className="admin-filters">
          <label>
            Phân loại
            <select
              value={filters.type}
              onChange={(event) => {
                setLoading(true);
                setError("");
                setFilters((previous) => ({
                  ...previous,
                  type: event.target.value,
                  page: 1,
                }));
              }}
            >
              <option value="">Tất cả</option>
              <option value="flood">Ngập lụt</option>
              <option value="traffic">Tắc nghẽn</option>
            </select>
          </label>
          <label>
            Trạng thái
            <select
              value={filters.status}
              onChange={(event) => {
                setLoading(true);
                setError("");
                setFilters((previous) => ({
                  ...previous,
                  status: event.target.value,
                  page: 1,
                }));
              }}
            >
              <option value="">Tất cả</option>
              <option value="pending">Chờ duyệt</option>
              <option value="accepted">Đã chấp nhận</option>
              <option value="rejected">Đã từ chối</option>
            </select>
          </label>
          <button
            type="button"
            className="refresh-button"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              setError("");
              setReloadKey((value) => value + 1);
            }}
          >
            Tải lại
          </button>
        </div>

        {loading && <p role="status">Đang tải bài crawler…</p>}
        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        {!loading && !error && result && (
          <>
            <p>Tổng cộng: {pagination.total} bài</p>
            {result.data.length === 0 ? (
              <p className="notice">Không có bài phù hợp.</p>
            ) : (
              <div className="admin-table-wrapper">
                <table className="admin-table">
                  <caption className="visually-hidden">
                    Danh sách bài crawler
                  </caption>
                  <thead>
                    <tr>
                      <th>Bài nguồn</th>
                      <th>Phân loại</th>
                      <th>Gợi ý địa điểm</th>
                      <th>Trạng thái</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.data.map((article) => {
                      const suggestedLocations = Array.isArray(
                        article.suggestedLocations,
                      )
                        ? article.suggestedLocations
                        : [];
                      const trafficArticle = String(
                        article.informationType || "",
                      ).startsWith("traffic_");
                      return (
                        <tr key={article.id}>
                          <td>
                            <strong>{article.title}</strong>
                            <span>{article.publisher}</span>
                            <small>
                              {article.publishedAt
                                ? new Date(article.publishedAt).toLocaleString(
                                    "vi-VN",
                                  )
                                : "Không rõ ngày đăng"}
                            </small>
                            <a
                              href={article.url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Mở bài gốc
                            </a>
                          </td>
                          <td>
                            {trafficArticle ? "Tắc nghẽn" : "Ngập lụt"}
                          </td>
                          <td>
                            {suggestedLocations.length ? (
                              <ul className="source-location-list">
                                {suggestedLocations.slice(0, 4).map((item) => (
                                  <li key={item}>{item}</li>
                                ))}
                              </ul>
                            ) : (
                              "Chưa trích xuất được"
                            )}
                          </td>
                          <td>{statusLabel[article.reviewStatus]}</td>
                          <td>
                            <div className="source-actions">
                              {article.reviewStatus === "pending" && (
                                <>
                                  <button
                                    className="refresh-button"
                                    type="button"
                                    onClick={() => review(article, "accepted")}
                                  >
                                    Chấp nhận
                                  </button>
                                  <button
                                    className="danger-button"
                                    type="button"
                                    onClick={() => openRejectForm(article)}
                                  >
                                    Từ chối
                                  </button>
                                </>
                              )}
                              {article.reviewStatus === "accepted" && (
                                <Link
                                  className="refresh-button"
                                  to={`/admin/events/new?type=${trafficArticle ? "traffic" : "flood"}`}
                                  state={{
                                    sourceArticle: article,
                                    eventType: trafficArticle
                                      ? "traffic"
                                      : "flood",
                                  }}
                                >
                                  {trafficArticle
                                    ? "Tạo đoạn tắc nghẽn"
                                    : "Tạo điểm ngập nháp"}
                                </Link>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination
              page={filters.page}
              totalPages={pagination.totalPages}
              onPageChange={(page) => {
                setLoading(true);
                setError("");
                setFilters((previous) => ({ ...previous, page }));
              }}
            />
          </>
        )}
      </section>
      {rejectTarget && (
        <AdminDialog
          title="Từ chối bài crawler"
          busy={reviewing}
          onClose={() => {
            setRejectTarget(null);
            setRejectNote("");
          }}
        >
          <form
            className="admin-form"
            onSubmit={(event) => {
              event.preventDefault();
              review(rejectTarget, "rejected", rejectNote);
            }}
          >
            <p>
              Bài nguồn: <strong>{rejectTarget.title}</strong>
            </p>
            <label htmlFor="source-reject-note">
              Lý do từ chối <span aria-hidden="true">*</span>
              <textarea
                id="source-reject-note"
                value={rejectNote}
                rows={5}
                maxLength={1000}
                required
                autoFocus
                disabled={reviewing}
                onChange={(event) => setRejectNote(event.target.value)}
              />
            </label>
            <small>{rejectNote.length}/1000 ký tự</small>
            <div className="admin-form-actions">
              <button
                type="button"
                className="refresh-button"
                disabled={reviewing}
                onClick={() => {
                  setRejectTarget(null);
                  setRejectNote("");
                }}
              >
                Hủy
              </button>
              <button
                type="submit"
                className="danger-button"
                disabled={reviewing || !rejectNote.trim()}
              >
                {reviewing ? "Đang xử lý…" : "Xác nhận từ chối"}
              </button>
            </div>
          </form>
        </AdminDialog>
      )}
    </main>
  );
}
