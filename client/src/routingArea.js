export const ROUTING_AREA = {
  west: 105.8,
  south: 20.99,
  east: 105.85,
  north: 21.04,
};

export const ROUTING_AREA_BOUNDS = [
  [ROUTING_AREA.south, ROUTING_AREA.west],
  [ROUTING_AREA.north, ROUTING_AREA.east],
];

export const isInsideRoutingArea = (point) =>
  Array.isArray(point) &&
  point.length === 2 &&
  point[0] >= ROUTING_AREA.west &&
  point[0] <= ROUTING_AREA.east &&
  point[1] >= ROUTING_AREA.south &&
  point[1] <= ROUTING_AREA.north;
