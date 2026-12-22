import { useEffect } from "react";
import { CircleMarker, MapContainer, Polygon, Polyline, Tooltip, useMap, useMapEvents } from "react-leaflet";
import LocateControl from "./LocateControl";
import { MapLifecycleController, ResilientTileLayer } from "./MapResilience";
import { ROUTING_AREA_BOUNDS } from "../routingArea";

const HANOI_CENTER = [21.0285, 105.835];
const ROUTING_CENTER_ZOOM = 12;

function MapController({ focus }) {
  const map = useMap();
  const lat = focus?.[0];
  const lng = focus?.[1];
  useEffect(() => { if (Number.isFinite(lat) && Number.isFinite(lng)) map.flyTo([lat, lng], 16, { duration: 0.7 }); }, [lat, lng, map]);
  return null;
}

function MapClickController({ enabled, onClick }) {
  useMapEvents({ click(event) { if (enabled) onClick([event.latlng.lat, event.latlng.lng]); } });
  return null;
}

function RoutingAreaController({ enabled }) {
  const map = useMap();
  useEffect(() => {
    if (enabled) {
      map.setMaxBounds(ROUTING_AREA_BOUNDS);
      map.flyTo(HANOI_CENTER, ROUTING_CENTER_ZOOM, { duration: 0.7 });
    } else {
      map.setMaxBounds(null);
    }
  }, [enabled, map]);
  return null;
}

const routePositions = (feature) => {
  const coordinates = feature?.geometry?.coordinates;
  if (!Array.isArray(coordinates)) return [];
  return coordinates.filter((point) => Array.isArray(point) && point.length >= 2).map(([lng, lat]) => [lat, lng]);
};

export default function HanoiMap({ floodEvents = [], floodRegions = [], selectedEventId, onEventSelect, focus, searchPosition, routeStart, routeEnd, route, baselineRoute, routingAreaActive = false, pickingRoutePoint = false, onMapClick = () => {} }) {
  const routeLine = routePositions(route);
  const baselineLine = routePositions(baselineRoute);
  const snappedStart = route?.properties?.snappedStart;
  const snappedEnd = route?.properties?.snappedEnd;
  const displayedStart = snappedStart || routeStart;
  const displayedEnd = snappedEnd || routeEnd;
  return <MapContainer center={HANOI_CENTER} zoom={13} className="hanoi-map">
    <ResilientTileLayer
      url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      referrerPolicy="strict-origin-when-cross-origin"
      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    />
    <MapLifecycleController /><MapController focus={focus} /><RoutingAreaController enabled={routingAreaActive} /><MapClickController enabled={pickingRoutePoint} onClick={onMapClick} /><LocateControl />
    {baselineLine.length > 1 && <Polyline positions={baselineLine} pathOptions={{ color: "#64748b", weight: 5, opacity: 0.7, dashArray: "8 10" }} />}
    {routeLine.length > 1 && <Polyline positions={routeLine} pathOptions={{ color: "#1769d2", weight: 6, opacity: 0.9 }} />}
    {snappedStart && routeStart && <Polyline positions={[[routeStart[1], routeStart[0]],[snappedStart[1], snappedStart[0]]]} pathOptions={{ color: "#16856b", weight: 3, opacity: 0.8, dashArray: "5 7" }}><Tooltip>Đoạn nối từ địa điểm tới đường</Tooltip></Polyline>}
    {snappedEnd && routeEnd && <Polyline positions={[[routeEnd[1], routeEnd[0]],[snappedEnd[1], snappedEnd[0]]]} pathOptions={{ color: "#7c3aed", weight: 3, opacity: 0.8, dashArray: "5 7" }}><Tooltip>Đoạn nối từ đường tới địa điểm</Tooltip></Polyline>}
    {floodRegions.map((feature, index) => <Polygon key={feature.properties?.event_id || index} positions={(feature.geometry?.coordinates?.[0] || []).map(([lng, lat]) => [lat, lng])} pathOptions={{ color: "#dc3545", weight: 3, fillColor: "#dc3545", fillOpacity: .2 }}><Tooltip>Vùng ngập đang được tuyến tránh</Tooltip></Polygon>)}
    {displayedStart && <CircleMarker center={[displayedStart[1], displayedStart[0]]} radius={9} pathOptions={{ color: "#fff", weight: 3, fillColor: "#16856b", fillOpacity: 1 }}><Tooltip>{snappedStart ? "Điểm đi trên đường" : "Điểm đi"}</Tooltip></CircleMarker>}
    {displayedEnd && <CircleMarker center={[displayedEnd[1], displayedEnd[0]]} radius={9} pathOptions={{ color: "#fff", weight: 3, fillColor: "#7c3aed", fillOpacity: 1 }}><Tooltip>{snappedEnd ? "Điểm đến trên đường" : "Điểm đến"}</Tooltip></CircleMarker>}
    {searchPosition && <CircleMarker center={[searchPosition.coordinates[1], searchPosition.coordinates[0]]} radius={8} pathOptions={{ color: "#fff", weight: 3, fillColor: "#1769d2", fillOpacity: 1 }}><Tooltip>{searchPosition.name}</Tooltip></CircleMarker>}
    {floodEvents.map((event) => {
      const coordinates = event.location?.coordinates;
      if (!Array.isArray(coordinates) || coordinates.length !== 2 || !coordinates.every(Number.isFinite)) return null;
      const [lng, lat] = coordinates;
      if (lng < -180 || lng > 180 || lat < -90 || lat > 90) return null;
      const receded = event.latestObservation?.status === "receded";
      return <CircleMarker key={event.id} center={[lat, lng]} radius={selectedEventId === event.id ? 12 : 8} bubblingMouseEvents={false} pathOptions={{ color: "#fff", weight: 3, fillColor: receded ? "#d97706" : "#dc3545", fillOpacity: 1 }} eventHandlers={{ click: () => onEventSelect(event) }}><Tooltip>{event.title} · {receded ? "Đã rút" : "Đang ngập"}</Tooltip></CircleMarker>;
    })}
  </MapContainer>;
}
