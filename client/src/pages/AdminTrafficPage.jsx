/* oxlint-disable react/set-state-in-effect -- list data is synchronized from the admin API */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  MapContainer,
  Marker,
  Polyline,
  ScaleControl,
  useMap,
  useMapEvents,
} from "react-leaflet";
import { useLocation, useNavigate } from "react-router";
import { useAuth } from "../contexts/authContextValue";
import adminTrafficService from "../services/adminTrafficService";
import Pagination from "../components/Pagination";
import PlaceSearch from "../components/PlaceSearch";
import { MapLifecycleController, ResilientTileLayer } from "../components/MapResilience";

const localInput = (date) => {
  const value = new Date(date);
  value.setMinutes(value.getMinutes() - value.getTimezoneOffset());
  return value.toISOString().slice(0, 16);
};

const emptyForm = (source) => ({
  title: source?.title || "",
  description: source?.summary || "",
  timeMultiplier: 5,
  severity: "congested",
  direction: "both",
  evidence: source ? `Nguồn: ${source.url}` : "",
  sourceArticleId: source?.id || null,
  validFrom: localInput(new Date()),
  validUntil: localInput(Date.now() + 6 * 3600000),
  publish: true,
});

const segmentLength = (points) => {
  if (points.length !== 2) return 0;
  const toRadians = (value) => value * Math.PI / 180;
  const [start, end] = points;
  const latitudeDelta = toRadians(end[1] - start[1]);
  const longitudeDelta = toRadians(end[0] - start[0]);
  const a = Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(toRadians(start[1])) * Math.cos(toRadians(end[1])) *
    Math.sin(longitudeDelta / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

function Picker({ points, corridorWidth, onChange }) {
  const map = useMap();
  const [zoom, setZoom] = useState(map.getZoom());
  useMapEvents({
    click: (event) => onChange(points.length >= 2
      ? [[event.latlng.lng, event.latlng.lat]]
      : [...points, [event.latlng.lng, event.latlng.lat]]),
    zoomend: () => setZoom(map.getZoom()),
  });

  const latitude = points[0]?.[1] || map.getCenter().lat;
  const metersPerPixel = 156543.03392 * Math.cos(latitude * Math.PI / 180) / (2 ** zoom);
  const corridorPixels = Math.max(6, Math.min(180, (Number(corridorWidth) * 2) / metersPerPixel));
  const positions = points.map((point) => [point[1], point[0]]);

  return <>
    {points.length === 2 && <>
      <Polyline positions={positions} pathOptions={{ color: "#fb923c", weight: corridorPixels, opacity: 0.34 }} />
      <Polyline positions={positions} pathOptions={{ color: "#c2410c", weight: 4, opacity: 0.95, dashArray: "10 8" }} />
    </>}
    {points.map((point, index) => (
      <Marker key={`${point[0]}-${point[1]}-${index}`} position={[point[1], point[0]]} />
    ))}
  </>;
}

function MapFocus({ points }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 1) map.flyTo([points[0][1], points[0][0]], Math.max(map.getZoom(), 16));
    if (points.length === 2) map.fitBounds(points.map((point) => [point[1], point[0]]), {
      padding: [60, 60], maxZoom: 17,
    });
  }, [map, points]);
  return null;
}

