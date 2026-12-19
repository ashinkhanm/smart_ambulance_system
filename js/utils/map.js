/**
 * map.js
 * -------------------------------------------------------------------------
 * Reusable Leaflet.js + OpenStreetMap helper utilities.
 * Assumes Leaflet (`window.L`) is loaded on the page via CDN.
 */

// Default map view: Kozhikode district, Kerala, India
const DEFAULT_CENTER = [11.2588, 75.7804];
const DEFAULT_ZOOM = 12;

/**
 * Initializes a Leaflet map with OpenStreetMap tiles.
 * @param {string} elementId - DOM id of the map container
 * @param {[number, number]} [center]
 * @param {number} [zoom]
 * @returns {L.Map | null}
 */
export function createOsmMap(elementId, center = DEFAULT_CENTER, zoom = DEFAULT_ZOOM) {
  if (typeof window.L === "undefined") {
    console.error("Leaflet.js is not loaded.");
    return null;
  }

  const container = document.getElementById(elementId);
  if (!container) return null;

  const map = window.L.map(elementId, {
    center,
    zoom,
    minZoom: 9,
    maxZoom: 19,
    zoomControl: true
  });

  window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);

  return map;
}

/**
 * Creates a large, distinct Leaflet DivIcon for Ambulance, Driver, or Hospital.
 * @param {"ambulance" | "driver" | "hospital" | "hospital-selected"} type
 * @returns {L.DivIcon}
 */
