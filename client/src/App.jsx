import { useEffect, useLayoutEffect, useRef, useState } from "react";

import FloodDetails from "./components/FloodDetails";
import BackNavigation from "./components/BackNavigation";
import HanoiMap from "./components/HanoiMap";
import PlaceSearch from "./components/PlaceSearch";
import RoutingPanel from "./components/RoutingPanel";
import floodService from "./services/floodService";

export default function App() {
  const [activePanel, setActivePanel] = useState("flood");
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [focus, setFocus] = useState(null);
  const [floodEvents, setFloodEvents] = useState([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [searchPosition, setSearchPosition] = useState(null);
  const [routeStart, setRouteStart] = useState(null);
  const [routeEnd, setRouteEnd] = useState(null);
  const [routePickMode, setRoutePickMode] = useState(null);
  const [routeResult, setRouteResult] = useState(null);
  const panelRef = useRef(null);
  const floodListScrollRef = useRef(0);
  const restoreFloodListScrollRef = useRef(false);

  useLayoutEffect(() => {
    if (
      selectedEvent ||
      !restoreFloodListScrollRef.current ||
      !panelRef.current
    )
      return;
    panelRef.current.scrollTop = floodListScrollRef.current;
    restoreFloodListScrollRef.current = false;
  }, [selectedEvent]);

  useEffect(() => {
    const controller = new AbortController();
    let refreshTimer;
    const loadFloodEvents = async (background = false) => {
      if (!background) setLoading(true);
      try {
        const result = await floodService.getFloodEvents({
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setFloodEvents(result.data);
        setTruncated(result.truncated);
        setError("");
        setSelectedEvent((previous) =>
          previous
            ? (result.data.find((event) => event.id === previous.id) ?? null)
            : null,
        );
      } catch (loadError) {
        if (!controller.signal.aborted)
          setError(
            background
              ? "Chưa cập nhật được dữ liệu. Đang giữ kết quả từ lần tải trước."
              : loadError.message,
          );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          refreshTimer = window.setTimeout(() => loadFloodEvents(true), 60_000);
        }
      }
    };
    loadFloodEvents();
    return () => {
      controller.abort();
      window.clearTimeout(refreshTimer);
    };
  }, [reloadKey]);

  const selectEvent = (event, fromMap = false) => {
    if (!selectedEvent && panelRef.current) {
      floodListScrollRef.current = panelRef.current.scrollTop;
    }
    setSelectedEvent(event);
    const coordinates = event.location?.coordinates;
    if (
      Array.isArray(coordinates) &&
      coordinates.length === 2 &&
      coordinates.every(Number.isFinite)
    ) {
      const [lng, lat] = coordinates;
      setFocus([lat, lng]);
    }
    if (fromMap && window.matchMedia("(max-width: 700px)").matches) {
      panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const closeEvent = () => {
    restoreFloodListScrollRef.current = true;
    setSelectedEvent(null);
  };

  const selectRoutePoint = ([lat, lng]) => {
    if (activePanel !== "route" || !routePickMode) return;
    const point = [lng, lat];
    if (routePickMode === "start") {
      setRouteStart(point);
      setRoutePickMode(routeEnd ? null : "end");
    } else {
      setRouteEnd(point);
      setRoutePickMode(null);
    }
    setRouteResult(null);
  };

  return (
    <div className="app">
      <main className="workspace">
        <aside className="sidebar" ref={panelRef}>
          <div
            className="workspace-tabs"
            role="tablist"
            aria-label="Chức năng bản đồ"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activePanel === "flood"}
              className={activePanel === "flood" ? "active" : ""}
              onClick={() => {
                setActivePanel("flood");
                setRoutePickMode(null);
              }}
            >
              Thông tin ngập
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activePanel === "route"}
              className={activePanel === "route" ? "active" : ""}
              onClick={() => {
                setActivePanel("route");
                setFocus(null);
              }}
            >
              Tìm đường
            </button>
          </div>

          {activePanel === "flood" ? (
            <>
              <PlaceSearch
                onSelect={(place) => {
                  const [lng, lat] = place.coordinates;
                  setSearchPosition({
                    coordinates: place.coordinates,
                    name: place.name,
                  });
                  setFocus([lat, lng]);
                  setSelectedEvent(null);
                }}
              />
              <div className="section-heading">
                <h1>Thông tin ngập</h1>
                <button
                  type="button"
                  className="refresh-button"
                  disabled={loading}
                  onClick={() => setReloadKey((value) => value + 1)}
                >
                  {loading ? "Đang tải…" : "Tải lại"}
                </button>
              </div>
              <div aria-live="polite" aria-busy={loading}>
                {error && (
                  <p className="error-message" role="alert">
                    {error}
                    {floodEvents.length > 0 &&
                      " Đang giữ dữ liệu từ lần tải trước."}
                  </p>
                )}
                {!loading && !error && floodEvents.length === 0 && (
                  <p className="notice">
                    Chưa có thông tin ngập hiện tại được công bố. Điều này không
                    có nghĩa khu vực không ngập.
                  </p>
                )}
                {truncated && (
                  <p className="notice">Đang hiển thị tối đa 100 địa điểm.</p>
                )}
              </div>
              {selectedEvent ? (
                <>
                  <BackNavigation className="back-button" onClick={closeEvent}>
                    Danh sách địa điểm
                  </BackNavigation>
                  <FloodDetails event={selectedEvent} onClose={closeEvent} />
                </>
              ) : (
                <div className="flood-list">
                  {floodEvents.map((event) => {
                    const receded =
                      event.latestObservation?.status === "receded";
                    return (
                      <button
                        type="button"
                        key={event.id}
                        className="flood-item"
                        onClick={() => selectEvent(event)}
                      >
                        <strong>{event.title}</strong>
                        <span>
                          {event.address || "Chưa có địa chỉ chi tiết"}
                        </span>
                        <small
                          className={`status-badge ${receded ? "receded" : "flooded"}`}
                        >
                          {receded ? "Đã rút" : "Đang ngập"}
                        </small>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <RoutingPanel
              start={routeStart}
              end={routeEnd}
              pickMode={routePickMode}
              onPickMode={setRoutePickMode}
              onRoute={setRouteResult}
              onStartPlace={(place) => {
                const [lng, lat] = place.coordinates;
                setRouteStart([lng, lat]);
                setRouteResult(null);
                setRoutePickMode(routeEnd ? null : "end");
                setFocus([lat, lng]);
              }}
              onEndPlace={(place) => {
                const [lng, lat] = place.coordinates;
                setRouteEnd([lng, lat]);
                setRouteResult(null);
                setRoutePickMode(null);
                setFocus([lat, lng]);
              }}
              onClear={() => {
                setRouteStart(null);
                setRouteEnd(null);
                setRoutePickMode(null);
                setRouteResult(null);
              }}
            />
          )}
        </aside>

        <section
          className="map-section"
          aria-label="Bản đồ ngập và tìm đường tại Hà Nội"
        >
          <HanoiMap
            floodEvents={floodEvents}
            floodRegions={
              routeResult?.flood_overlay?.active_regions?.features || []
            }
            selectedEventId={selectedEvent?.id}
            onEventSelect={(event) => selectEvent(event, true)}
            focus={focus}
            searchPosition={searchPosition}
            routeStart={routeStart}
            routeEnd={routeEnd}
            route={
              routeResult?.route
                ? {
                    ...routeResult.route,
                    properties: {
                      ...routeResult.route.properties,
                      snappedStart: routeResult.snapped_start?.position,
                      snappedEnd: routeResult.snapped_end?.position,
                    },
                  }
                : null
            }
            baselineRoute={routeResult?.baseline?.route}
            routingAreaActive={activePanel === "route"}
            pickingRoutePoint={
              activePanel === "route" && Boolean(routePickMode)
            }
            onMapClick={selectRoutePoint}
          />
          <div className="map-legend" aria-label="Chú giải">
            <span>
              <i className="legend-dot flooded" />
              Đang ngập
            </span>
            <span>
              <i className="legend-dot receded" />
              Đã rút
            </span>
            {activePanel === "route" && routeResult?.route && (
              <span>
                <i className="legend-line route" />
                Tuyến đường
              </span>
            )}
            {activePanel === "route" && routeResult?.flood_overlay && (
              <span>
                <i className="legend-dot flooded" />
                Vùng ngập cần tránh
              </span>
            )}
            {activePanel === "route" && (
              <span>
                <i className="legend-area" />
                Vùng khảo sát
              </span>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
