/**
 * ambulance.js
 * -------------------------------------------------------------------------
 * Controller for the Ambulance Dashboard (ambulance.html).
 * - Real Firebase Email/Password Authentication (Modular SDK)
 * - Auth state guard via onAuthStateChanged (authenticated users only)
 * - Simple area/road name display via OpenStreetMap reverse geocoding
 * - Searchable Kozhikode hospital selection (shows ONLY selected hospital marker)
 * - High-contrast OSRM road route with directional arrows & map controls
 */

import {
  loginWithEmailPassword,
  logoutUser,
  subscribeToAuthState,
  formatAuthError,
  publishAmbulanceLocation,
  markEmergencyStopped
} from "../config/firebase.js";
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
  drawRouteLine,
  fitRouteLayer,
  clearRouteLine
} from "../utils/map.js";
import {
  KOZHIKODE_CENTER,
  KOZHIKODE_DEFAULT_ZOOM,
  fetchKozhikodeHospitals,
  fetchOsrmRoute,
  reverseGeocode
} from "../utils/osm.js";
import { initNavbarToggle, formatTime } from "../utils/ui.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROUTE_RECALC_THRESHOLD_KM = 0.05;

let map = null;
let ambulanceMarker = null;
let selectedHospitalMarker = null;
let routeLayer = null;
let watchId = null;
let isEmergencyActive = false;

let hospitals = [];
let selectedHospital = null;
let currentCoords = null;
let currentLocationLabel = "Kozhikode District";
let lastRoutedCoords = null;

const els = {
  authSection: document.getElementById("authSection"),
  dashboardSection: document.getElementById("dashboardSection"),
  loginForm: document.getElementById("loginForm"),
  emailInput: document.getElementById("ambulanceEmail"),
  passwordInput: document.getElementById("ambulancePassword"),
  loginSubmitBtn: document.getElementById("loginSubmitBtn"),
  loginError: document.getElementById("loginError"),
  loginErrorText: document.getElementById("loginErrorText"),
  logoutBtn: document.getElementById("logoutBtn"),
  loggedInEmail: document.getElementById("loggedInEmail"),
  startBtn: document.getElementById("startEmergencyBtn"),
  stopBtn: document.getElementById("stopEmergencyBtn"),
  statusBadge: document.getElementById("emergencyStatusBadge"),
  unitIdInput: document.getElementById("ambulanceUnitId"),
  hospitalSearchInput: document.getElementById("hospitalSearchInput"),
  hospitalSelect: document.getElementById("hospitalSelect"),
  hospitalLoadStatus: document.getElementById("hospitalLoadStatus"),
  retryHospitalsBtn: document.getElementById("retryHospitalsBtn"),
  routeInfoBox: document.getElementById("routeInfoBox"),
  routeHospitalName: document.getElementById("routeHospitalName"),
  routeStats: document.getElementById("routeStats"),
  centerAmbulanceBtn: document.getElementById("centerAmbulanceBtn"),
  fitRouteBtn: document.getElementById("fitRouteBtn"),
  locationText: document.getElementById("ambulanceLocationText"),
  updatedValue: document.getElementById("gpsUpdated"),
  gpsFeedback: document.getElementById("gpsFeedback"),
  gpsFeedbackText: document.getElementById("gpsFeedbackText")
};

function showLoginError(message) {
  if (!els.loginError || !els.loginErrorText) return;
  els.loginErrorText.textContent = message;
  els.loginError.classList.remove("hidden");
}

function hideLoginError() {
  if (els.loginError) els.loginError.classList.add("hidden");
}

function setLoginLoading(isLoading) {
  if (!els.loginSubmitBtn) return;
  els.loginSubmitBtn.disabled = isLoading;
  els.loginSubmitBtn.textContent = isLoading
    ? "Signing in..."
    : "Sign In to Ambulance Dashboard";
}

function validateCredentials(email, password) {
  if (!email) return "Please enter your operator email address.";
  if (!EMAIL_PATTERN.test(email)) return "Please enter a valid email address.";
  if (!password) return "Please enter your password.";
  if (password.length < 6) return "Password must be at least 6 characters.";
  return null;
}

