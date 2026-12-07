export type GeographicCoordinate = { latitude: number; longitude: number };

export function serializeGeographicCoordinate(value: GeographicCoordinate): string {
  return `${value.latitude.toFixed(6)},${value.longitude.toFixed(6)}`;
}

export function assertFiniteGeographicCoordinate(value: GeographicCoordinate): void {
  if (!Number.isFinite(value.latitude) || !Number.isFinite(value.longitude)) {
    throw new Error(`Invalid geographic coordinate: ${JSON.stringify(value)}`);
  }
}

export function calculateDistanceKilometers(latitude1: number, longitude1: number, latitude2: number, longitude2: number): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const earthRadiusKilometers = 6371;
  const latitudeDifference = toRadians(latitude2 - latitude1);
  const longitudeDifference = toRadians(longitude2 - longitude1);
  const haversineArgument =
    Math.sin(latitudeDifference / 2) * Math.sin(latitudeDifference / 2) +
    Math.cos(toRadians(latitude1)) * Math.cos(toRadians(latitude2)) * Math.sin(longitudeDifference / 2) * Math.sin(longitudeDifference / 2);
  const centralAngle = 2 * Math.atan2(Math.sqrt(haversineArgument), Math.sqrt(1 - haversineArgument));
  return earthRadiusKilometers * centralAngle;
}

export function calculateBoundingBox(latitude: number, longitude: number, radiusKilometers: number): { north: number; south: number; east: number; west: number } {
  const latitudeDelta = (radiusKilometers / 6371) * (180 / Math.PI);
  const longitudeDelta = (radiusKilometers / 6371) * (180 / Math.PI) / Math.cos((latitude * Math.PI) / 180);
  return {
    north: latitude + latitudeDelta,
    south: latitude - latitudeDelta,
    east: longitude + longitudeDelta,
    west: longitude - longitudeDelta,
  };
}

export function metersToKilometers(meters: number): number {
  return meters / 1000;
}