export function createMarkerIcon(type) {
  if (type === "ambulance") {
    return window.L.divIcon({
      className: "custom-map-marker",
      html: `
        <div style="
          display:inline-flex;
          align-items:center;
          gap:6px;
          background:#dc2626;
          color:#ffffff;
          font-weight:800;
          font-size:12px;
          padding:7px 12px;
          border-radius:9999px;
          border:3px solid #ffffff;
          box-shadow:0 0 0 4px rgba(220,38,38,0.3), 0 6px 14px rgba(15,23,42,0.45);
          white-space:nowrap;
          transform:translate(-50%,-50%);
        ">
          <span style="font-size:16px;line-height:1;">🚑</span>
          <span>AMBULANCE</span>
        </div>
      `,
      iconSize: [0, 0],
      iconAnchor: [0, 0]
    });
  }

  if (type === "hospital-selected" || type === "hospital") {
    return window.L.divIcon({
      className: "custom-map-marker",
      html: `
        <div style="
          display:inline-flex;
          align-items:center;
          gap:5px;
          background:#0284c7;
          color:#ffffff;
          font-weight:800;
          font-size:11px;
          padding:6px 10px;
          border-radius:8px;
          border:2px solid #ffffff;
          box-shadow:0 4px 12px rgba(15,23,42,0.35);
          white-space:nowrap;
          transform:translate(-50%,-50%);
        ">
          <span style="font-size:14px;line-height:1;">🏥</span>
          <span>HOSPITAL</span>
        </div>
      `,
      iconSize: [0, 0],
      iconAnchor: [0, 0]
    });
  }

  return window.L.divIcon({
    className: "custom-map-marker",
    html: `
      <div style="
        display:inline-flex;
        align-items:center;
        gap:4px;
        background:#0f172a;
        color:#ffffff;
        font-weight:800;
        font-size:11px;
        padding:5px 10px;
        border-radius:9999px;
        border:2px solid #ffffff;
        box-shadow:0 3px 10px rgba(15,23,42,0.35);
        white-space:nowrap;
        transform:translate(-50%,-50%);
      ">
        <span>🚗</span>
        <span>YOU</span>
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0]
  });
}

/**
 * Creates or updates a marker on a Leaflet map.
 * @param {L.Map} map
 * @param {L.Marker | null} existingMarker
 * @param {number} lat
 * @param {number} lng
 * @param {"ambulance" | "driver" | "hospital" | "hospital-selected"} type
 * @param {string} popupText
 * @returns {L.Marker}
 */
export function upsertMarker(map, existingMarker, lat, lng, type, popupText) {
  if (existingMarker) {
    existingMarker.setLatLng([lat, lng]);
    if (popupText) existingMarker.setPopupContent(popupText);
    return existingMarker;
  }

  const zIndexOffset = type === "ambulance" ? 1000 : type === "hospital-selected" ? 800 : 500;

  const marker = window.L.marker([lat, lng], {
    icon: createMarkerIcon(type),
    zIndexOffset
  }).addTo(map);

  if (popupText) {
    marker.bindPopup(popupText);
  }
  return marker;
}

/**
 * Fits map view to show all provided [lat, lng] points cleanly.
 * @param {L.Map} map
 * @param {Array<[number, number]>} points
 */
export function fitMapToPoints(map, points) {
  if (!map || !points.length) return;
  if (points.length === 1) {
    map.setView(points[0], 15);
    return;
  }
  const bounds = window.L.latLngBounds(points);
  map.fitBounds(bounds, { padding: [50, 50], maxZoom: 16 });
}

/**
 * Calculates compass bearing (degrees 0..360) from point A to point B.
 */
function calculateBearing(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const toDeg = (r) => (r * 180) / Math.PI;
  const dLng = toRad(lng2 - lng1);
  const y = Math.sin(dLng) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Draws a thick, high-contrast route line with directional arrows on the map.
 * @param {L.Map} map
 * @param {L.LayerGroup | null} existingLayer
 * @param {Array<[number, number]>} coordinates
 * @returns {L.LayerGroup | null}
 */
export function drawRouteLine(map, existingLayer, coordinates) {
  if (!map) return null;
  if (existingLayer) {
    map.removeLayer(existingLayer);
  }
  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    return null;
  }

  const group = window.L.layerGroup();

  // High-contrast dark navy outer casing
  const casing = window.L.polyline(coordinates, {
    color: "#0f172a",
    weight: 9,
    opacity: 0.85,
    lineJoin: "round",
    lineCap: "round"
  });

  // Bright red inner route line
  const inner = window.L.polyline(coordinates, {
    color: "#ef4444",
    weight: 5,
    opacity: 1,
    lineJoin: "round",
    lineCap: "round"
  });

  group.addLayer(casing);
  group.addLayer(inner);

  // Add up to 8 directional arrows evenly spaced along the route
  const arrowCount = Math.min(8, Math.max(2, Math.floor(coordinates.length / 15)));
  const step = Math.max(1, Math.floor((coordinates.length - 1) / (arrowCount + 1)));

  for (let i = step; i < coordinates.length - 1; i += step) {
    const [lat1, lng1] = coordinates[i];
    const [lat2, lng2] = coordinates[Math.min(i + 1, coordinates.length - 1)];
    const bearing = calculateBearing(lat1, lng1, lat2, lng2);

    const arrowIcon = window.L.divIcon({
      className: "route-direction-arrow",
      html: `
        <div style="
          width:20px;
          height:20px;
          display:grid;
          place-items:center;
          transform:translate(-50%,-50%) rotate(${bearing}deg);
        ">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="#ffffff" stroke="#0f172a" stroke-width="2">
            <polygon points="12,2 21,20 12,15 3,20" />
          </svg>
        </div>
      `,
      iconSize: [0, 0],
      iconAnchor: [0, 0]
    });

    group.addLayer(window.L.marker([lat1, lng1], { icon: arrowIcon, interactive: false }));
  }

  group.addTo(map);
  map.fitBounds(inner.getBounds(), { padding: [45, 45], maxZoom: 16 });
  return group;
}

/**
 * Fits the map view to an existing route LayerGroup.
 * @param {L.Map} map
 * @param {L.LayerGroup | null} routeGroup
 */
export function fitRouteLayer(map, routeGroup) {
  if (!map || !routeGroup) return;
  const layers = routeGroup.getLayers();
  const polyline = layers.find((l) => typeof l.getBounds === "function");
  if (polyline) {
    map.fitBounds(polyline.getBounds(), { padding: [45, 45], maxZoom: 16 });
  }
}

/**
 * Removes an existing route layer group from the Leaflet map.
 * @param {L.Map} map
 * @param {L.LayerGroup | null} existingLayer
 * @returns {null}
 */
export function clearRouteLine(map, existingLayer) {
  if (map && existingLayer) {
    map.removeLayer(existingLayer);
  }
  return null;
}