export default function AdminTrafficPage({ showForm = true, showList = true, embedded = false }) {
  const { token } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const sourceArticle = location.state?.sourceArticle || null;
  const [result, setResult] = useState(null);
  const [keyword, setKeyword] = useState("");
  const [filters, setFilters] = useState({ q: "", published: "", severity: "", page: 1, limit: 10 });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingList, setLoadingList] = useState(showList);
  const [points, setPoints] = useState([]);
  const [corridorWidth, setCorridorWidth] = useState(25);
  const [form, setForm] = useState(() => emptyForm(sourceArticle));
  const [editing, setEditing] = useState(null);
  const lengthMeters = useMemo(() => segmentLength(points), [points]);

  const load = useCallback(async () => {
    if (!showList) return;
    setLoadingList(true);
    try {
      const data = await adminTrafficService.list({ token, ...filters });
      setResult(data);
    } finally {
      setLoadingList(false);
    }
  }, [token, showList, filters]);

  useEffect(() => { load().catch((error) => setMessage(error.message)); }, [load]);

  const change = (event) => setForm((value) => ({
    ...value,
    [event.target.name]: event.target.type === "checkbox" ? event.target.checked : event.target.value,
  }));
  const changeFilter = (key, value) => setFilters((current) => ({ ...current, [key]: value, page: 1 }));
  const search = (event) => { event.preventDefault(); changeFilter("q", keyword.trim()); };

  const setEndpoint = (index, place) => {
    if (index === 1 && !points[0]) return setMessage("Hãy chọn điểm đầu trước khi chọn điểm cuối.");
    setPoints((current) => {
      const next = [...current]; next[index] = place.coordinates;
      return next.filter(Boolean).slice(0, 2);
    });
    setMessage("");
  };

  const reset = () => {
    setForm(emptyForm(sourceArticle)); setPoints([]); setCorridorWidth(25); setEditing(null);
  };

  const startEdit = (item) => {
    setEditing(item);
    setPoints(item.location.coordinates);
    setCorridorWidth(item.corridorWidthMeters);
    setForm({
      title: item.title, description: item.description || "", timeMultiplier: item.timeMultiplier,
      severity: item.severity, direction: item.direction, evidence: item.evidence,
      sourceArticleId: item.sourceArticleId || null, validFrom: localInput(item.validFrom),
      validUntil: localInput(item.validUntil), publish: item.isPublished,
    });
    window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
  };

  const submit = async (event) => {
    event.preventDefault();
    if (points.length !== 2) return setMessage("Hãy chọn đủ điểm đầu và điểm cuối tắc nghẽn.");
    setBusy(true); setMessage("");
    const data = {
      ...form, start: points[0], end: points[1], corridorWidthMeters: Number(corridorWidth),
      timeMultiplier: Number(form.timeMultiplier), vehicleTypes: ["car", "motorcycle"],
      ...(editing ? { revision: editing.revision } : {}),
    };
    try {
      if (editing) {
        await adminTrafficService.update({ token, id: editing.id, data });
        setMessage("Đã cập nhật thông tin tắc nghẽn.");
        reset(); await load();
      } else {
        await adminTrafficService.create({ token, data });
        navigate("/admin/events?type=traffic", {
          replace: true,
          state: {
            eventType: "traffic",
            resetSelection: true,
            successMessage: form.publish
              ? "Đã đăng đoạn tắc nghẽn và áp dụng vào tìm đường."
              : "Đã lưu bản nháp tắc nghẽn.",
          },
        });
      }
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  };

  const act = async (action, item) => {
    try {
      if (action === "delete" && !window.confirm(`Xóa đoạn tắc nghẽn “${item.title}”?`)) return;
      if (action === "publish") await adminTrafficService.publish({ token, id: item.id, revision: item.revision });
      if (action === "end") await adminTrafficService.end({ token, id: item.id, revision: item.revision });
      if (action === "delete") await adminTrafficService.remove({ token, id: item.id, revision: item.revision, reason: "Admin xóa từ trang quản trị" });
      setMessage(action === "publish" ? "Đã đăng đoạn tắc nghẽn." : action === "end" ? "Đã kết thúc ảnh hưởng." : "Đã xóa đoạn tắc nghẽn.");
      await load();
    } catch (error) { setMessage(error.message); }
  };

  const items = result?.data || [];
  const pagination = result?.pagination;

  return <div className={embedded ? "admin-embedded" : "admin-page"}>
    {(showForm || editing) && <section className="admin-card traffic-form-card">
      <div className="section-heading">
        <span className="section-kicker">TẮC NGHẼN GIAO THÔNG</span>
        <h1>{editing ? "Sửa thông tin tắc nghẽn" : "Tạo đoạn tắc nghẽn"}</h1>
        <p>Đánh dấu chính xác đoạn đường bị ảnh hưởng và mức tăng thời gian đi qua.</p>
      </div>
      <form onSubmit={submit} className="admin-form traffic-event-form">
        <fieldset>
          <legend>Thông tin cơ bản</legend>
          <label>Tên đoạn tắc nghẽn<input name="title" value={form.title} onChange={change} required maxLength={200} /></label>
          <label>Mô tả<textarea name="description" value={form.description} onChange={change} rows={3} /></label>
        </fieldset>

        <fieldset>
          <legend>Phạm vi ảnh hưởng</legend>
          <div className="route-searches">
            <section className="route-endpoint-group"><PlaceSearch label="Điểm đầu tắc nghẽn" placeholder="Ví dụ: Ngã Tư Vọng" buttonLabel="Tìm" onSelect={(place) => setEndpoint(0, place)} /><small>{points[0] ? `Đã chọn: ${points[0][1].toFixed(6)}, ${points[0][0].toFixed(6)}` : "Tìm kiếm hoặc bấm trên bản đồ"}</small></section>
            <section className="route-endpoint-group"><PlaceSearch label="Điểm cuối tắc nghẽn" placeholder="Ví dụ: 20 Đại La" buttonLabel="Tìm" onSelect={(place) => setEndpoint(1, place)} /><small>{points[1] ? `Đã chọn: ${points[1][1].toFixed(6)}, ${points[1][0].toFixed(6)}` : "Tìm kiếm hoặc bấm trên bản đồ"}</small></section>
          </div>
          <div className="map-instruction"><strong>Cách chọn:</strong> bấm điểm đầu rồi điểm cuối. Dải màu cam là hành lang thực tế theo số mét đã nhập.</div>
          <div className="avoidance-editor-map traffic-corridor-map">
            <MapContainer center={[21.0285, 105.835]} zoom={14} className="hanoi-map">
              <ResilientTileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="&copy; OpenStreetMap contributors" />
              <MapLifecycleController />
              <ScaleControl position="bottomleft" metric imperial={false} />
              <MapFocus points={points} />
              <Picker points={points} corridorWidth={corridorWidth} onChange={setPoints} />
            </MapContainer>
            <div className="map-legend"><span />Phạm vi chịu hệ số tắc nghẽn</div>
          </div>
          <div className="scope-summary">
            <div><span>Chiều dài đoạn</span><strong>{lengthMeters ? `${Math.round(lengthMeters).toLocaleString("vi-VN")} m` : "Chưa xác định"}</strong></div>
            <div><span>Phạm vi mỗi bên tim đường</span><strong>{corridorWidth || 0} m</strong></div>
            <div><span>Tổng bề rộng hiển thị</span><strong>{Number(corridorWidth || 0) * 2} m</strong></div>
          </div>
          <label>Phạm vi từ tim đường ra mỗi bên (m)
            <input type="number" min="5" max="200" value={corridorWidth} onChange={(event) => setCorridorWidth(event.target.value)} required />
            <small>Dùng để chọn các cạnh đường chịu ảnh hưởng; dải màu trên bản đồ thay đổi theo giá trị này.</small>
          </label>
          <div className="preset-row" aria-label="Gợi ý độ rộng">{[10, 15, 25, 50, 100, 200].map((value) => <button type="button" className={Number(corridorWidth) === value ? "active" : ""} key={value} onClick={() => setCorridorWidth(value)}>{value} m</button>)}</div>
        </fieldset>

        <fieldset>
          <legend>Mức ảnh hưởng và hiệu lực</legend>
          <div className="admin-form-grid">
            <label>Chiều ảnh hưởng<select name="direction" value={form.direction} onChange={change}><option value="both">Cả hai chiều</option><option value="forward">Điểm đầu → điểm cuối</option><option value="reverse">Điểm cuối → điểm đầu</option></select></label>
            <label>Mức độ<select name="severity" value={form.severity} onChange={change}><option value="slow">Đi chậm</option><option value="congested">Ùn tắc</option><option value="severe">Nghiêm trọng</option></select></label>
            <div className="multiplier-row">
              <div className="multiplier-input-group">
                <label>Hệ số thời gian
                  <input name="timeMultiplier" type="number" min="1.05" max="1000" step="0.05" value={form.timeMultiplier} onChange={change} required />
                  <small>Ví dụ ×20 nghĩa là 5 giây cơ sở sẽ được tính thành 100 giây. Có thể tự nhập đến ×1.000.</small>
                </label>
                <div className="preset-row multiplier-presets" aria-label="Chọn nhanh hệ số thời gian">{[1.5, 2, 3, 5, 10, 20, 50, 100].map((value) => <button type="button" className={Number(form.timeMultiplier) === value ? "active" : ""} key={value} onClick={() => setForm((current) => ({ ...current, timeMultiplier: value }))}>×{value}</button>)}</div>
              </div>
              <div className="multiplier-preview"><span>Thời gian mẫu 5 giây</span><strong>→ {Math.round(5 * Number(form.timeMultiplier || 0)).toLocaleString("vi-VN")} giây</strong></div>
            </div>
            <label>Bắt đầu<input type="datetime-local" name="validFrom" value={form.validFrom} onChange={change} required /></label>
            <label>Kết thúc<input type="datetime-local" name="validUntil" value={form.validUntil} onChange={change} required /></label>
          </div>
          <label>Căn cứ xác nhận<textarea name="evidence" value={form.evidence} onChange={change} rows={3} required /></label>
        </fieldset>

        {!editing && <label className="route-toggle"><input type="checkbox" name="publish" checked={form.publish} onChange={change} /><span><strong>Đăng và áp dụng ngay</strong><small>Bỏ chọn để chỉ lưu bản nháp.</small></span></label>}
        {message && <p className="form-message" role="status">{message}</p>}
        <div className="event-form-footer">
          <div className="event-form-footer-copy">
            <strong>{editing ? "Cập nhật sự kiện" : form.publish ? "Đăng và áp dụng ngay" : "Lưu để hoàn thiện sau"}</strong>
            <small>{editing ? "Các thay đổi sẽ được áp dụng sau khi lưu." : form.publish ? "Đoạn tắc nghẽn sẽ ảnh hưởng đến kết quả tìm đường." : "Sự kiện chưa hiển thị với người dùng khi còn là bản nháp."}</small>
          </div>
          <div className="admin-form-actions"><button type="submit" className="publish-button" disabled={busy}>{busy ? "Đang lưu…" : editing ? "Lưu thay đổi" : form.publish ? "Đăng đoạn tắc" : "Lưu bản nháp"}</button>{editing && <button type="button" className="draft-button" onClick={reset}>Hủy sửa</button>}</div>
        </div>
      </form>
    </section>}

    {showList && <section className="admin-panel traffic-list-panel">
      <div className="section-heading"><span className="section-kicker">DANH SÁCH</span><h2>Quản lý đoạn tắc nghẽn</h2><p>Tìm kiếm, lọc trạng thái và cập nhật các đoạn đang ảnh hưởng tới định tuyến.</p></div>
      <form className="admin-search" onSubmit={search}>
        <label htmlFor="traffic-keyword">Tìm đoạn tắc nghẽn</label>
        <div className="admin-search-row"><input id="traffic-keyword" type="search" placeholder="Tên hoặc mô tả đoạn tắc" maxLength={200} value={keyword} onChange={(event) => setKeyword(event.target.value)} /><button type="submit" className="refresh-button">Tìm kiếm</button></div>
      </form>
      <div className="admin-filters">
        <label>Công bố<select value={filters.published} onChange={(event) => changeFilter("published", event.target.value)}><option value="">Tất cả</option><option value="true">Đã đăng</option><option value="false">Bản nháp / đã kết thúc</option></select></label>
        <label>Mức độ<select value={filters.severity} onChange={(event) => changeFilter("severity", event.target.value)}><option value="">Tất cả</option><option value="slow">Đi chậm</option><option value="congested">Ùn tắc</option><option value="severe">Nghiêm trọng</option></select></label>
        <label>Số mục mỗi trang<select value={filters.limit} onChange={(event) => changeFilter("limit", Number(event.target.value))}><option value="10">10</option><option value="20">20</option><option value="50">50</option></select></label>
        <button type="button" className="refresh-button" onClick={() => load().catch((error) => setMessage(error.message))}>Tải lại</button>
      </div>
      {message && <p className="form-message" role="status">{message}</p>}
      <p className="result-count">Tổng cộng: <strong>{pagination?.total || 0}</strong> đoạn tắc nghẽn</p>
      {loadingList ? <div className="list-loading">Đang tải dữ liệu…</div> : <div className="admin-table-wrapper"><table className="admin-table"><thead><tr><th>Đoạn tắc</th><th>Mức độ</th><th>Hệ số</th><th>Hiệu lực</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td><strong>{item.title}</strong><small>{item.description}</small></td><td>{item.severity === "severe" ? "Nghiêm trọng" : item.severity === "slow" ? "Đi chậm" : "Ùn tắc"}</td><td><span className="multiplier-badge">×{item.timeMultiplier}</span></td><td>{new Date(item.validUntil).toLocaleString("vi-VN")}</td><td><span className={`status-badge ${item.endedAt ? "ended" : item.isPublished ? "published" : "draft"}`}>{item.endedAt ? "Đã kết thúc" : item.isPublished ? "Đã đăng" : "Nháp"}</span></td><td><div className="admin-actions"><button type="button" onClick={() => startEdit(item)}>Sửa</button>{!item.isPublished && !item.endedAt && <button type="button" onClick={() => act("publish", item)}>Đăng</button>}{item.isPublished && !item.endedAt && <button type="button" onClick={() => act("end", item)}>Kết thúc</button>}<button type="button" className="delete-button" onClick={() => act("delete", item)}>Xóa</button></div></td></tr>)}</tbody></table>{!items.length && <div className="empty-state">Không tìm thấy đoạn tắc nghẽn phù hợp.</div>}</div>}
      {pagination && <Pagination page={pagination.page} totalPages={pagination.pages} disabled={loadingList} onPageChange={(page) => setFilters((current) => ({ ...current, page }))} />}
    </section>}

  </div>;
}
