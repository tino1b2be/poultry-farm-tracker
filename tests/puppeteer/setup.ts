/**
 * Puppeteer test setup — browser launch, auth, and navigation helpers.
 * Tests run against a local dev server at http://localhost:5173.
 */
import puppeteer, { type Browser, type Page } from 'puppeteer';

/* ── Configuration ──────────────────────────────────────────── */

export const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:5173';

/** Default test credentials — override via env vars */
export const TEST_EMAIL = process.env.TEST_EMAIL || 'test@example.com';
export const TEST_PASSWORD = process.env.TEST_PASSWORD || 'TestPass123!';

/* ── Browser helpers ────────────────────────────────────────── */

/** Launch a headless Chromium browser instance */
export async function launchBrowser(): Promise<Browser> {
  return puppeteer.launch({
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
    ],
  });
}

/** Create a new page with a sensible viewport */
export async function newPage(browser: Browser): Promise<Page> {
  const page = await browser.newPage();
  await page.setViewport({ width: 414, height: 896 }); // iPhone-ish
  return page;
}

/* ── Auth helpers ───────────────────────────────────────────── */

/**
 * Log in by filling the login form directly.
 * Waits for navigation after submit so the caller gets an authenticated page.
 */
export async function login(
  page: Page,
  email: string = TEST_EMAIL,
  password: string = TEST_PASSWORD,
): Promise<void> {
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle2' });

  // Fill email
  await page.waitForSelector('#email');
  await page.type('#email', email);

  // Fill password
  await page.waitForSelector('#password');
  await page.type('#password', password);

  // Submit
  await page.click('button[type="submit"]');

  // Wait for redirect away from /login
  await page.waitForFunction(
    () => !window.location.pathname.includes('/login'),
    { timeout: 15_000 },
  );
}

/**
 * Sign up a new user via the signup form.
 * Does NOT handle email verification — use Cognito admin API for that.
 */
export async function signUp(
  page: Page,
  email: string,
  password: string,
): Promise<void> {
  await page.goto(`${BASE_URL}/signup`, { waitUntil: 'networkidle2' });

  await page.waitForSelector('#email');
  await page.type('#email', email);

  await page.waitForSelector('#password');
  await page.type('#password', password);

  await page.waitForSelector('#confirmPassword');
  await page.type('#confirmPassword', password);

  await page.click('button[type="submit"]');

  // Wait for redirect to /verify
  await page.waitForFunction(
    () => window.location.pathname.includes('/verify'),
    { timeout: 15_000 },
  );
}

/* ── Navigation helpers ─────────────────────────────────────── */

/** Navigate to a path and wait for network idle */
export async function navigateTo(page: Page, path: string): Promise<void> {
  await page.goto(`${BASE_URL}${path}`, { waitUntil: 'networkidle2' });
}

/** Wait for a selector to appear and return the element */
export async function waitFor(page: Page, selector: string, timeout = 10_000) {
  return page.waitForSelector(selector, { timeout });
}

/** Get the visible text content of an element */
export async function getText(page: Page, selector: string): Promise<string> {
  const el = await page.waitForSelector(selector, { timeout: 10_000 });
  if (!el) throw new Error(`Element not found: ${selector}`);
  return page.evaluate((e) => e.textContent?.trim() ?? '', el);
}

/** Check if an element matching the selector exists on the page */
export async function elementExists(page: Page, selector: string): Promise<boolean> {
  try {
    await page.waitForSelector(selector, { timeout: 5_000 });
    return true;
  } catch {
    return false;
  }
}

/** Wait for text to appear anywhere on the page */
export async function waitForText(page: Page, text: string, timeout = 10_000): Promise<void> {
  await page.waitForFunction(
    (t: string) => document.body.innerText.includes(t),
    { timeout },
    text,
  );
}
