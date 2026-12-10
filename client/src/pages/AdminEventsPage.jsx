import { useLocation, useSearchParams } from "react-router";
import AdminFloodPage from "./AdminFloodPage";
import AdminTrafficPage from "./AdminTrafficPage";

export default function AdminEventsPage({ initialType = "flood" }) {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedType = searchParams.get("type");
  const type = requestedType === "traffic" || requestedType === "flood"
    ? requestedType
    : location.state?.eventType || initialType;
  const selectType = (nextType) => {
    setSearchParams({ type: nextType }, { replace: true });
    window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
  };

  return (
    <main className="admin-page admin-events-page">
      <header className="admin-heading">
        <div>
          <h1>Quản lý sự kiện giao thông</h1>
          <p>Điểm ngập và đoạn tắc nghẽn được quản lý tại cùng một nơi.</p>
        </div>
      </header>

      {location.state?.successMessage && (
        <p className="admin-success-message" role="status">{location.state.successMessage}</p>
      )}

      <div className="event-type-tabs" role="tablist" aria-label="Loại sự kiện">
        <button type="button" className={type === "flood" ? "active" : ""} onClick={() => selectType("flood")}>Ngập lụt</button>
        <button type="button" className={type === "traffic" ? "active" : ""} onClick={() => selectType("traffic")}>Tắc nghẽn</button>
      </div>

      {type === "flood" && <section className="event-group"><AdminFloodPage embedded /></section>}
      {type === "traffic" && <section className="event-group"><AdminTrafficPage embedded showForm={false} showList /></section>}
    </main>
  );
}
