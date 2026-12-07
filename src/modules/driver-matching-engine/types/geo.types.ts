export interface GeoCoordinate {
  latitude: number;
  longitude: number;
}

export interface GeographicBounds {
  northLatitude: number;
  southLatitude: number;
  eastLongitude: number;
  westLongitude: number;
}

export interface DriverLocationSnapshot extends GeoCoordinate {
  timestamp: number;
  headingDegrees?: number;
  speedMetersPerSecond?: number;
  accuracyMeters?: number;
  source?: 'app_device' | 'external_device';
}

export interface DistanceMeasurement {
  meters: number;
  kilometers: number;
}

export interface TravelTimeEstimate {
  durationSeconds: number;
  distanceMeters: number;
  fromCache: boolean;
  source: 'osrm_route_api' | 'haversine_approximation';
}
