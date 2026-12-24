import { useEffect, useState } from "react";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api").replace(/\/+$/, "");

function FloodEvidenceImage({ eventId, index }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl;
    fetch(`${API_BASE_URL}/flood-events/${encodeURIComponent(eventId)}/images/${index}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("image");
        return response.blob();
      })
      .then((blob) => {
        if (!controller.signal.aborted) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      })
      .catch(() => {});
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [eventId, index]);
  return url ? <img className="flood-evidence-image" src={url} alt={`Ảnh hiện trường đã duyệt ${index + 1}`} /> : null;
}

const formatDateTime = (value) => {
  if (!value) return "Chưa rõ";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Chưa rõ";
  }

  return date.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
  });
};

const formatDepth = (observation) => {
  const min = observation?.depthMinCm;
  const max = observation?.depthMaxCm;

  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return "Chưa rõ";
  }

  return min === max ? `${min} cm` : `${min}–${max} cm`;
};

const trendLabels = {
  rising: "Nước đang dâng",
  falling: "Nước đang giảm",
  stable: "Mực nước ổn định",
};

const sourceLabels = {
  rainfall_model: "Mô hình mưa iHanoi (dự đoán tự động)",
  admin: "Admin tạo và xác minh",
  user_report: "Người dùng báo cáo – Admin đã duyệt",
  web_article: "Bài báo từ crawler – Admin đã duyệt",
};

export default function FloodDetails({ event, onClose }) {
  const observation = event.latestObservation;
  const receded = observation?.status === "receded";
  const trendText = trendLabels[observation?.trend];

  return (
    <section className="detail-card" aria-labelledby="flood-detail-title">
      <div className="section-heading">
        <h2 id="flood-detail-title">Chi tiết điểm ngập</h2>

        <button
          type="button"
          className="close-button"
          aria-label="Đóng chi tiết"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <h3>{event.title}</h3>

      <span className={`status-badge ${receded ? "receded" : "flooded"}`}>
        {receded ? "Đã rút" : "Đang ngập"}
      </span>

      <dl className="event-details">
        <div>
          <dt>Địa chỉ</dt>
          <dd>{event.address || "Chưa có địa chỉ chi tiết"}</dd>
        </div>

        <div>
          <dt>Độ sâu</dt>
          <dd>{formatDepth(observation)}</dd>
        </div>

        <div>
          <dt>Nguồn dữ liệu</dt>
          <dd>{sourceLabels[observation?.sourceType] || "Chưa rõ nguồn"}</dd>
        </div>

        {!receded && trendText && (
          <div>
            <dt>Diễn biến</dt>
            <dd>{trendText}</dd>
          </div>
        )}

        <div>
          <dt>Đăng lúc</dt>
          <dd>{formatDateTime(event.publishedAt)}</dd>
        </div>

        <div>
          <dt>Cập nhật tình trạng</dt>
          <dd>
            {formatDateTime(
              event.lastStatusPublishedAt || observation?.publishedAt,
            )}
          </dd>
        </div>
      </dl>

      {event.evidenceImages?.length > 0 && (
        <div className="flood-evidence">
          <h4>Ảnh hiện trường đã được duyệt</h4>
          <div className="flood-evidence-grid">
            {event.evidenceImages.map((image) => (
              <FloodEvidenceImage key={image.index} eventId={event.id} index={image.index} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
