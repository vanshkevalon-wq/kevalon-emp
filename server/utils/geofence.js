/**
 * Haversine formula — returns distance in metres between two GPS points.
 */
const haversineDistance = (lat1, lng1, lat2, lng2) => {
  const R = 6371000; // Earth radius in metres
  const toRad = (deg) => (deg * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c; // metres
};

/**
 * Check if a given lat/lng is within the office geofence.
 * Returns { allowed: boolean, distance: number, radius: number }
 */
const checkGeofence = (empLat, empLng) => {
  const officeLat = parseFloat(process.env.OFFICE_LAT);
  const officeLng = parseFloat(process.env.OFFICE_LNG);
  const radius = parseFloat(process.env.OFFICE_RADIUS_METERS) || 100;

  const distance = haversineDistance(officeLat, officeLng, empLat, empLng);

  return {
    allowed: distance <= radius,
    distance: Math.round(distance),
    radius,
  };
};

module.exports = { haversineDistance, checkGeofence };
