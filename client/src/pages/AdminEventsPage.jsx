import { useState } from "react";
import { useLocation } from "react-router";
import AdminFloodPage from "./AdminFloodPage";
import AdminTrafficPage from "./AdminTrafficPage";

export default function AdminEventsPage({ initialType = "all" }) {
  const location = useLocation();
  const [type, setType] = useState(location.state?.eventType || initialType);

  return (
    <main className="admin-page admin-events-page">
      <header className="admin-heading">
        <div>
          <h1>Quản lý sự kiện giao thông</h1>
          <p>Điểm ngập và đoạn tắc nghẽn được quản lý tại cùng một nơi.</p>
        </div>
      </header>

      <div className="event-type-tabs" role="tablist" aria-label="Loại sự kiện">
        <button type="button" className={type === "all" ? "active" : ""} onClick={() => setType("all")}>Tất cả</button>
        <button type="button" className={type === "flood" ? "active" : ""} onClick={() => setType("flood")}>Ngập lụt</button>
        <button type="button" className={type === "traffic" ? "active" : ""} onClick={() => setType("traffic")}>Tắc nghẽn</button>
      </div>

      {(type === "all" || type === "flood") && <section className="event-group"><AdminFloodPage embedded /></section>}
      {(type === "all" || type === "traffic") && <section className="event-group"><AdminTrafficPage embedded showForm={false} showList /></section>}
    </main>
  );
}
