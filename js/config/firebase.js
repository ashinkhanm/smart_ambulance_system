/**
 * firebase.js
 * -------------------------------------------------------------------------
 * Reusable Firebase initialization module using the Firebase JavaScript
 * Modular CDN SDK (v11.6.0) — no bundler required.
 *
 * Initialized services:
 *   - Firebase App
 *   - Firebase Authentication (Email/Password)
 *   - Firebase Realtime Database
 *
 * IMPORTANT: Replace the remaining `YOUR_*` placeholders with the exact
 * values from Firebase Console -> Project Settings -> Your apps -> Web App.
 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getDatabase,
  ref,
  set,
  update,
  onValue
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyD-jtVPnXXZgLtMnAcabCFsskzrc1RXox8",
  authDomain: "ambulance-48c28.firebaseapp.com",
  projectId: "ambulance-48c28",
  storageBucket: "ambulance-48c28.firebasestorage.app",
  messagingSenderId: "425469314489",
  appId: "1:425469314489:web:9a713a41600b3cde6f2268",
  databaseURL: "https://ambulance-48c28-default-rtdb.asia-southeast1.firebasedatabase.app"
};


/**
 * Checks whether all required Web App configuration fields have been filled in.
 * @returns {boolean}
 */
export function isFirebaseConfigured() {
  const requiredFields = [
    firebaseConfig.apiKey,
    firebaseConfig.authDomain,
    firebaseConfig.databaseURL,
    firebaseConfig.projectId,
    firebaseConfig.appId
  ];
  return requiredFields.every(
    (val) => typeof val === "string" && val.length > 0 && !val.startsWith("YOUR_")
  );
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const database = getDatabase(app);

/**
 * Signs in an operator using Firebase Email/Password authentication.
 * @param {string} email
 * @param {string} password
 * @returns {Promise<import("firebase/auth").UserCredential>}
 */
export function loginWithEmailPassword(email, password) {
  if (!isFirebaseConfigured()) {
    const err = new Error(
      "Firebase Web App config is incomplete. Fill in the missing fields in js/config/firebase.js."
    );
    err.code = "app/not-configured";
    return Promise.reject(err);
  }
  return signInWithEmailAndPassword(auth, email, password);
}

/**
 * Signs out the currently authenticated user.
 * @returns {Promise<void>}
 */
export function logoutUser() {
  return signOut(auth);
}

/**
 * Subscribes to Firebase Authentication state changes.
 * @param {(user: import("firebase/auth").User | null) => void} callback
 * @returns {() => void} Unsubscribe function
 */
export function subscribeToAuthState(callback) {
  return onAuthStateChanged(auth, callback);
}

/**
 * Maps Firebase Auth error codes to clear, user-friendly messages.
 * @param {unknown} error
 * @returns {string}
 */
export function formatAuthError(error) {
  const code = error && typeof error === "object" ? error.code : "";
  switch (code) {
    case "app/not-configured":
      return "Firebase Web App config is incomplete. Add the missing fields in js/config/firebase.js.";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/user-disabled":
      return "This operator account has been disabled. Contact an administrator.";
    case "auth/user-not-found":
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "Invalid email or password. Please check your credentials and try again.";
    case "auth/too-many-requests":
      return "Too many failed sign-in attempts. Please wait a moment and try again.";
    case "auth/network-request-failed":
      return "Network error. Check your internet connection and try again.";
    case "auth/operation-not-allowed":
      return "Email/Password sign-in is not enabled in Firebase Authentication.";
    default:
      return (error && error.message) || "Authentication failed. Please try again.";
  }
}

export { app, auth, database };

/**
 * Publishes the ambulance's current GPS position and optional destination hospital
 * to Firebase Realtime Database under /emergencies/{unitId}.
 * @param {string} unitId
 * @param {object} payload
 * @returns {Promise<void>}
 */
export function publishAmbulanceLocation(unitId, payload) {
  const safeId = (unitId || "AMB-01").replace(/[.#$[\]/]/g, "_");
  return set(ref(database, `emergencies/${safeId}`), {
    ...payload,
    unitId: safeId,
    updatedAt: Date.now()
  });
}

/**
 * Marks an ambulance emergency as STANDBY in Firebase Realtime Database.
 * @param {string} unitId
 * @returns {Promise<void>}
 */
export function markEmergencyStopped(unitId) {
  const safeId = (unitId || "AMB-01").replace(/[.#$[\]/]/g, "_");
  return update(ref(database, `emergencies/${safeId}`), {
    status: "STANDBY",
    updatedAt: Date.now()
  });
}

/**
 * Subscribes to /emergencies in Firebase Realtime Database.
 * @param {(records: Array<object>) => void} onData
 * @param {(error: Error) => void} [onError]
 * @returns {() => void} Unsubscribe function
 */
export function subscribeToEmergencies(onData, onError) {
  const emergenciesRef = ref(database, "emergencies");
  return onValue(
    emergenciesRef,
    (snapshot) => {
      const raw = snapshot.val();
      if (!raw || typeof raw !== "object") {
        onData([]);
        return;
      }
      const list = Object.values(raw).filter(Boolean);
      onData(list);
    },
    (error) => {
      if (typeof onError === "function") {
        onError(error);
      }
    }
  );
}
