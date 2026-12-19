/**
 * driver.js
 * -------------------------------------------------------------------------
 * Controller for the Public Driver Dashboard (driver.html).
 * - Map centered on Kozhikode district, Kerala (OpenStreetMap + Leaflet.js)
 * - Simple area/road names via reverse geocoding (no raw lat/lng shown)
 * - Displays ONLY the active ambulance's selected destination hospital marker
 * - Clear, calm nearby alerts ("Ambulance approaching nearby. Please give way when safe.")
 * - Plays the ambulance siren MP3 when the ambulance is within 20 metres
 * - High-contrast OSRM road route with directional arrows & map controls
 */

import { subscribeToEmergencies } from "../config/firebase.js";
import { placeholderSignIn } from "../config/firebase-placeholder.js";
import {
  watchDevicePosition,
  clearDeviceWatch,
  calculateDistanceKm,
  formatDistance,
  describeGeoError
} from "../utils/geo.js";
import {
  createOsmMap,
  upsertMarker,
  fitMapToPoints,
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
import { initNavbarToggle, initAuthGate } from "../utils/ui.js";

const NEARBY_THRESHOLD_KM = 1.0;
const CLOSE_PROXIMITY_METERS = 20;
const ALERT_SOUND_URL = encodeURI(
  "./Ambulance 🚑 Sairon __Ambulance Horn Ringtone__ Ambulance Sound_320k.mp3"
);

let map = null;
let driverMarker = null;
let ambulanceMarker = null;
let destinationMarker = null;
let routeLayer = null;
let unsubscribeEmergencies = null;
let driverWatchId = null;

let alertAudio = null;
let isSoundEnabled = true;

let driverCoords = null;
let driverLocationLabel = 'Click "Find My Location"';
let activeAmbulance = null;
let ambulanceLocationLabel = "No active ambulance right now";

const els = {
  locateDriverBtn: document.getElementById("locateDriverBtn"),
  soundToggleBtn: document.getElementById("soundToggleBtn"),
  centerAmbulanceBtn: document.getElementById("centerAmbulanceBtn"),
  fitRouteBtn: document.getElementById("fitRouteBtn"),
  nearbyAlertBanner: document.getElementById("nearbyAlertBanner"),
  nearbyDistanceMessage: document.getElementById("nearbyDistanceMessage"),
  distanceValue: document.getElementById("ambulanceDistance"),
  statusText: document.getElementById("driverStatusText"),
  ambulanceLocationText: document.getElementById("ambulanceLocationText"),
  driverDestinationHospital: document.getElementById("driverDestinationHospital"),
  driverRouteEta: document.getElementById("driverRouteEta"),
  driverLocationText: document.getElementById("driverLocationText"),
  feedbackBox: document.getElementById("driverFeedback"),
  feedbackText: document.getElementById("driverFeedbackText")
};

function showFeedback(message, type = "info") {
  if (!els.feedbackBox || !els.feedbackText) return;
  els.feedbackBox.className = `alert alert-${type}`;
  els.feedbackText.textContent = message;
  els.feedbackBox.classList.remove("hidden");
}

function getAlertAudio() {
  if (!alertAudio) {
    alertAudio = new Audio(ALERT_SOUND_URL);
    alertAudio.loop = true;
    alertAudio.preload = "auto";
  }
  return alertAudio;
}

function unlockAlertAudio() {
  const audio = getAlertAudio();
  // Briefly play & pause on a user gesture so browser allows automated playback later
  const prevMuted = audio.muted;
  audio.muted = true;
  audio
    .play()
    .then(() => {
      audio.pause();
      audio.currentTime = 0;
      audio.muted = prevMuted;
    })
    .catch(() => {
      audio.muted = prevMuted;
    });
}

function startAlertSound() {
  if (!isSoundEnabled) return;
  const audio = getAlertAudio();
  if (!audio.paused) return;
  audio.play().catch(() => {
    showFeedback(
      'Ambulance is within 20 metres! Click "Alert Sound: On" to allow audio playback.',
      "warning"
    );
  });
}

function stopAlertSound() {
  if (!alertAudio) return;
  if (!alertAudio.paused) {
    alertAudio.pause();
  }
  alertAudio.currentTime = 0;
}

function updateSoundButtonUI() {
  if (!els.soundToggleBtn) return;
  els.soundToggleBtn.textContent = isSoundEnabled
    ? "🔔 Alert Sound: On"
    : "🔇 Alert Sound: Muted";
}

function updateMapButtons() {
  if (els.centerAmbulanceBtn) {
    els.centerAmbulanceBtn.disabled = !activeAmbulance;
  }
  if (els.fitRouteBtn) {
    els.fitRouteBtn.disabled = !routeLayer;
  }
}

function formatReadableDistance(km) {
  if (km < 1) {
    const metres = Math.max(10, Math.round((km * 1000) / 10) * 10);
    return `${metres} metres`;
  }
  return `${km.toFixed(1)} km`;
}

async function updateAmbulanceRoute() {
  if (!map || !activeAmbulance || !activeAmbulance.destinationHospital) {
    routeLayer = clearRouteLine(map, routeLayer);
    if (destinationMarker && map) {
      map.removeLayer(destinationMarker);
      destinationMarker = null;
    }
    if (els.driverDestinationHospital) {
      els.driverDestinationHospital.textContent = activeAmbulance
        ? "Not selected by ambulance"
        : "Not selected";
    }
    if (els.driverRouteEta) els.driverRouteEta.textContent = "";
    updateMapButtons();
    return;
  }

  const dest = activeAmbulance.destinationHospital;
  if (els.driverDestinationHospital) {
    els.driverDestinationHospital.textContent = dest.name;
  }

  destinationMarker = upsertMarker(
    map,
    destinationMarker,
    dest.lat,
    dest.lng,
    "hospital-selected",
    `<strong>🏥 ${dest.name}</strong>`
  );

  try {
    const route = await fetchOsrmRoute(
      activeAmbulance.lat,
      activeAmbulance.lng,
      dest.lat,
      dest.lng
    );
    routeLayer = drawRouteLine(map, routeLayer, route.coordinates);
    if (els.driverRouteEta) {
      els.driverRouteEta.textContent = `Route distance: ${formatDistance(route.distanceKm)} • Approx. ${route.durationMin} min`;
    }
  } catch {
    routeLayer = clearRouteLine(map, routeLayer);
    if (els.driverRouteEta) {
      els.driverRouteEta.textContent = "Road route currently unavailable";
    }
  }

  updateMapButtons();
}

function updateUI() {
  if (els.driverLocationText) {
    els.driverLocationText.textContent = driverLocationLabel;
  }

  if (els.ambulanceLocationText) {
    els.ambulanceLocationText.textContent = activeAmbulance
      ? ambulanceLocationLabel
      : "No active ambulance right now";
  }

  if (driverCoords && activeAmbulance) {
    const distKm = calculateDistanceKm(
      driverCoords.lat,
      driverCoords.lng,
      activeAmbulance.lat,
      activeAmbulance.lng
    );
    const distMeters = distKm * 1000;
    const readableDist = formatReadableDistance(distKm);

    if (els.distanceValue) {
      els.distanceValue.textContent = `${readableDist} away`;
    }

    const isNearby = distKm <= NEARBY_THRESHOLD_KM;
    const isWithin20Meters = distMeters <= CLOSE_PROXIMITY_METERS;

    if (isWithin20Meters && isSoundEnabled) {
      startAlertSound();
    } else {
      stopAlertSound();
    }

    if (els.nearbyAlertBanner) {
      els.nearbyAlertBanner.classList.toggle("hidden", !isNearby);
    }
    if (els.nearbyDistanceMessage) {
      els.nearbyDistanceMessage.textContent = isWithin20Meters
        ? `Ambulance is within 20 metres (${Math.round(distMeters)} m away).`
        : `Ambulance is approximately ${readableDist} away.`;
    }
    if (els.statusText) {
      els.statusText.textContent = isWithin20Meters
        ? "Within 20 metres — alert sound playing"
        : isNearby
          ? "Approaching nearby — please give way when safe"
          : "Ambulance active in Kozhikode";
    }
  } else {
    stopAlertSound();
    if (els.distanceValue) els.distanceValue.textContent = "—";
    if (els.nearbyAlertBanner) els.nearbyAlertBanner.classList.add("hidden");
    if (els.statusText) {
      els.statusText.textContent = activeAmbulance
        ? 'Click "Find My Location" to check distance'
        : "Waiting for active ambulance";
    }
  }

  if (map) {
    const points = [];
    if (driverCoords) {
      driverMarker = upsertMarker(
        map,
        driverMarker,
        driverCoords.lat,
        driverCoords.lng,
        "driver",
        `<strong>🚗 Your Vehicle</strong><br>${driverLocationLabel}`
      );
      points.push([driverCoords.lat, driverCoords.lng]);
    } else if (driverMarker) {
      map.removeLayer(driverMarker);
      driverMarker = null;
    }

    if (activeAmbulance) {
      ambulanceMarker = upsertMarker(
        map,
        ambulanceMarker,
        activeAmbulance.lat,
        activeAmbulance.lng,
        "ambulance",
        `<strong>🚑 Ambulance (${activeAmbulance.unitId})</strong><br>${ambulanceLocationLabel}`
      );
      points.push([activeAmbulance.lat, activeAmbulance.lng]);
    } else if (ambulanceMarker) {
      map.removeLayer(ambulanceMarker);
      ambulanceMarker = null;
    }

    if (points.length && !routeLayer) {
      fitMapToPoints(map, points);
    }
  }

  updateMapButtons();
}

function handleLocateDriver() {
  unlockAlertAudio();
  showFeedback("Finding your current area...", "info");

  if (driverWatchId !== null) {
    clearDeviceWatch(driverWatchId);
  }

  driverWatchId = watchDevicePosition(
    async (pos) => {
      driverCoords = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude
      };
      driverLocationLabel = await reverseGeocode(driverCoords.lat, driverCoords.lng);
      showFeedback(`Your location: ${driverLocationLabel}`, "info");
      updateUI();
    },
    (err) => {
      showFeedback(describeGeoError(err), "warning");
    }
  );
}

