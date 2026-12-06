import { useCallback, useEffect, useState } from "react";
import { MapContainer, Marker, Polyline, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { useLocation } from "react-router";
import { useAuth } from "../contexts/authContextValue";
import adminTrafficService from "../services/adminTrafficService";
import PlaceSearch from "../components/PlaceSearch";

const localInput = (date) => {
  const value = new Date(date); value.setMinutes(value.getMinutes() - value.getTimezoneOffset());
  return value.toISOString().slice(0, 16);
};
const emptyForm = (source) => ({
  title: source?.title || "", description: source?.summary || "", timeMultiplier: 1.5,
  severity: "congested", direction: "both", evidence: source ? `Nguồn: ${source.url}` : "",
  sourceArticleId: source?.id || null, validFrom: localInput(new Date()),
  validUntil: localInput(Date.now() + 6 * 3600000), publish: true,
});

function Picker({ points, onChange }) {
  useMapEvents({ click: (event) => onChange(points.length >= 2 ? [[event.latlng.lng, event.latlng.lat]] : [...points, [event.latlng.lng, event.latlng.lat]]) });
  return <>{points.map((point, index) => <Marker key={`${point[0]}-${point[1]}-${index}`} position={[point[1], point[0]]} />)}{points.length === 2 && <Polyline positions={points.map((point) => [point[1], point[0]])} pathOptions={{ color: "#ea580c", weight: 8, opacity: 0.65 }} />}</>;
}
function MapFocus({ points }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 1) map.flyTo([points[0][1], points[0][0]], Math.max(map.getZoom(), 16));
    if (points.length === 2) map.fitBounds(points.map((point) => [point[1], point[0]]), { padding: [60, 60], maxZoom: 17 });
  }, [map, points]);
  return null;
}

