/**
 * geo.js
 * -------------------------------------------------------------------------
 * Reusable Geolocation API wrappers and geographic math utilities.
 * Uses real browser GPS (navigator.geolocation) — never generates fake GPS.
 */

const GEO_OPTIONS = {
  enableHighAccuracy: true,
  timeout: 15000,
  maximumAge: 0
};

/**
 * Checks if the browser supports the Geolocation API.
 * @returns {boolean}
 */
export function isGeolocationSupported() {
  return typeof navigator !== "undefined" && "geolocation" in navigator;
}

/**
 * Continuously watches the device's real GPS position.
 * @param {(coords: GeolocationPosition) => void} onSuccess
 * @param {(error: GeolocationPositionError | Error) => void} onError
 * @returns {number | null} watchId
 */
export function watchDevicePosition(onSuccess, onError) {
  if (!isGeolocationSupported()) {
    onError(new Error("Geolocation API is not supported by this browser."));
    return null;
  }
  return navigator.geolocation.watchPosition(onSuccess, onError, GEO_OPTIONS);
}

/**
 * Stops watching a previously started geolocation watchId.
 * @param {number | null} watchId
 */
export function clearDeviceWatch(watchId) {
  if (watchId !== null && isGeolocationSupported()) {
    navigator.geolocation.clearWatch(watchId);
  }
}

/**
 * Requests a single real GPS position fix.
 * @param {(pos: GeolocationPosition) => void} onSuccess
 * @param {(error: GeolocationPositionError | Error) => void} onError
 */
export function getSingleDevicePosition(onSuccess, onError) {
  if (!isGeolocationSupported()) {
    onError(new Error("Geolocation API is not supported by this browser."));
    return;
  }
  navigator.geolocation.getCurrentPosition(onSuccess, onError, GEO_OPTIONS);
}

/**
 * Calculates distance in kilometers between two coordinates using Haversine formula.
 * @param {number} lat1
 * @param {number} lon1
 * @param {number} lat2
 * @param {number} lon2
 * @returns {number} Distance in kilometers
 */
export function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  const EARTH_RADIUS_KM = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Formats distance cleanly in meters (< 1 km) or kilometers.
 * @param {number} km
 * @returns {string}
 */
export function formatDistance(km) {
  if (km < 1) {
    return `${Math.round(km * 1000)} m`;
  }
  return `${km.toFixed(2)} km`;
}

/**
 * Formats latitude or longitude to 6 decimal places.
 * @param {number | null | undefined} value
 * @returns {string}
 */
export function formatCoord(value) {
  return typeof value === "number" ? value.toFixed(6) : "—";
}

/**
 * Maps GeolocationPositionError codes to user-friendly messages.
 * @param {GeolocationPositionError | Error} err
 * @returns {string}
 */
export function describeGeoError(err) {
  if (!err || typeof err.code !== "number") {
    return err?.message || "Unable to access GPS.";
  }
  switch (err.code) {
    case 1:
      return "Location permission denied. Please allow GPS access in your browser.";
    case 2:
      return "Location unavailable. Ensure GPS/location services are enabled.";
    case 3:
      return "Location request timed out. Try again in an open area.";
    default:
      return "Unknown GPS error occurred.";
  }
}
