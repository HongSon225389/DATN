import { useEffect } from "react";
import { CircleMarker, MapContainer, Polygon, Polyline, Rectangle, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import LocateControl from "./LocateControl";
import { ROUTING_AREA_BOUNDS } from "../routingArea";

function MapController({ focus }) {
  const map = useMap();
  const lat = focus?.[0];
  const lng = focus?.[1];
  useEffect(() => { if (Number.isFinite(lat) && Number.isFinite(lng)) map.flyTo([lat, lng], 16, { duration: 0.7 }); }, [lat, lng, map, focus]);
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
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
      map.fitBounds(ROUTING_AREA_BOUNDS, { padding: [24, 24] });
      map.setMaxBounds(ROUTING_AREA_BOUNDS);
      map.options.maxBoundsViscosity = 1;
    } else {
      map.setMaxBounds(null);
      map.options.maxBoundsViscosity = 0;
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
  return <MapContainer center={[21.0285, 105.835]} zoom={13} className="hanoi-map">
    <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" referrerPolicy="strict-origin-when-cross-origin" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
    <MapController focus={focus} /><RoutingAreaController enabled={routingAreaActive} /><MapClickController enabled={pickingRoutePoint} onClick={onMapClick} /><LocateControl />
    {routingAreaActive && <Rectangle bounds={ROUTING_AREA_BOUNDS} pathOptions={{ color: "#1769d2", weight: 3, fillColor: "#1769d2", fillOpacity: 0.06, dashArray: "8 7" }}><Tooltip sticky>Vùng khảo sát routing hiện tại</Tooltip></Rectangle>}
    {baselineLine.length > 1 && <Polyline positions={baselineLine} pathOptions={{ color: "#64748b", weight: 5, opacity: 0.7, dashArray: "8 10" }} />}
    {routeLine.length > 1 && <Polyline positions={routeLine} pathOptions={{ color: "#1769d2", weight: 6, opacity: 0.9 }} />}
    {floodRegions.map((feature, index) => <Polygon key={feature.properties?.event_id || index} positions={(feature.geometry?.coordinates?.[0] || []).map(([lng, lat]) => [lat, lng])} pathOptions={{ color: "#dc3545", weight: 3, fillColor: "#dc3545", fillOpacity: .2 }}><Tooltip>Vùng ngập đang được tuyến tránh</Tooltip></Polygon>)}
    {routeStart && <CircleMarker center={[routeStart[1], routeStart[0]]} radius={9} pathOptions={{ color: "#fff", weight: 3, fillColor: "#16856b", fillOpacity: 1 }}><Tooltip>Điểm đi</Tooltip></CircleMarker>}
    {routeEnd && <CircleMarker center={[routeEnd[1], routeEnd[0]]} radius={9} pathOptions={{ color: "#fff", weight: 3, fillColor: "#7c3aed", fillOpacity: 1 }}><Tooltip>Điểm đến</Tooltip></CircleMarker>}
    {searchPosition && <CircleMarker center={[searchPosition.coordinates[1], searchPosition.coordinates[0]]} radius={8} pathOptions={{ color: "#fff", weight: 3, fillColor: "#1769d2", fillOpacity: 1 }}><Tooltip>{searchPosition.name}</Tooltip></CircleMarker>}
    {floodEvents.map((event) => {
      const coordinates = event.location?.coordinates;
      if (!Array.isArray(coordinates) || coordinates.length !== 2 || !coordinates.every(Number.isFinite)) return null;
      const [lng, lat] = coordinates;
      if (lng < -180 || lng > 180 || lat < -90 || lat > 90) return null;
      const receded = event.latestObservation?.status === "receded";
      return <CircleMarker key={event.id} center={[lat, lng]} radius={selectedEventId === event.id ? 12 : 8} bubblingMouseEvents={false} pathOptions={{ color: "#fff", weight: 3, fillColor: receded ? "#16856b" : "#dc3545", fillOpacity: 1 }} eventHandlers={{ click: () => onEventSelect(event) }}><Tooltip>{event.title} · {receded ? "Đã rút" : "Đang ngập"}</Tooltip></CircleMarker>;
    })}
  </MapContainer>;
}