function showFeedback(message, type = "info") {
  if (!els.gpsFeedback || !els.gpsFeedbackText) return;
  els.gpsFeedback.className = `alert alert-${type}`;
  els.gpsFeedbackText.textContent = message;
  els.gpsFeedback.classList.remove("hidden");
}

function hideFeedback() {
  if (els.gpsFeedback) els.gpsFeedback.classList.add("hidden");
}

function setEmergencyUI(active) {
  isEmergencyActive = active;
  if (els.startBtn) els.startBtn.disabled = active;
  if (els.stopBtn) els.stopBtn.disabled = !active;

  if (els.statusBadge) {
    if (active) {
      els.statusBadge.className = "badge badge-emergency pulse-emergency";
      els.statusBadge.innerHTML = '<span class="badge-dot"></span> Emergency Active';
    } else {
      els.statusBadge.className = "badge badge-standby";
      els.statusBadge.innerHTML = '<span class="badge-dot"></span> Standby';
    }
  }
}

function updateMapButtons() {
  if (els.centerAmbulanceBtn) {
    els.centerAmbulanceBtn.disabled = !currentCoords;
  }
  if (els.fitRouteBtn) {
    els.fitRouteBtn.disabled = !routeLayer;
  }
}

function populateHospitalOptions(filterText = "") {
  if (!els.hospitalSelect) return;
  const query = filterText.trim().toLowerCase();
  const filtered = query
    ? hospitals.filter(
        (h) =>
          h.name.toLowerCase().includes(query) ||
          h.address.toLowerCase().includes(query)
      )
    : hospitals;

  const currentSelection = selectedHospital ? selectedHospital.id : "";
  els.hospitalSelect.innerHTML = "";

  const defaultOpt = document.createElement("option");
  defaultOpt.value = "";
  defaultOpt.textContent =
    filtered.length > 0
      ? `-- Select destination hospital (${filtered.length}) --`
      : "-- No matching hospitals found --";
  els.hospitalSelect.appendChild(defaultOpt);

  filtered.forEach((h) => {
    const opt = document.createElement("option");
    opt.value = h.id;
    opt.textContent =
      h.address && h.address !== "Kozhikode" ? `${h.name} — ${h.address}` : h.name;
    els.hospitalSelect.appendChild(opt);
  });

  if (currentSelection && filtered.some((h) => h.id === currentSelection)) {
    els.hospitalSelect.value = currentSelection;
  }
}

async function updateRoadRoute(force = false) {
  if (!selectedHospital) {
    routeLayer = clearRouteLine(map, routeLayer);
    if (els.routeInfoBox) els.routeInfoBox.classList.add("hidden");
    updateMapButtons();
    return;
  }

  if (els.routeInfoBox) els.routeInfoBox.classList.remove("hidden");
  if (els.routeHospitalName) els.routeHospitalName.textContent = selectedHospital.name;

  if (!currentCoords) {
    if (els.routeStats) {
      els.routeStats.textContent = "Start Emergency to calculate the road route.";
    }
    updateMapButtons();
    return;
  }

  if (
    !force &&
    lastRoutedCoords &&
    calculateDistanceKm(
      lastRoutedCoords.lat,
      lastRoutedCoords.lng,
      currentCoords.lat,
      currentCoords.lng
    ) < ROUTE_RECALC_THRESHOLD_KM
  ) {
    return;
  }

  if (els.routeStats) {
    els.routeStats.textContent = "Finding road route...";
  }

  try {
    const route = await fetchOsrmRoute(
      currentCoords.lat,
      currentCoords.lng,
      selectedHospital.lat,
      selectedHospital.lng
    );
    lastRoutedCoords = { ...currentCoords };
    routeLayer = drawRouteLine(map, routeLayer, route.coordinates);

    if (els.routeStats) {
      els.routeStats.textContent = `Distance remaining: ${formatDistance(route.distanceKm)} • Estimated time: ~${route.durationMin} min`;
    }
  } catch (err) {
    routeLayer = clearRouteLine(map, routeLayer);
    if (els.routeStats) {
      els.routeStats.textContent = `Road routing unavailable: ${err.message}`;
    }
  }

  updateMapButtons();
}