function startEmergencyListener() {
  if (unsubscribeEmergencies) return;

  unsubscribeEmergencies = subscribeToEmergencies(
    async (records) => {
      const active = records.find(
        (r) =>
          r.status === "ACTIVE" &&
          typeof r.lat === "number" &&
          typeof r.lng === "number"
      );
      activeAmbulance = active || null;

      if (activeAmbulance) {
        ambulanceLocationLabel =
          activeAmbulance.locationLabel ||
          (await reverseGeocode(activeAmbulance.lat, activeAmbulance.lng));
      } else {
        ambulanceLocationLabel = "No active ambulance right now";
      }

      updateUI();
      updateAmbulanceRoute();
    },
    (err) => {
      showFeedback(`Unable to connect to live updates: ${err.message}`, "warning");
    }
  );
}

function initDashboardMap() {
  if (!map) {
    map = createOsmMap("driverMap", KOZHIKODE_CENTER, KOZHIKODE_DEFAULT_ZOOM);
  } else {
    setTimeout(() => map.invalidateSize(), 100);
  }
  startEmergencyListener();
  updateUI();
}

document.addEventListener("DOMContentLoaded", () => {
  initNavbarToggle();
  updateSoundButtonUI();

  initAuthGate({
    role: "driver",
    onAuthenticated: async (email) => {
      unlockAlertAudio();
      await placeholderSignIn(email, "", "driver");
      initDashboardMap();
    },
    onLogout: () => {
      stopAlertSound();
      if (driverWatchId !== null) {
        clearDeviceWatch(driverWatchId);
        driverWatchId = null;
      }
      if (unsubscribeEmergencies) {
        unsubscribeEmergencies();
        unsubscribeEmergencies = null;
      }
    }
  });

  if (els.locateDriverBtn) {
    els.locateDriverBtn.addEventListener("click", handleLocateDriver);
  }
  if (els.soundToggleBtn) {
    els.soundToggleBtn.addEventListener("click", () => {
      isSoundEnabled = !isSoundEnabled;
      updateSoundButtonUI();
      if (isSoundEnabled) {
        unlockAlertAudio();
        updateUI();
      } else {
        stopAlertSound();
      }
    });
  }
  if (els.centerAmbulanceBtn) {
    els.centerAmbulanceBtn.addEventListener("click", () => {
      if (map && activeAmbulance) {
        map.setView([activeAmbulance.lat, activeAmbulance.lng], 16);
      }
    });
  }
  if (els.fitRouteBtn) {
    els.fitRouteBtn.addEventListener("click", () => {
      fitRouteLayer(map, routeLayer);
    });
  }
});
