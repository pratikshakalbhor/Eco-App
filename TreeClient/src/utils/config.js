// Centralised API configuration.
//
// Development: use VITE_API_URL when provided, otherwise default to localhost.
// Production: use same-origin "/api" requests so Vercel rewrites proxy to the
// backend (first-party cookies, no cross-site cookie blocking). Production
// build variables must not override same-origin routing.

const configuredURL = import.meta.env.VITE_API_URL;

export const API_URL = (() => {
  if (import.meta.env.PROD) {
    // Same-origin in production (Vercel rewrite proxies /api/* to backend).
    return "";
  }
  if (configuredURL) return String(configuredURL).replace(/\/+$/, "");
  return "http://localhost:8080";
})();

export default API_URL;