function selectHospitalById(hospitalId) {
  selectedHospital = hospitals.find((h) => h.id === hospitalId) || null;

  // Remove any previously selected hospital marker so ONLY the current one is shown
  if (selectedHospitalMarker && map) {
    map.removeLayer(selectedHospitalMarker);
    selectedHospitalMarker = null;
  }

  if (selectedHospital && map) {
    selectedHospitalMarker = upsertMarker(
      map,
      null,
      selectedHospital.lat,
      selectedHospital.lng,
      "hospital-selected",
      `<strong>🏥 ${selectedHospital.name}</strong><br><span style="font-size:12px;">${selectedHospital.address}</span>`
    );
    selectedHospitalMarker.openPopup();
    if (!currentCoords) {
      map.setView([selectedHospital.lat, selectedHospital.lng], 14);
    }
  }

  updateRoadRoute(true);

  if (isEmergencyActive && currentCoords) {
    const unitId = els.unitIdInput ? els.unitIdInput.value.trim() || "AMB-01" : "AMB-01";
    publishAmbulanceLocation(unitId, {
      status: "ACTIVE",
      lat: currentCoords.lat,
      lng: currentCoords.lng,
      accuracy: currentCoords.accuracy,
      locationLabel: currentLocationLabel,
      destinationHospital: selectedHospital
        ? {
            id: selectedHospital.id,
            name: selectedHospital.name,
            lat: selectedHospital.lat,
            lng: selectedHospital.lng
          }
        : null
    }).catch((err) => {
      showFeedback(`Firebase sync warning: ${err.message}`, "warning");
    });
  }
}

async function loadKozhikodeHospitals(forceRefresh = false) {
  if (els.hospitalLoadStatus) {
    els.hospitalLoadStatus.textContent = "Loading Kozhikode hospitals...";
  }
  if (els.retryHospitalsBtn) els.retryHospitalsBtn.classList.add("hidden");

  try {
    hospitals = await fetchKozhikodeHospitals({ forceRefresh });
    populateHospitalOptions(els.hospitalSearchInput ? els.hospitalSearchInput.value : "");

    if (els.hospitalLoadStatus) {
      els.hospitalLoadStatus.textContent = `Hospitals loaded (${hospitals.length} in Kozhikode).`;
    }
  } catch (err) {
    if (els.hospitalSelect) {
      els.hospitalSelect.innerHTML = '<option value="">Hospital list unavailable</option>';
    }
    if (els.hospitalLoadStatus) {
      els.hospitalLoadStatus.textContent = `Unable to load hospitals: ${err.message}`;
    }
    if (els.retryHospitalsBtn) els.retryHospitalsBtn.classList.remove("hidden");
  }
}

async function handlePositionUpdate(position) {
  hideFeedback();
  const { latitude, longitude, accuracy } = position.coords;
  const timestamp = formatTime(position.timestamp || Date.now());
  const unitId = els.unitIdInput ? els.unitIdInput.value.trim() || "AMB-01" : "AMB-01";

  currentCoords = { lat: latitude, lng: longitude, accuracy };
  if (els.updatedValue) els.updatedValue.textContent = timestamp;

  // Convert coordinates into a simple, readable area/road name
  currentLocationLabel = await reverseGeocode(latitude, longitude);
  if (els.locationText) {
    els.locationText.textContent = currentLocationLabel;
  }

  if (map) {
    ambulanceMarker = upsertMarker(
      map,
      ambulanceMarker,
      latitude,
      longitude,
      "ambulance",
      `<strong>🚑 ${unitId}</strong><br>${currentLocationLabel}<br>Updated: ${timestamp}`
    );
    if (!selectedHospital) {
      map.setView([latitude, longitude], 15);
    }
  }

  updateMapButtons();
  updateRoadRoute(false);

  publishAmbulanceLocation(unitId, {
    status: "ACTIVE",
    lat: latitude,
    lng: longitude,
    accuracy,
    locationLabel: currentLocationLabel,
    destinationHospital: selectedHospital
      ? {
          id: selectedHospital.id,
          name: selectedHospital.name,
          lat: selectedHospital.lat,
          lng: selectedHospital.lng
        }
      : null
  }).catch((err) => {
    showFeedback(`Firebase sync error: ${err.message}`, "warning");
  });
}

