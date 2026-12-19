/**
 * firebase-placeholder.js
 * -------------------------------------------------------------------------
 * Placeholder configuration & integration hooks for Firebase Authentication
 * and Firebase Realtime Database.
 *
 * NOTE: Firebase is NOT connected in this frontend-only phase.
 * When ready to integrate:
 *   1. Add Firebase SDK scripts (or ES module imports).
 *   2. Replace `firebaseConfig` values with your project credentials.
 *   3. Implement the stubbed methods below.
 */

export const FIREBASE_INTEGRATION_READY = false;

export const firebaseConfig = {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  databaseURL: "https://YOUR_PROJECT_ID-default-rtdb.firebaseio.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

/**
 * Stub: Authenticate user via Firebase Authentication.
 * @param {string} email
 * @param {string} _password
 * @param {"ambulance"|"driver"|"admin"} role
 */
export async function placeholderSignIn(email, _password, role) {
  console.info(`[Firebase Stub] Sign-in requested for role="${role}", email="${email}".`);
  return {
    uid: `preview-${role}-uid`,
    email,
    role,
    isPlaceholderAuth: true
  };
}

/**
 * Stub: Push ambulance GPS update to Firebase Realtime Database.
 * Path example: /emergencies/{ambulanceId}
 * @param {object} payload
 */
export function placeholderPublishAmbulanceLocation(payload) {
  console.info("[Firebase RTDB Stub] Would write ambulance location:", payload);
}

/**
 * Stub: Mark emergency as stopped in Firebase Realtime Database.
 * @param {string} ambulanceId
 */
export function placeholderStopEmergency(ambulanceId) {
  console.info(`[Firebase RTDB Stub] Would mark emergency stopped for ${ambulanceId}.`);
}
