import { useCallback, useEffect, useState } from "react";
import { MapContainer, Marker, Polyline, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { useAuth } from "../contexts/authContextValue";
import { useLocation } from "react-router";
import adminTrafficService from "../services/adminTrafficService";
import PlaceSearch from "../components/PlaceSearch";

const localInput = (date) => { const d = new Date(date); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const initialFrom = localInput(new Date());
const initialUntil = localInput(Date.now() + 6 * 3600000);
function Picker({ points, onChange }) {
  useMapEvents({ click: (e) => onChange(points.length >= 2 ? [[e.latlng.lng, e.latlng.lat]] : [...points, [e.latlng.lng, e.latlng.lat]]) });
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

export default function AdminTrafficPage() {
  const { token } = useAuth();
  const location = useLocation();
  const sourceArticle = location.state?.sourceArticle || null;
  const [items, setItems] = useState([]); const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  const [points, setPoints] = useState([]); const [corridorWidth, setCorridorWidth] = useState(25);
  const [form, setForm] = useState({ title: sourceArticle?.title || "", description: sourceArticle?.summary || "", timeMultiplier: 1.5, severity: "congested", direction: "both", evidence: sourceArticle ? `Nguồn: ${sourceArticle.url}` : "", sourceArticleId: sourceArticle?.id || null, validFrom: initialFrom, validUntil: initialUntil, publish: true });
  const load = useCallback(async () => { const result = await adminTrafficService.list({ token }); setItems(result.data); }, [token]);
  useEffect(() => { load().catch((e) => setMessage(e.message)); }, [load]);
  const change = (e) => setForm((v) => ({ ...v, [e.target.name]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const setEndpoint = (index, place) => {
    if (index === 1 && !points[0]) {
      setMessage("Hãy chọn điểm đầu trước khi chọn điểm cuối.");
      return;
    }
    setPoints((current) => {
      const next = [...current];
      next[index] = place.coordinates;
      return next.filter(Boolean).slice(0, 2);
    });
    setMessage("");
  };
  const submit = async (e) => {
    e.preventDefault(); if (points.length !== 2) return setMessage("Hãy chọn đủ điểm đầu và điểm cuối tắc nghẽn."); setBusy(true); setMessage("");
    try {
      await adminTrafficService.create({ token, data: { ...form, start: points[0], end: points[1], corridorWidthMeters: Number(corridorWidth), timeMultiplier: Number(form.timeMultiplier), vehicleTypes: ["car", "motorcycle"] } });
      setMessage(form.publish ? "Đã đăng đoạn tắc nghẽn." : "Đã lưu bản nháp."); setForm((v) => ({ ...v, title: "", description: "", evidence: "" })); setPoints([]); await load();
    } catch (err) { setMessage(err.message); } finally { setBusy(false); }
  };
  return <main className="admin-page"><section className="admin-card"><h1>Quản lý tắc nghẽn giao thông</h1><p>Điểm đã đăng làm tăng thời gian của các cạnh trong bán kính, không cấm phương tiện đi qua.</p>
    <form onSubmit={submit} className="admin-form">
      <label>Tên điểm tắc nghẽn<input name="title" value={form.title} onChange={change} required maxLength={200} /></label>
      <label>Mô tả<textarea name="description" value={form.description} onChange={change} rows={2} /></label>
      <div className="route-searches">
        <section className="route-endpoint-group" aria-label="Tìm điểm đầu tắc nghẽn">
          <PlaceSearch
            label="Tìm điểm đầu tắc nghẽn"
            placeholder="Ví dụ: Ngã Tư Vọng"
            buttonLabel="Tìm"
            onSelect={(place) => setEndpoint(0, place)}
          />
          <small>{points[0] ? `Đã chọn: ${points[0][1].toFixed(6)}, ${points[0][0].toFixed(6)}` : "Hoặc bấm điểm đầu trên bản đồ"}</small>
        </section>
        <section className="route-endpoint-group" aria-label="Tìm điểm cuối tắc nghẽn">
          <PlaceSearch
            label="Tìm điểm cuối tắc nghẽn"
            placeholder="Ví dụ: 20 Đại La"
            buttonLabel="Tìm"
            onSelect={(place) => setEndpoint(1, place)}
          />
          <small>{points[1] ? `Đã chọn: ${points[1][1].toFixed(6)}, ${points[1][0].toFixed(6)}` : "Hoặc bấm điểm cuối trên bản đồ"}</small>
        </section>
      </div>
      <p><strong>Chọn trên bản đồ:</strong> bấm điểm đầu, sau đó bấm điểm cuối. Bấm lần thứ ba để chọn lại từ đầu.</p>
      <div className="avoidance-editor-map"><MapContainer center={[21.0285, 105.835]} zoom={14} className="hanoi-map"><TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="&copy; OpenStreetMap contributors" /><MapFocus points={points} /><Picker points={points} onChange={setPoints} /></MapContainer></div>
      <label>Độ rộng hành lang ảnh hưởng (m)<input type="number" min="5" max="200" value={corridorWidth} onChange={(e) => setCorridorWidth(e.target.value)} required /></label>
      <label>Chiều ảnh hưởng<select name="direction" value={form.direction} onChange={change}><option value="both">Cả hai chiều</option><option value="forward">Từ điểm đầu → điểm cuối</option><option value="reverse">Từ điểm cuối → điểm đầu</option></select></label>
      <label>Hệ số thời gian<select name="timeMultiplier" value={form.timeMultiplier} onChange={change}>{[1.2,1.5,2,3,5].map((v) => <option key={v} value={v}>×{v}</option>)}</select></label>
      <label>Mức độ<select name="severity" value={form.severity} onChange={change}><option value="slow">Đi chậm</option><option value="congested">Ùn tắc</option><option value="severe">Nghiêm trọng</option></select></label>
      <label>Bắt đầu<input type="datetime-local" name="validFrom" value={form.validFrom} onChange={change} required /></label>
      <label>Kết thúc<input type="datetime-local" name="validUntil" value={form.validUntil} onChange={change} required /></label>
      <label>Căn cứ xác nhận<textarea name="evidence" value={form.evidence} onChange={change} rows={3} required /></label>
      <label className="route-toggle"><input type="checkbox" name="publish" checked={form.publish} onChange={change} /><span><strong>Đăng và áp dụng ngay</strong><small>Bỏ chọn để chỉ lưu bản nháp.</small></span></label>
      <button type="submit" disabled={busy}>{busy ? "Đang lưu…" : form.publish ? "Đăng điểm tắc" : "Lưu bản nháp"}</button>
    </form>
  </section><section className="admin-card"><h2>Các đoạn đã tạo</h2>{message && <p>{message}</p>}<div className="admin-table"><table><thead><tr><th>Đoạn tắc</th><th>Chiều</th><th>Hệ số</th><th>Hiệu lực</th><th>Trạng thái</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td>{item.title}</td><td>{item.direction === "both" ? "Hai chiều" : item.direction === "forward" ? "Đầu → cuối" : "Cuối → đầu"}</td><td>×{item.timeMultiplier}</td><td>{new Date(item.validUntil).toLocaleString("vi-VN")}</td><td>{item.isPublished ? "Đã đăng" : "Nháp"}</td></tr>)}</tbody></table></div></section></main>;
}
