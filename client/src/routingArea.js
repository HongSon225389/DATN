export const ROUTING_AREA = {
  // Administrative boundary envelope of Hanoi (OSM relation 1903516).
  west: 105.2889615,
  south: 20.5645154,
  east: 106.0200407,
  north: 21.3854176,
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
