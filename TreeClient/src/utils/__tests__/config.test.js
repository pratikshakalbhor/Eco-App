import { describe, it, expect, vi, afterEach } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("API_URL configuration", () => {
  it("uses VITE_API_URL when it is set in development", async () => {
    vi.stubEnv("VITE_API_URL", "https://api.example.com");
    vi.stubEnv("PROD", false);
    vi.resetModules();
    const { API_URL } = await import("../config.js");
    expect(API_URL).toBe("https://api.example.com");
  });

  it("falls back to localhost in development when unset", async () => {
    vi.stubEnv("VITE_API_URL", "");
    vi.stubEnv("PROD", false);
    vi.resetModules();
    const { API_URL } = await import("../config.js");
    expect(API_URL).toBe("http://localhost:8080");
  });

  it("uses same-origin API in production to keep auth cookies first-party", async () => {
    vi.stubEnv("VITE_API_URL", "https://eco-app-1.onrender.com");
    vi.stubEnv("PROD", true);
    vi.resetModules();
    const { API_URL } = await import("../config.js");
    expect(API_URL).toBe("");
  });

  it("uses same-origin API in production even when VITE_API_URL is unset", async () => {
    vi.stubEnv("VITE_API_URL", "");
    vi.stubEnv("PROD", true);
    vi.resetModules();
    const { API_URL } = await import("../config.js");
    expect(API_URL).toBe("");
  });
});
