/**
 * ui.js
 * -------------------------------------------------------------------------
 * Shared UI helpers: responsive navbar toggle, timestamp formatting,
 * and frontend-only auth panel toggling.
 */

/**
 * Initializes the mobile hamburger menu toggle on any page with .nav-toggle.
 */
export function initNavbarToggle() {
  const toggleBtn = document.getElementById("navToggle");
  const navLinks = document.getElementById("navLinks");
  if (!toggleBtn || !navLinks) return;

  toggleBtn.addEventListener("click", () => {
    const isOpen = navLinks.classList.toggle("is-open");
    toggleBtn.setAttribute("aria-expanded", String(isOpen));
  });
}

/**
 * Formats a Date or epoch timestamp into a readable local time string.
 * @param {number | Date} [value]
 * @returns {string}
 */
export function formatTime(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

/**
 * Wires up a frontend-only login/logout flow between #authSection and #dashboardSection.
 * @param {object} opts
 * @param {"ambulance"|"driver"|"admin"} opts.role
 * @param {(email: string) => Promise<void>} opts.onAuthenticated
 * @param {() => void} [opts.onLogout]
 */
export function initAuthGate({ role, onAuthenticated, onLogout }) {
  const authSection = document.getElementById("authSection");
  const dashboardSection = document.getElementById("dashboardSection");
  const loginForm = document.getElementById("loginForm");
  const logoutBtn = document.getElementById("logoutBtn");
  const userEmailBadge = document.getElementById("loggedInEmail");

  if (!authSection || !dashboardSection || !loginForm) return;

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const emailInput = loginForm.querySelector('input[type="email"]');
    const email = emailInput ? emailInput.value.trim() : `${role}@preview.local`;

    authSection.classList.add("hidden");
    dashboardSection.classList.remove("hidden");

    if (userEmailBadge) {
      userEmailBadge.textContent = email;
    }

    if (typeof onAuthenticated === "function") {
      await onAuthenticated(email);
    }
  });

  if (logoutBtn) {
    logoutBtn.addEventListener("click", () => {
      dashboardSection.classList.add("hidden");
      authSection.classList.remove("hidden");
      if (typeof onLogout === "function") {
        onLogout();
      }
    });
  }
}