export default function AdminTrafficPage({ showForm = true, showList = true, embedded = false }) {
  const { token } = useAuth();
  const location = useLocation();
  const sourceArticle = location.state?.sourceArticle || null;
  const [items, setItems] = useState([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [points, setPoints] = useState([]);
  const [corridorWidth, setCorridorWidth] = useState(25);
  const [form, setForm] = useState(() => emptyForm(sourceArticle));
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    if (!showList) return;
    const result = await adminTrafficService.list({ token, limit: 100 });
    // The list is external API state and is intentionally synchronized after loading.
    // oxlint-disable-next-line react/set-state-in-effect
    setItems(result.data);
  }, [token, showList]);
  useEffect(() => { load().catch((error) => setMessage(error.message)); }, [load]);

  const change = (event) => setForm((value) => ({ ...value, [event.target.name]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));
  const setEndpoint = (index, place) => {
    if (index === 1 && !points[0]) return setMessage("Hãy chọn điểm đầu trước khi chọn điểm cuối.");
    setPoints((current) => { const next = [...current]; next[index] = place.coordinates; return next.filter(Boolean).slice(0, 2); });
    setMessage("");
  };
  const reset = () => { setForm(emptyForm(sourceArticle)); setPoints([]); setCorridorWidth(25); setEditing(null); };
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
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const submit = async (event) => {
    event.preventDefault();
    if (points.length !== 2) return setMessage("Hãy chọn đủ điểm đầu và điểm cuối tắc nghẽn.");
    setBusy(true); setMessage("");
    const data = { ...form, start: points[0], end: points[1], corridorWidthMeters: Number(corridorWidth), timeMultiplier: Number(form.timeMultiplier), vehicleTypes: ["car", "motorcycle"], ...(editing ? { revision: editing.revision } : {}) };
    try {
      if (editing) await adminTrafficService.update({ token, id: editing.id, data });
      else await adminTrafficService.create({ token, data });
      setMessage(editing ? "Đã cập nhật thông tin tắc nghẽn." : form.publish ? "Đã đăng đoạn tắc nghẽn." : "Đã lưu bản nháp.");
      reset(); await load();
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

  return <div className={embedded ? "admin-embedded" : "admin-page"}>
    {(showForm || editing) && <section className="admin-card">
      <h1>{editing ? "Sửa thông tin tắc nghẽn" : "Tạo đoạn tắc nghẽn giao thông"}</h1>
      <p>Đoạn đã đăng làm tăng thời gian đi qua, không cấm phương tiện như vùng tránh ngập.</p>
      <form onSubmit={submit} className="admin-form">
        <label>Tên đoạn tắc nghẽn<input name="title" value={form.title} onChange={change} required maxLength={200} /></label>
        <label>Mô tả<textarea name="description" value={form.description} onChange={change} rows={2} /></label>
        <div className="route-searches">
          <section className="route-endpoint-group"><PlaceSearch label="Tìm điểm đầu tắc nghẽn" placeholder="Ví dụ: Ngã Tư Vọng" buttonLabel="Tìm" onSelect={(place) => setEndpoint(0, place)} /><small>{points[0] ? `Đã chọn: ${points[0][1].toFixed(6)}, ${points[0][0].toFixed(6)}` : "Hoặc bấm điểm đầu trên bản đồ"}</small></section>
          <section className="route-endpoint-group"><PlaceSearch label="Tìm điểm cuối tắc nghẽn" placeholder="Ví dụ: 20 Đại La" buttonLabel="Tìm" onSelect={(place) => setEndpoint(1, place)} /><small>{points[1] ? `Đã chọn: ${points[1][1].toFixed(6)}, ${points[1][0].toFixed(6)}` : "Hoặc bấm điểm cuối trên bản đồ"}</small></section>
        </div>
        <p><strong>Chọn trên bản đồ:</strong> bấm điểm đầu rồi điểm cuối; lần bấm thứ ba sẽ chọn lại.</p>
        <div className="avoidance-editor-map"><MapContainer center={[21.0285, 105.835]} zoom={14} className="hanoi-map"><TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="&copy; OpenStreetMap contributors" /><MapFocus points={points} /><Picker points={points} onChange={setPoints} /></MapContainer></div>
        <label>Độ rộng hành lang ảnh hưởng (m)<input type="number" min="5" max="200" value={corridorWidth} onChange={(event) => setCorridorWidth(event.target.value)} required /></label>
        <label>Chiều ảnh hưởng<select name="direction" value={form.direction} onChange={change}><option value="both">Cả hai chiều</option><option value="forward">Điểm đầu → điểm cuối</option><option value="reverse">Điểm cuối → điểm đầu</option></select></label>
        <label>Hệ số thời gian<input name="timeMultiplier" type="number" list="traffic-multiplier-options" min="1.05" max="10" step="0.05" value={form.timeMultiplier} onChange={change} required /><datalist id="traffic-multiplier-options">{[1.2, 1.5, 2, 3, 5].map((value) => <option key={value} value={value}>×{value}</option>)}</datalist><small>Chọn gợi ý hoặc tự nhập từ 1,05 đến 10.</small></label>
        <label>Mức độ<select name="severity" value={form.severity} onChange={change}><option value="slow">Đi chậm</option><option value="congested">Ùn tắc</option><option value="severe">Nghiêm trọng</option></select></label>
        <label>Bắt đầu<input type="datetime-local" name="validFrom" value={form.validFrom} onChange={change} required /></label>
        <label>Kết thúc<input type="datetime-local" name="validUntil" value={form.validUntil} onChange={change} required /></label>
        <label>Căn cứ xác nhận<textarea name="evidence" value={form.evidence} onChange={change} rows={3} required /></label>
        {!editing && <label className="route-toggle"><input type="checkbox" name="publish" checked={form.publish} onChange={change} /><span><strong>Đăng và áp dụng ngay</strong><small>Bỏ chọn để chỉ lưu bản nháp.</small></span></label>}
        <div className="admin-form-actions"><button type="submit" disabled={busy}>{busy ? "Đang lưu…" : editing ? "Lưu thay đổi" : form.publish ? "Đăng đoạn tắc" : "Lưu bản nháp"}</button>{editing && <button type="button" className="draft-button" onClick={reset}>Hủy sửa</button>}</div>
      </form>
    </section>}
    {message && <p className="admin-success-message" role="status">{message}</p>}
    {showList && <section className="admin-card"><h2>Các đoạn tắc nghẽn</h2><div className="admin-table-wrapper"><table className="admin-table"><thead><tr><th>Đoạn tắc</th><th>Mức độ</th><th>Hệ số</th><th>Hiệu lực</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td><strong>{item.title}</strong><small>{item.description}</small></td><td>{item.severity === "severe" ? "Nghiêm trọng" : item.severity === "slow" ? "Đi chậm" : "Ùn tắc"}</td><td>×{item.timeMultiplier}</td><td>{new Date(item.validUntil).toLocaleString("vi-VN")}</td><td>{item.endedAt ? "Đã kết thúc" : item.isPublished ? "Đã đăng" : "Nháp"}</td><td><div className="admin-actions"><button type="button" onClick={() => startEdit(item)}>Sửa</button>{!item.isPublished && !item.endedAt && <button type="button" onClick={() => act("publish", item)}>Đăng</button>}{item.isPublished && !item.endedAt && <button type="button" onClick={() => act("end", item)}>Kết thúc</button>}<button type="button" className="delete-button" onClick={() => act("delete", item)}>Xóa</button></div></td></tr>)}</tbody></table>{!items.length && <p>Chưa có đoạn tắc nghẽn.</p>}</div></section>}
  </div>;
}
