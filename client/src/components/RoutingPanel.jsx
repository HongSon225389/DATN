import { useMemo, useState } from "react";

import routingService from "../services/routingService";
import PlaceSearch from "./PlaceSearch";
import { isInsideRoutingArea } from "../routingArea";

const formatPoint = (point) =>
  point ? `${point[1].toFixed(6)}, ${point[0].toFixed(6)}` : "Chưa chọn";

const formatDuration = (seconds) => {
  if (!Number.isFinite(seconds)) return "Chưa xác định";
  const minutes = Math.ceil(seconds / 60);
  return minutes < 60
    ? `${minutes} phút`
    : `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`;
};

const currentLocalMinute = () => {
  const now = new Date();
  now.setSeconds(0, 0);
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 16);
};

const formatScheduleTime = (value, rounding = "none") => {
  if (!value) return "Chưa xác định";
  const date = new Date(value);
  if (rounding === "ceil" && (date.getSeconds() > 0 || date.getMilliseconds() > 0)) {
    date.setMinutes(date.getMinutes() + 1, 0, 0);
  } else if (rounding === "floor") {
    date.setSeconds(0, 0);
  }
  if (Number.isNaN(date.getTime())) return "Chưa xác định";
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);
};

export default function RoutingPanel({
  start,
  end,
  pickMode,
  onPickMode,
  onClear,
  onRoute,
  onStartPlace,
  onEndPlace,
}) {
  const [profile, setProfile] = useState("car");
  const [weight, setWeight] = useState("distance");
  const [avoidFlood, setAvoidFlood] = useState(false);
  const [useTraffic, setUseTraffic] = useState(true);
  const [scheduleMode, setScheduleMode] = useState("none");
  const [scheduleAt, setScheduleAt] = useState(currentLocalMinute);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  const canSubmit = useMemo(
    () => start && end && !loading && (scheduleMode === "none" || scheduleAt),
    [start, end, loading, scheduleMode, scheduleAt],
  );

  const submit = async (event) => {
    event.preventDefault();
    if (!canSubmit) return;

    if (!isInsideRoutingArea(start) || !isInsideRoutingArea(end)) {
      setError("Điểm đi hoặc điểm đến nằm ngoài phạm vi hỗ trợ tại Hà Nội.");
      return;
    }

    if (scheduleMode === "depart_at") {
      const selected = new Date(scheduleAt);
      const now = new Date();
      now.setSeconds(0, 0);
      if (!Number.isFinite(selected.getTime()) || selected < now) {
        setError(
          "Không thể tìm lịch trình khởi hành trong quá khứ. Hãy chọn thời gian hiện tại hoặc tương lai.",
        );
        return;
      }
    }

    setLoading(true);
    setError("");
    setResult(null);

    try {
      const route = await routingService.findRoute({
        profile,
        start,
        end,
        weight,
        avoidFlood,
        useTraffic,
        scheduleMode,
        scheduleAt,
      });

      if (route.state !== "found") {
        const labels = {
          coverage_incomplete:
            "Dữ liệu đường đi cho phương tiện này đang được cập nhật. Vui lòng chọn tuyến khác.",
          snap_not_found:
            "Không tìm thấy đường đi. Vui lòng chọn lại điểm đi, điểm đến hoặc phương tiện di chuyển.",
          same_snapped_node:
            "Hai điểm đang nối vào cùng một vị trí trên đường.",
          same_attachment:
            "Hai điểm quá gần nhau và cùng nối vào một vị trí trên đường. Hãy chọn lại hai điểm khác nhau.",
          no_route: "Không tìm thấy đường đi. Vui lòng chọn lại điểm đi, điểm đến hoặc phương tiện di chuyển.",
          search_limit:
            "Tuyến quá dài hoặc phức tạp, bộ tìm đường đã đạt giới hạn xử lý",
          endpoint_blocked_by_flood:
            "Điểm đi hoặc đến nằm trên đoạn bị chặn do ngập",
        };
        throw new Error(labels[route.state] || "Không tìm thấy tuyến phù hợp");
      }

      if (route.schedule?.state === "unavailable" && route.schedule?.message) {
        if (scheduleMode === "arrive_by") {
          const travelMinutes = Math.ceil(route.base_time_seconds / 60);
          const requestedArrival = new Date(scheduleAt);
          const remainingMinutes = Math.max(
            0,
            Math.floor((requestedArrival.getTime() - Date.now()) / 60_000),
          );
          throw new Error(
            `Không thể đến đúng giờ. Tuyến đường cần khoảng ${travelMinutes} phút nhưng chỉ còn ${remainingMinutes} phút. Vui lòng chọn giờ đến muộn hơn.`,
          );
        }
        throw new Error(route.schedule.message);
      }

      setResult(route);
      onRoute(route);
    } catch (requestError) {
      setError(requestError.message);
      onRoute(null);
    } finally {
      setLoading(false);
    }
  };

  const clear = () => {
    setResult(null);
    setError("");
    onClear();
  };

  const selectSearchedPlace = (place, onSelect) => {
    if (!isInsideRoutingArea(place.coordinates)) {
      setError(
        "Địa điểm này nằm ngoài phạm vi hỗ trợ tại Hà Nội. Hãy chọn địa điểm khác trong khu vực hiển thị.",
      );
      return;
    }
    setError("");
    onSelect(place);
  };

  return (
    <form className="routing-panel" onSubmit={submit}>
      <div className="section-heading">
        <h1>Tìm đường</h1>
        <button type="button" className="compact-button" onClick={clear}>
          Xóa
        </button>
      </div>

      <p className="route-hint">
        Tìm theo địa chỉ hoặc chọn trực tiếp từng điểm trên bản đồ.
      </p>
      <p className="route-coverage-note">
        Chỉ chọn điểm nằm trong phạm vi Hà Nội đang hiển thị trên bản đồ.
      </p>

      <div className="route-searches">
        <section className="route-endpoint-group" aria-label="Chọn điểm đi">
          <PlaceSearch
            label="Tìm điểm đi"
            placeholder="Ví dụ: Phố Lãn Ông"
            buttonLabel="Tìm"
            onSelect={(place) => selectSearchedPlace(place, onStartPlace)}
          />
          <span className="route-choice">hoặc</span>
          <button
            type="button"
            className={`route-point ${pickMode === "start" ? "active" : ""}`}
            onClick={() => onPickMode("start")}
          >
            <span className="route-dot start" />
            <span>
              <strong>
                {start ? "Điểm đi đã chọn" : "Chọn điểm đi trên bản đồ"}
              </strong>
              <small>{formatPoint(start)}</small>
            </span>
          </button>
        </section>

        <section className="route-endpoint-group" aria-label="Chọn điểm đến">
          <PlaceSearch
            label="Tìm điểm đến"
            placeholder="Ví dụ: Phố Hàng Thiếc"
            buttonLabel="Tìm"
            onSelect={(place) => selectSearchedPlace(place, onEndPlace)}
          />
          <span className="route-choice">hoặc</span>
          <button
            type="button"
            className={`route-point ${pickMode === "end" ? "active" : ""}`}
            onClick={() => onPickMode("end")}
          >
            <span className="route-dot end" />
            <span>
              <strong>
                {end ? "Điểm đến đã chọn" : "Chọn điểm đến trên bản đồ"}
              </strong>
              <small>{formatPoint(end)}</small>
            </span>
          </button>
        </section>
      </div>

      <label className="route-field">
        Phương tiện
        <select
          value={profile}
          onChange={(event) => setProfile(event.target.value)}
        >
          <option value="car">Ô tô</option>
          <option value="motorcycle">Xe máy</option>
          <option value="walking">Đi bộ</option>
        </select>
      </label>

      <label className="route-field">
        Ưu tiên
        <select
          value={weight}
          onChange={(event) => setWeight(event.target.value)}
        >
          <option value="distance">Đường ngắn nhất</option>
          <option value="time">Thời gian ngắn nhất</option>
        </select>
      </label>

      <label className="route-field">
        Lịch trình
        <select
          value={scheduleMode}
          onChange={(event) => setScheduleMode(event.target.value)}
        >
          <option value="none">Không chọn thời gian</option>
          <option value="depart_at">Khởi hành lúc</option>
          <option value="arrive_by">Muốn đến lúc</option>
        </select>
      </label>

      {scheduleMode !== "none" && (
        <label className="route-field">
          Ngày giờ (UTC+7)
          <input
            type="datetime-local"
            value={scheduleAt}
            min={currentLocalMinute()}
            onChange={(event) => setScheduleAt(event.target.value)}
            required
          />
        </label>
      )}

      <label className="route-toggle">
        <input
          type="checkbox"
          checked={avoidFlood}
          onChange={(event) => setAvoidFlood(event.target.checked)}
        />
        <span>
          <strong>Tránh vùng ngập đã duyệt</strong>
          <small>Chỉ áp dụng polygon thật đã được admin xác minh.</small>
        </span>
      </label>

      <label className="route-toggle">
        <input
          type="checkbox"
          checked={useTraffic}
          onChange={(event) => setUseTraffic(event.target.checked)}
        />
        <span>
          <strong>Tính theo tắc nghẽn đã duyệt</strong>
          <small>
            Tính lại tuyến theo thời gian ảnh hưởng trên các đoạn đang tắc.
          </small>
        </span>
      </label>

      <button type="submit" className="route-submit" disabled={!canSubmit}>
        {loading ? "Đang tìm đường…" : "Tìm đường"}
      </button>

      {error && (
        <p className="route-notice" role="alert">
          {error}
        </p>
      )}

      {result && (
        <section className="route-result" aria-live="polite">
          <strong>Đã tìm thấy tuyến</strong>
          <dl>
            <div>
              <dt>Quãng đường</dt>
              <dd>{(result.length_m / 1000).toFixed(2)} km</dd>
            </div>
            <div>
              <dt>Thời gian cơ sở</dt>
              <dd>{formatDuration(result.base_time_seconds)}</dd>
            </div>
            <div>
              <dt>Phương thức</dt>
              <dd>{result.flood_overlay ? "Tránh ngập" : "Thông thường"}</dd>
            </div>
          </dl>
          {result.schedule?.state === "estimated" && (
            <>
              <dl>
                <div>
                  <dt>Khởi hành dự kiến</dt>
                  <dd>
                    {formatScheduleTime(
                      result.schedule.estimated_departure,
                      scheduleMode === "arrive_by" ? "floor" : "none",
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Đến nơi dự kiến</dt>
                  <dd>
                    {formatScheduleTime(
                      result.schedule.estimated_arrival,
                      scheduleMode === "depart_at" ? "ceil" : "none",
                    )}
                  </dd>
                </div>
              </dl>
              <p className="route-note">
                Thời gian dự kiến được tính theo dữ liệu hiện tại và có thể thay
                đổi khi di chuyển.
              </p>
            </>
          )}
        </section>
      )}
    </form>
  );
}
