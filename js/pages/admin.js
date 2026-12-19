/**
 * admin.js
 * -------------------------------------------------------------------------
 * Controller for the Admin Dashboard (admin.html).
 * - Map centered on Kozhikode district, Kerala (OpenStreetMap + Leaflet.js)
 * - Simple area/road names via reverse geocoding (no raw lat/lng shown)
 * - Displays ONLY the selected destination hospital marker when active
 * - High-contrast OSRM road route with directional arrows & map controls
 */

import { subscribeToEmergencies } from "../config/firebase.js";
import {
  createOsmMap,
  upsertMarker,
  drawRouteLine,
  fitRouteLayer,
  clearRouteLine
} from "../utils/map.js";
import {
  KOZHIKODE_CENTER,
  KOZHIKODE_DEFAULT_ZOOM,
  fetchOsrmRoute,
  reverseGeocode
} from "../utils/osm.js";
import { initNavbarToggle, formatTime } from "../utils/ui.js";

let map = null;
let selectedMarker = null;
let destinationMarker = null;
let routeLayer = null;
let focusedRecord = null;

const centerBtn = document.getElementById("centerAmbulanceBtn");
const fitRouteBtn = document.getElementById("fitRouteBtn");

function showFeedback(message, type = "info") {
  const box = document.getElementById("adminFeedback");
  const text = document.getElementById("adminFeedbackText");
  if (!box || !text) return;
  box.className = `alert alert-${type}`;
  text.textContent = message;
  box.classList.remove("hidden");
}

function updateMapButtons() {
  if (centerBtn) {
    centerBtn.disabled = !(focusedRecord && typeof focusedRecord.lat === "number");
  }
  if (fitRouteBtn) {
    fitRouteBtn.disabled = !routeLayer;
  }
}

function renderKPIs(records) {
  const activeCount = records.filter((r) => r.status === "ACTIVE").length;
  const totalCount = records.length;

  const activeEl = document.getElementById("kpiActiveEmergencies");
  const totalEl = document.getElementById("kpiTotalUnits");
  const statusEl = document.getElementById("kpiSystemStatus");

  if (activeEl) activeEl.textContent = String(activeCount);
  if (totalEl) totalEl.textContent = String(totalCount);
  if (statusEl) {
    statusEl.textContent =
      activeCount > 0 ? "Emergency Active" : totalCount > 0 ? "All Standby" : "No Active Units";
  }
}

async function focusUnitOnMap(record) {
  if (!map || typeof record.lat !== "number" || typeof record.lng !== "number") return;

  focusedRecord = record;
  const locationLabel =
    record.locationLabel || (await reverseGeocode(record.lat, record.lng));
  const destName = record.destinationHospital?.name || "Not selected";

  selectedMarker = upsertMarker(
    map,
    selectedMarker,
    record.lat,
    record.lng,
    "ambulance",
    `<strong>🚑 ${record.unitId}</strong><br>${locationLabel}<br>Destination: ${destName}`
  );

  const selectedLabel = document.getElementById("selectedUnitLabel");
  if (selectedLabel) {
    selectedLabel.textContent = `${record.unitId} — ${locationLabel}`;
  }

  if (record.destinationHospital) {
    const dest = record.destinationHospital;
    destinationMarker = upsertMarker(
      map,
      destinationMarker,
      dest.lat,
      dest.lng,
      "hospital-selected",
      `<strong>🏥 ${dest.name}</strong>`
    );

    try {
      const route = await fetchOsrmRoute(record.lat, record.lng, dest.lat, dest.lng);
      routeLayer = drawRouteLine(map, routeLayer, route.coordinates);
    } catch {
      routeLayer = clearRouteLine(map, routeLayer);
      map.setView([record.lat, record.lng], 14);
    }
  } else {
    routeLayer = clearRouteLine(map, routeLayer);
    if (destinationMarker) {
      map.removeLayer(destinationMarker);
      destinationMarker = null;
    }
    map.setView([record.lat, record.lng], 14);
  }

  updateMapButtons();
}

async function renderUnitsTable(records) {
  const tbody = document.getElementById("tripsTableBody");
  if (!tbody) return;

  tbody.innerHTML = "";

  if (records.length === 0) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td colspan="6" class="text-muted" style="text-align:center;padding:1.5rem;">
        No ambulance records found in Firebase Realtime Database.
      </td>
    `;
    tbody.appendChild(tr);
    return;
  }

  for (const record of records) {
    const tr = document.createElement("tr");
    const isActive = record.status === "ACTIVE";
    const badgeClass = isActive ? "badge-emergency" : "badge-standby";

    const locationLabel =
      record.locationLabel ||
      (typeof record.lat === "number" && typeof record.lng === "number"
        ? await reverseGeocode(record.lat, record.lng)
        : "—");

    const destName = record.destinationHospital?.name || "—";
    const updatedText = record.updatedAt ? formatTime(record.updatedAt) : "—";

    tr.innerHTML = `
      <td class="font-bold">${record.unitId || "Unknown"}</td>
      <td><span class="badge ${badgeClass}"><span class="badge-dot"></span>${record.status || "STANDBY"}</span></td>
      <td>${destName}</td>
      <td>${locationLabel}</td>
      <td>${updatedText}</td>
      <td><button type="button" class="btn btn-outline text-xs">View on Map</button></td>
    `;

    const viewBtn = tr.querySelector("button");
    if (viewBtn) {
      viewBtn.disabled = typeof record.lat !== "number";
      viewBtn.addEventListener("click", () => focusUnitOnMap(record));
    }

    tbody.appendChild(tr);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  initNavbarToggle();

  map = createOsmMap("adminMap", KOZHIKODE_CENTER, KOZHIKODE_DEFAULT_ZOOM);

  if (centerBtn) {
    centerBtn.addEventListener("click", () => {
      if (map && focusedRecord && typeof focusedRecord.lat === "number") {
        map.setView([focusedRecord.lat, focusedRecord.lng], 16);
      }
    });
  }
  if (fitRouteBtn) {
    fitRouteBtn.addEventListener("click", () => {
      fitRouteLayer(map, routeLayer);
    });
  }

  subscribeToEmergencies(
    (records) => {
      renderKPIs(records);
      renderUnitsTable(records);
      const activeUnit = records.find(
        (r) => r.status === "ACTIVE" && typeof r.lat === "number"
      );
      if (activeUnit) {
        focusUnitOnMap(activeUnit);
      }
    },
    (err) => {
      showFeedback(`Unable to connect to live updates: ${err.message}`, "warning");
      renderKPIs([]);
      renderUnitsTable([]);
    }
  );
});
