/**
 * osm.js
 * -------------------------------------------------------------------------
 * Real geographical data utilities for Kozhikode district, Kerala, India:
 *   - Real hospitals within Kozhikode district via OpenStreetMap Overpass API
 *   - Real road routing via OSRM (Open Source Routing Machine)
 *
 * No fake hospitals, coordinates, or simulated roads are used.
 */

export const KOZHIKODE_CENTER = [11.2588, 75.7804];
export const KOZHIKODE_DEFAULT_ZOOM = 12;

// Bounding box covering Kozhikode district, Kerala (south, west, north, east)
const KOZHIKODE_BBOX = "11.08,75.52,11.78,76.14";
const LOCAL_HOSPITALS_URL = "./data/kozhikode-hospitals.json";
const HOSPITALS_CACHE_KEY = "kozhikode_osm_hospitals_v2";
const EXTERNAL_API_TIMEOUT_MS = 8000;

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter"
];

const OSRM_BASE_URL = "https://router.project-osrm.org/route/v1/driving";

/**
 * Fetch wrapper with an AbortController timeout.
 */
async function fetchWithTimeout(url, options = {}, timeoutMs = EXTERNAL_API_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Formats available OSM address tags into a readable location string.
 * @param {Record<string, string>} tags
 * @returns {string}
 */
function formatOsmAddress(tags = {}) {
  if (tags["addr:full"]) return tags["addr:full"];
  const parts = [
    tags["addr:housename"],
    tags["addr:street"],
    tags["addr:suburb"] || tags["addr:place"] || tags["addr:village"],
    tags["addr:city"] || "Kozhikode"
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : "Kozhikode District, Kerala";
}

/**
 * Fetches hospitals in Kozhikode district.
 * Priority:
 *   1. sessionStorage cache (instant)
 *   2. Local verified JSON file ./data/kozhikode-hospitals.json (fast, offline-safe)
 *   3. Optional external Overpass API fallback (with 8s timeout) if local data is unavailable
 * @param {{ forceRefresh?: boolean }} [options]
 * @returns {Promise<Array<{id: string, name: string, lat: number, lng: number, address: string, phone: string}>>}
 */
export async function fetchKozhikodeHospitals(options = {}) {
  if (!options.forceRefresh && typeof sessionStorage !== "undefined") {
    try {
      const cached = sessionStorage.getItem(HOSPITALS_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage read errors
    }
  }

  // 1. Primary fast source: local verified JSON file
  if (!options.forceRefresh) {
    try {
      const localRes = await fetch(LOCAL_HOSPITALS_URL);
      if (localRes.ok) {
        const localData = await localRes.json();
        if (Array.isArray(localData) && localData.length > 0) {
          saveHospitalsCache(localData);
          // Optional non-blocking background update from Overpass (never delays UI)
          refreshFromOverpassInBackground();
          return localData;
        }
      }
    } catch {
      // Fall through to external Overpass API fallback
    }
  }

  // 2. Fallback / manual refresh: Overpass API with timeout
  return fetchFromOverpassApi();
}

function saveHospitalsCache(list) {
  if (typeof sessionStorage === "undefined" || !Array.isArray(list) || list.length === 0) {
    return;
  }
  try {
    sessionStorage.setItem(HOSPITALS_CACHE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

function refreshFromOverpassInBackground() {
  fetchFromOverpassApi()
    .then((fresh) => {
      if (Array.isArray(fresh) && fresh.length > 0) {
        saveHospitalsCache(fresh);
      }
    })
    .catch(() => {
      // Silently ignore background refresh failures; local data is already shown
    });
}

async function fetchFromOverpassApi() {
  const query = `
    [out:json][timeout:15];
    (
      node["amenity"="hospital"]["name"](${KOZHIKODE_BBOX});
      way["amenity"="hospital"]["name"](${KOZHIKODE_BBOX});
      relation["amenity"="hospital"]["name"](${KOZHIKODE_BBOX});
    );
    out center tags;
  `;

  let lastError = null;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const response = await fetchWithTimeout(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          Accept: "application/json"
        },
        body: `data=${encodeURIComponent(query)}`
      });

      if (!response.ok) {
        throw new Error(`Overpass API returned HTTP ${response.status}`);
      }

      const data = await response.json();
      const elements = Array.isArray(data?.elements) ? data.elements : [];

      const seenNames = new Set();
      const hospitals = [];

      for (const el of elements) {
        const lat = el.lat ?? el.center?.lat;
        const lng = el.lon ?? el.center?.lon;
        const name = el.tags?.name?.trim();
        if (typeof lat !== "number" || typeof lng !== "number" || !name) continue;

        const dedupeKey = `${name.toLowerCase()}_${lat.toFixed(4)}_${lng.toFixed(4)}`;
        if (seenNames.has(dedupeKey)) continue;
        seenNames.add(dedupeKey);

        hospitals.push({
          id: `${el.type}_${el.id}`,
          name,
          lat,
          lng,
          address: formatOsmAddress(el.tags),
          phone: el.tags?.phone || el.tags?.["contact:phone"] || ""
        });
      }

      hospitals.sort((a, b) => a.name.localeCompare(b.name));
      saveHospitalsCache(hospitals);
      return hospitals;
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error("Unable to load hospital data.");
}

/**
 * Fetches a real driving road route between two coordinates using OSRM.
 * @param {number} fromLat
 * @param {number} fromLng
 * @param {number} toLat
 * @param {number} toLng
 * @returns {Promise<{ coordinates: Array<[number, number]>, distanceKm: number, durationMin: number }>}
 */
export async function fetchOsrmRoute(fromLat, fromLng, toLat, toLng) {
  const url = `${OSRM_BASE_URL}/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`OSRM routing service returned HTTP ${response.status}`);
  }

  const data = await response.json();
  if (data.code !== "Ok" || !Array.isArray(data.routes) || data.routes.length === 0) {
    throw new Error("No driving route found between the selected points.");
  }

  const route = data.routes[0];
  // GeoJSON coordinates are [lng, lat]; Leaflet expects [lat, lng]
  const coordinates = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);

  return {
    coordinates,
    distanceKm: route.distance / 1000,
    durationMin: Math.max(1, Math.round(route.duration / 60))
  };
}

const geocodeCache = new Map();

/**
 * Converts latitude/longitude into a simple, readable area/road name
 * using OpenStreetMap Nominatim reverse geocoding.
 * Caches results by ~110m grid cell to avoid redundant requests.
 * @param {number} lat
 * @param {number} lng
 * @returns {Promise<string>}
 */
export async function reverseGeocode(lat, lng) {
  if (typeof lat !== "number" || typeof lng !== "number") {
    return "Location unavailable";
  }

  const cacheKey = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  if (geocodeCache.has(cacheKey)) {
    return geocodeCache.get(cacheKey);
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=16&addressdetails=1`;
    const response = await fetch(url, {
      headers: { Accept: "application/json" }
    });

    if (!response.ok) {
      throw new Error(`Nominatim HTTP ${response.status}`);
    }

    const data = await response.json();
    const addr = data?.address || {};

    const road = addr.road || addr.pedestrian || addr.residential || "";
    const area =
      addr.suburb ||
      addr.neighbourhood ||
      addr.village ||
      addr.town ||
      addr.city_district ||
      "";
    const city = addr.city || addr.county || "Kozhikode";

    let label = "";
    if (road && area) {
      label = `Near ${road}, ${area}`;
    } else if (road) {
      label = `Near ${road}, ${city}`;
    } else if (area) {
      label = `${area}, ${city}`;
    } else if (data?.name) {
      label = `${data.name}, ${city}`;
    } else {
      label = "Kozhikode District, Kerala";
    }

    geocodeCache.set(cacheKey, label);
    return label;
  } catch {
    return "Kozhikode District, Kerala";
  }
}
