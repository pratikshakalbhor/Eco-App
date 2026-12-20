import { test, expect } from '@playwright/test';
import { installMockWallet } from './mock-wallet.js';

const SIDEBAR_ROUTES = [
  { label: 'Dashboard', path: '/dashboard', heading: /Track your trees, earn verified carbon credits/i },
  { label: 'Plant a Tree', path: '/planttree', heading: 'Register a newly planted tree' },
  { label: 'My Trees', path: '/mytrees', heading: 'My Trees' },
  { label: 'Carbon Credits', path: '/carboncredits', heading: 'Your Carbon Impact' },
  { label: 'Marketplace', path: '/marketplace', heading: 'Buy & Sell Carbon Credits' },
  { label: 'Replantation', path: '/debt', heading: 'Replant & Balance' },
  { label: 'Environment', path: '/environment', heading: 'Environmental Impact' },
  { label: 'Tree Map', path: '/map', heading: 'Tree Map' },
  { label: 'Profile', path: '/profile', heading: 'Carbon Credit Portfolio' },
];

function trackErrors(page) {
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];

  const isExpectedAuthProbe = (url, status) =>
    url.includes('/api/auth/me') && (status === 401 || status === undefined);

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // The app probes /api/auth/me on mount; a 401 is expected when logged out.
      if (text.includes('/api/auth/me') && text.includes('401')) return;
      consoleErrors.push(text);
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('requestfailed', (req) => {
    const url = req.url();
    if (url.startsWith('http://localhost:')) {
      if (isExpectedAuthProbe(url, undefined)) return;
      failedRequests.push(`${req.method()} ${url}: ${req.failure()?.errorText || 'failed'}`);
    }
  });
  page.on('response', (res) => {
    const url = res.url();
    if (url.startsWith('http://localhost:') && res.status() >= 400) {
      if (isExpectedAuthProbe(url, res.status())) return;
      failedRequests.push(`${res.request().method()} ${url} -> ${res.status()}`);
    }
  });

  return { consoleErrors, pageErrors, failedRequests };
}

async function loginWithMockWallet(page) {
  const walletInfo = await installMockWallet(page);
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  // Wait for initial unauthenticated GET /api/auth/me probe on /login to settle
  // before asserting zero console/network errors across SIWE login and app pages.
  await page.waitForLoadState('networkidle');
  const errors = trackErrors(page);

  await page.getByRole('button', { name: /Connect MetaMask/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
  return { ...walletInfo, ...errors };
}

test.describe('EcoChain E2E Smoke Suite', () => {
  test('(1) login via SIWE reaches the dashboard and shows the wallet address', async ({ page }) => {
    const { lowercaseAddress, consoleErrors, pageErrors, failedRequests } = await loginWithMockWallet(page);

    await expect(page.getByText(/Welcome to EcoChain/i)).toBeVisible({ timeout: 15_000 });

    // Navigate to Profile to verify the authenticated wallet address rendered from backend session.
    await page.getByRole('link', { name: 'Profile', exact: true }).click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.getByText(lowercaseAddress)).toBeVisible({ timeout: 10_000 });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(failedRequests).toEqual([]);
  });

  test('(2) unauthenticated /dashboard redirects to /login', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('button', { name: /Connect MetaMask/i })).toBeVisible();
  });

  test('(3) every sidebar page loads without a console error or a failed request', async ({ page }) => {
    const { consoleErrors, pageErrors, failedRequests } = await loginWithMockWallet(page);

    for (const item of SIDEBAR_ROUTES) {
      await page.getByRole('link', { name: item.label, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${item.path}$`));
      await expect(page.getByRole('heading', { name: item.heading })).toBeVisible({ timeout: 15_000 });
    }

    expect(consoleErrors, `Console errors: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join('; ')}`).toEqual([]);
    expect(failedRequests, `Failed local requests: ${failedRequests.join('; ')}`).toEqual([]);
  });

  test('(4) Plant a Tree wizard shows validation errors for empty required fields', async ({ page }) => {
    await loginWithMockWallet(page);
    await page.getByRole('link', { name: 'Plant a Tree', exact: true }).click();
    await expect(page).toHaveURL(/\/planttree$/);

    // Step 1: empty species must trigger validation error and stay on step 1.
    await page.getByRole('button', { name: /Continue/i }).click();
    await expect(page.getByText('Please choose a tree species.')).toBeVisible();

    // Fill species to advance to Step 2 (Location), then test empty GPS validation.
    await page.getByPlaceholder('Search or type a tree name...').fill('Neem');
    await page.getByRole('button', { name: /Continue/i }).click();
    await expect(page.getByRole('heading', { name: 'Location' })).toBeVisible();

    await page.getByRole('button', { name: /Continue/i }).click();
    await expect(page.getByText("Please provide the tree's location so it can be verified.")).toBeVisible();
  });

  test('(5) logout clears the session', async ({ page }) => {
    await loginWithMockWallet(page);

    await page.getByLabel('Logout').click();
    await expect(page).toHaveURL(/\/login$/);

    // Revisiting a protected route after logout must redirect back to /login.
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login$/);
  });

  // ── Phase 1: landing page tests ──────────────────────────────────────

  // CHANGED: "/" is now the public landing page (logged-in users are
  // redirected to /dashboard). It no longer redirects to /login.
  // UPDATED: attaches error tracking after the initial /api/auth/me probe
  // settles to avoid flagging the expected unauthenticated 401.
  test('(6) landing page loads and shows both call-to-action buttons', async ({ page }) => {
    await page.goto('/?nopreload', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle');
    const errors = trackErrors(page);
    await expect(page).toHaveURL(/\/\?nopreload$/);
    await expect(page.getByRole('button', { name: /Explore the map/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Launch app/i })).toBeVisible();

    expect(errors.consoleErrors).toEqual([]);
    expect(errors.pageErrors).toEqual([]);
    expect(errors.failedRequests).toEqual([]);
  });

  // NEW: /explore is a public page reachable without logging in (Phase 1
  // placeholder; Phase 2 replaces it with the full explorer).
  test('(7) public explorer loads when logged out', async ({ page }) => {
    await page.goto('/explore', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle');
    const errors = trackErrors(page);
    await expect(page).toHaveURL('/explore');
    await expect(page.getByRole('heading', { name: /Tree map/i })).toBeVisible();

    expect(errors.consoleErrors).toEqual([]);
    expect(errors.pageErrors).toEqual([]);
    expect(errors.failedRequests).toEqual([]);
  });

  // NEW: ?nopreload skips the preloader so the landing content is visible
  // immediately (no deep-green curtain covering the page).
  test('(8) preloader is skipped with ?nopreload', async ({ page }) => {
    await page.goto('/?nopreload', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle');
    const errors = trackErrors(page);
    await expect(page).toHaveURL(/\/\?nopreload$/);
    // If the preloader were active, its full-screen deep-green overlay would
    // obscure the buttons below it.
    await expect(page.getByRole('button', { name: /Launch app/i })).toBeVisible();

    expect(errors.consoleErrors).toEqual([]);
    expect(errors.pageErrors).toEqual([]);
    expect(errors.failedRequests).toEqual([]);
  });
});
