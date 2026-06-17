import { useState, useCallback } from 'react';

/**
 * Haversine distance in metres between two GPS points.
 */
const haversine = (lat1, lng1, lat2, lng2) => {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

/**
 * useGeofence — resolves current GPS position.
 * Returns { getLocation, locating }
 * getLocation() resolves with { lat, lng } or rejects with an error message.
 */
const useGeofence = () => {
  const [locating, setLocating] = useState(false);

  const getLocation = useCallback(() => {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject('Geolocation is not supported by your browser.');
        return;
      }
      setLocating(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setLocating(false);
          resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        },
        (err) => {
          setLocating(false);
          switch (err.code) {
            case err.PERMISSION_DENIED:
              reject('Location permission denied. Please allow location access in your browser settings.');
              break;
            case err.POSITION_UNAVAILABLE:
              reject('Location information is unavailable. Please check your GPS.');
              break;
            case err.TIMEOUT:
              reject('Location request timed out. Please try again.');
              break;
            default:
              reject('Unable to determine your location.');
          }
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    });
  }, []);

  return { getLocation, locating };
};

export { haversine };
export default useGeofence;