function handlePositionError(err) {
  showFeedback(describeGeoError(err), "warning");
}

function startEmergency() {
  if (isEmergencyActive) return;
  setEmergencyUI(true);
  showFeedback("Finding your current road and area...", "info");
  watchId = watchDevicePosition(handlePositionUpdate, handlePositionError);
}

function stopEmergency() {
  if (!isEmergencyActive) return;
  clearDeviceWatch(watchId);
  watchId = null;
  setEmergencyUI(false);

  const unitId = els.unitIdInput ? els.unitIdInput.value.trim() || "AMB-01" : "AMB-01";
  markEmergencyStopped(unitId).catch((err) => {
    showFeedback(`Firebase sync warning: ${err.message}`, "warning");
  });
  showFeedback("Emergency stopped. Location sharing has ended.", "info");
}

function initDashboardMap() {
  if (!map) {
    map = createOsmMap("ambulanceMap", KOZHIKODE_CENTER, KOZHIKODE_DEFAULT_ZOOM);
    loadKozhikodeHospitals(false);
  } else {
    setTimeout(() => map.invalidateSize(), 100);
  }
}

async function handleLoginSubmit(event) {
  event.preventDefault();
  hideLoginError();

  const email = els.emailInput ? els.emailInput.value.trim() : "";
  const password = els.passwordInput ? els.passwordInput.value : "";

  const validationError = validateCredentials(email, password);
  if (validationError) {
    showLoginError(validationError);
    return;
  }

  setLoginLoading(true);
  try {
    await loginWithEmailPassword(email, password);
    if (els.passwordInput) els.passwordInput.value = "";
  } catch (error) {
    showLoginError(formatAuthError(error));
  } finally {
    setLoginLoading(false);
  }
}

async function handleLogoutClick() {
  try {
    if (isEmergencyActive) stopEmergency();
    await logoutUser();
  } catch (error) {
    showFeedback(formatAuthError(error), "warning");
  }
}

function handleAuthStateChange(user) {
  if (user) {
    hideLoginError();
    if (els.authSection) els.authSection.classList.add("hidden");
    if (els.dashboardSection) els.dashboardSection.classList.remove("hidden");
    if (els.loggedInEmail) els.loggedInEmail.textContent = user.email || "Authenticated Operator";
    initDashboardMap();
  } else {
    if (isEmergencyActive) stopEmergency();
    if (els.dashboardSection) els.dashboardSection.classList.add("hidden");
    if (els.authSection) els.authSection.classList.remove("hidden");
    if (els.loggedInEmail) els.loggedInEmail.textContent = "—";
  }
}

document.addEventListener("DOMContentLoaded", () => {
  initNavbarToggle();
  subscribeToAuthState(handleAuthStateChange);

  if (els.loginForm) els.loginForm.addEventListener("submit", handleLoginSubmit);
  if (els.logoutBtn) els.logoutBtn.addEventListener("click", handleLogoutClick);
  if (els.startBtn) els.startBtn.addEventListener("click", startEmergency);
  if (els.stopBtn) els.stopBtn.addEventListener("click", stopEmergency);

  if (els.hospitalSearchInput) {
    els.hospitalSearchInput.addEventListener("input", (e) => {
      populateHospitalOptions(e.target.value);
    });
  }
  if (els.hospitalSelect) {
    els.hospitalSelect.addEventListener("change", (e) => {
      selectHospitalById(e.target.value);
    });
  }
  if (els.retryHospitalsBtn) {
    els.retryHospitalsBtn.addEventListener("click", () => loadKozhikodeHospitals(true));
  }
  if (els.centerAmbulanceBtn) {
    els.centerAmbulanceBtn.addEventListener("click", () => {
      if (map && currentCoords) {
        map.setView([currentCoords.lat, currentCoords.lng], 16);
      }
    });
  }
  if (els.fitRouteBtn) {
    els.fitRouteBtn.addEventListener("click", () => {
      fitRouteLayer(map, routeLayer);
    });
  }
});
