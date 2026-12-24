import { useCallback, useEffect, useRef, useState } from "react";
import { CircleMarker, MapContainer, Polygon, Polyline, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { useNavigate } from "react-router";

import { useAuth } from "../contexts/authContextValue";
import adminAvoidanceService from "../services/adminAvoidanceService";
import adminFloodService from "../services/adminFloodService";
import { MapLifecycleController, ResilientTileLayer } from "../components/MapResilience";

function DrawingController({ coordinates, drawing, onAdd }) {
  const map = useMap();
  useEffect(() => { if (coordinates) map.setView([coordinates[1], coordinates[0]], 18); }, [coordinates, map]);
  useEffect(() => { const element = map.getContainer(); const old = element.style.cursor; if (drawing) element.style.cursor = "crosshair"; return () => { element.style.cursor = old; }; }, [drawing, map]);
  useMapEvents({ click(event) { if (drawing) onAdd([event.latlng.lng, event.latlng.lat]); } });
  return null;
}

export default function AdminAvoidancePage({ initialEvent = null, embedded = false }) {
  const { token, logout } = useAuth();
  const navigate = useNavigate();
  const pending = useRef(false);
  const [keyword, setKeyword] = useState("");
  const [events, setEvents] = useState([]);
  const [selected, setSelected] = useState(initialEvent);
  const [areas, setAreas] = useState([]);
  const [vertices, setVertices] = useState([]);
  const [drawing, setDrawing] = useState(false);
  const [hours, setHours] = useState(24);
  const [reason, setReason] = useState("");
  const [profiles, setProfiles] = useState(["car", "motorcycle"]);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [editingArea, setEditingArea] = useState(null);

  const handleError = useCallback((requestError) => {
    if ([401, 403].includes(requestError.status)) logout();
    else setError(requestError.message);
  }, [logout]);

  useEffect(() => {
    if (!selected) return undefined;
    const controller = new AbortController();
    adminAvoidanceService.list({ eventId: selected.id, token, signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setAreas(result.data); })
      .catch((requestError) => { if (!controller.signal.aborted) handleError(requestError); });
    return () => controller.abort();
  }, [selected, token, reloadKey, handleError]);

  const search = async (event) => {
    event.preventDefault(); if (pending.current) return;
    pending.current = true; setBusy(true); setError(""); setMessage("");
    try {
      const result = await adminFloodService.getFloodEvents({ token, q: keyword.trim(), mode: "current", published: "true", page: 1, limit: 20 });
      setEvents(result.data.filter((item) => item.latestObservation?.status === "flooded"));
      setSelected(null); setAreas([]); setVertices([]); setDrawing(false);
    } catch (requestError) { handleError(requestError); }
    finally { pending.current = false; setBusy(false); }
  };

  const save = async (event) => {
    event.preventDefault(); if (pending.current) return;
    if (!selected || vertices.length < 3 || !confirmed || drawing || !profiles.length) { setError("Hoàn tất vùng ít nhất 3 đỉnh, chọn phương tiện và xác nhận trước khi lưu"); return; }
    pending.current = true; setBusy(true); setError(""); setMessage("");
    try {
      const data = { vertices, hours, reason: reason.trim(), vehicleTypes: profiles };
      if (editingArea) await adminAvoidanceService.update({ id: editingArea.id, token, data: { ...data, revision: editingArea.revision } });
      else await adminAvoidanceService.create({ token, data: { ...data, floodEventId: selected.id, eventRevision: selected.revision } });
      navigate("/admin/events?type=flood", {
        replace: true,
        state: {
          eventType: "flood",
          resetSelection: true,
          successMessage: editingArea ? "Đã cập nhật vùng tránh; polygon cũ đã được thay thế." : "Đã lưu và bật vùng tránh. Các yêu cầu tìm đường mới sẽ sử dụng vùng này.",
        },
      });
    } catch (requestError) { handleError(requestError); }
    finally { pending.current = false; setBusy(false); }
  };

  const endArea = async (area) => {
    if (pending.current) return; pending.current = true; setBusy(true); setError("");
    try { await adminAvoidanceService.end({ id: area.id, revision: area.revision, token }); setReloadKey((value) => value + 1); setMessage("Đã kết thúc vùng tránh."); }
    catch (requestError) { handleError(requestError); }
    finally { pending.current = false; setBusy(false); }
  };

  const positions = vertices.map(([lng, lat]) => [lat, lng]);
  const editArea = (area) => {
    const ring = area.geometry.coordinates[0] || [];
    const closed = ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1];
    setEditingArea(area);
    setVertices(closed ? ring.slice(0, -1) : ring);
    setProfiles(area.vehicleTypes || []);
    setReason(area.reason || "");
    setHours(24);
    setDrawing(false); setConfirmed(false); setError("");
  };
  const toggleProfile = (profile) => setProfiles((current) => current.includes(profile) ? current.filter((item) => item !== profile) : [...current, profile]);

  const Wrapper = embedded ? "div" : "main";
  return <Wrapper className={embedded ? "embedded-avoidance" : "admin-page"}>
    <header className="admin-heading"><div>{embedded ? <h2>Tạo vùng tránh tại điểm ngập này</h2> : <h1>Vùng đường bị ngập</h1>}<p>{embedded ? "Vẽ trực tiếp phần đường cần tránh quanh điểm ngập đang xem." : "Chọn điểm ngập đã công bố, rồi vẽ đúng phần đường cần tránh."}</p></div></header>
    {error && <p className="error-message" role="alert">{error}</p>}
    {message && <p className="admin-success-message" role="status">{message}</p>}

    {!embedded && <section className="admin-panel">
      <form onSubmit={search}><label htmlFor="avoidance-search">Tìm điểm đang ngập đã công bố</label><div className="admin-search-row"><input id="avoidance-search" value={keyword} maxLength={200} required disabled={busy} onChange={(event) => setKeyword(event.target.value)} /><button type="submit" disabled={busy}>Tìm</button></div></form>
      <div className="review-event-list">{events.map((item) => <button type="button" key={item.id} className="review-event-option" disabled={busy} aria-pressed={selected?.id === item.id} onClick={() => { setSelected(item); setAreas([]); setVertices([]); setDrawing(false); setConfirmed(false); setReason(""); setError(""); }}><strong>{item.title}</strong><span>{item.address}</span></button>)}</div>
    </section>}

    {selected && <section className="admin-panel">
      <h2>{selected.title}</h2>
      {areas.length > 0 && <div className="avoidance-managed-top">
        <h3>Vùng tránh đang hoạt động</h3>
        {areas.map((area) => { const expired = new Date(area.reviewAt) <= new Date(); return <div className="location-card avoidance-managed-card" key={area.id}><p>{area.reason}</p><p>Phương tiện: {area.vehicleTypes?.join(", ")}</p><p>{expired ? "Đã tự ngừng áp dụng từ" : "Tự ngừng áp dụng lúc"}: {new Date(area.reviewAt).toLocaleString("vi-VN")}</p>{expired && <p className="field-help">Vùng vẫn được giữ lại để admin gia hạn, sửa hoặc kết thúc, nhưng không còn ảnh hưởng đến tìm đường.</p>}<div className="admin-form-actions"><button className="refresh-button" type="button" disabled={busy} onClick={() => editArea(area)}>{expired ? "Gia hạn / sửa vùng" : "Sửa vùng này"}</button><button className="danger-button" type="button" disabled={busy} onClick={() => endArea(area)}>Kết thúc vùng này</button></div></div>; })}
      </div>}
      {editingArea && <p className="admin-success-message">Đang sửa vùng hiện có. Khi lưu, polygon cũ sẽ được thay thế, không tạo vùng trùng.</p>}
      <p className="notice">Chấm đỏ là điểm thông tin. Bật vẽ rồi bấm lần lượt quanh đúng đoạn đường bị ngập; không bấm lại đỉnh đầu.</p>
      <div className="admin-form-actions">
        <button type="button" disabled={busy} onClick={() => { setDrawing((value) => !value); setConfirmed(false); }}>{drawing ? "Hoàn tất vẽ" : "Bật vẽ / thêm đỉnh"}</button>
        <button type="button" disabled={busy || !vertices.length} onClick={() => { setVertices((current) => current.slice(0, -1)); setConfirmed(false); }}>Bỏ đỉnh cuối</button>
        <button type="button" disabled={busy || !vertices.length} onClick={() => { setVertices([]); setConfirmed(false); }}>Xóa bản vẽ</button>
      </div>
      <p>{vertices.length} đỉnh · {drawing ? "Đang vẽ" : "Đã dừng vẽ"}</p>
      <div className="avoidance-editor-map"><MapContainer center={[21.0285, 105.835]} zoom={16} className="hanoi-map" doubleClickZoom={false}>
        <ResilientTileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
        <MapLifecycleController />
        <DrawingController coordinates={selected.location.coordinates} drawing={drawing && !busy} onAdd={(position) => { setVertices((current) => current.length < 100 ? [...current, position] : current); setConfirmed(false); }} />
        <CircleMarker center={[selected.location.coordinates[1], selected.location.coordinates[0]]} radius={8} interactive={false} pathOptions={{ color: "#dc3545" }} />
        {areas.map((area) => <Polygon key={area.id} positions={area.geometry.coordinates[0].map(([lng, lat]) => [lat, lng])} interactive={false} pathOptions={{ color: "#dc3545", fillOpacity: .18 }} />)}
        {positions.length >= 3 ? <Polygon positions={positions} interactive={false} pathOptions={{ color: "#7c3aed", fillOpacity: .2 }} /> : positions.length >= 2 ? <Polyline positions={positions} interactive={false} /> : null}
        {positions.map((position, index) => <CircleMarker key={`${position.join(",")}-${index}`} center={position} radius={4} interactive={false} pathOptions={{ color: "#7c3aed" }}><Tooltip permanent>{index + 1}</Tooltip></CircleMarker>)}
      </MapContainer></div>

      <form onSubmit={save} className="avoidance-form">
        <fieldset><legend>Phương tiện phải tránh</legend>{[["car", "Ô tô"], ["motorcycle", "Xe máy"], ["walking", "Đi bộ"]].map(([value, label]) => <label className="toggle-label" key={value}><input type="checkbox" checked={profiles.includes(value)} onChange={() => toggleProfile(value)} />{label}</label>)}</fieldset>
        <label htmlFor="avoidance-hours">Thời gian vùng tránh có hiệu lực</label><select id="avoidance-hours" value={hours} disabled={busy} onChange={(event) => setHours(Number(event.target.value))}>{[1, 6, 12, 24, 48].map((value) => <option key={value} value={value}>{value} giờ</option>)}</select>
        <small className="field-help">Hết thời gian này, vùng tự ngừng ảnh hưởng đến tìm đường. Admin có thể gia hạn, sửa hoặc kết thúc sớm.</small>
        <label htmlFor="avoidance-reason">Căn cứ xác định phạm vi *</label><textarea id="avoidance-reason" rows={3} required maxLength={1000} disabled={busy} value={reason} onChange={(event) => setReason(event.target.value)} />
        <small className="field-help">Mô tả nguồn hoặc dấu hiệu dùng để khoanh vùng. Nội dung được lưu cùng vùng tránh để admin rà soát về sau.</small>
        <div className="avoidance-confirm-actions">
          <label className="toggle-label avoidance-confirmation"><input type="checkbox" checked={confirmed} disabled={busy} onChange={(event) => setConfirmed(event.target.checked)} />Tôi đã kiểm tra polygon bao phủ đúng đoạn đường cần tránh.</label>
          <button className="avoidance-save-button" type="submit" disabled={busy || drawing || vertices.length < 3 || !confirmed || !profiles.length}>{busy ? "Đang xử lý…" : editingArea ? "Lưu thay đổi vùng tránh" : "Lưu và bật vùng tránh"}</button>
        </div>
      </form>
    </section>}
  </Wrapper>;
}
