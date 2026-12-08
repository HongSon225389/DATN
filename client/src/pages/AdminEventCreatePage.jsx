import { useState } from "react";
import { useLocation } from "react-router";
import AdminFloodCreatePage from "./AdminFloodCreatePage";
import AdminTrafficPage from "./AdminTrafficPage";

export default function AdminEventCreatePage({ initialType = "flood" }) {
  const location = useLocation();
  const [type, setType] = useState(location.state?.eventType || initialType);
  const selectType = (nextType) => {
    setType(nextType);
    window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
  };

  return (
    <main className="admin-page admin-events-page">
      <header className="admin-heading">
        <div>
          <h1>Tạo sự kiện giao thông</h1>
          <p>Chọn loại sự kiện cần tạo rồi nhập thông tin xác minh.</p>
        </div>
      </header>
      <div className="event-type-tabs" role="tablist" aria-label="Loại sự kiện cần tạo">
        <button type="button" className={type === "flood" ? "active" : ""} onClick={() => selectType("flood")}>Tạo điểm ngập</button>
        <button type="button" className={type === "traffic" ? "active" : ""} onClick={() => selectType("traffic")}>Tạo đoạn tắc nghẽn</button>
      </div>
      {type === "flood" ? <AdminFloodCreatePage embedded /> : <AdminTrafficPage embedded showForm showList={false} />}
    </main>
  );
}
