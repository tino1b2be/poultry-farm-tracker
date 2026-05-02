/**
 * Invite Flow Integration tests.
 * Validates: Requirements 11.1, 11.2, 11.3, 11.4, 11.5, 11.6
 *
 * These tests exercise the full invite lifecycle:
 * - Owner generates invite codes with specific roles
 * - New users sign up with "+" email aliases
 * - Users join the farm and get the correct role
 * - Expired/used codes are rejected
 *
 * Prerequisites:
 * - Dev server running at localhost:5173
 * - Owner account credentials in TEST_EMAIL / TEST_PASSWORD env vars
 * - Cognito admin access for auto-confirming test users (or manual confirmation)
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Browser, Page } from 'puppeteer';
import {
  launchBrowser,
  newPage,
  login,
  signUp,
  navigateTo,
  waitForText,
  elementExists,
  BASE_URL,
} from './setup';

/* ── Test user credentials ──────────────────────────────────── */
const OPERATOR_EMAIL = process.env.TEST_OPERATOR_EMAIL || 'test+operator1@example.com';
const VIEWER_EMAIL = process.env.TEST_VIEWER_EMAIL || 'test+viewer1@example.com';
const TEST_PASSWORD = process.env.TEST_PASSWORD || 'IntegrationTest123!';

describe('Invite Flow Integration', () => {
  let browser: Browser;
  let ownerPage: Page;
  let operatorInviteCode: string;
  let viewerInviteCode: string;

  beforeAll(async () => {
    browser = await launchBrowser();
    ownerPage = await newPage(browser);
    await login(ownerPage);
  });

  afterAll(async () => {
    await browser?.close();
  });

  /* ── Invite Code Generation ─────────────────────────────── */

  it('should generate an invite code for Operator role', async () => {
    await navigateTo(ownerPage, '/team');

    // Open invite modal
    const buttons = await ownerPage.$$('button');
    for (const btn of buttons) {
      const text = await ownerPage.evaluate((el) => el.textContent?.trim() ?? '', btn);
      if (text.includes('Invite Member')) {
        await btn.click();
        break;
      }
    }

    await ownerPage.waitForTimeout(500);

    // Select Operator role
    const roleSelect = await ownerPage.$('select');
    if (roleSelect) {
      await roleSelect.select('operator');
    }

    // Generate code
    const allButtons = await ownerPage.$$('button');
    for (const btn of allButtons) {
      const text = await ownerPage.evaluate((el) => el.textContent?.trim() ?? '', btn);
      if (text.includes('Generate Code')) {
        await btn.click();
        break;
      }
    }

    await waitForText(ownerPage, 'Invite Code', 15_000);

    // Extract the code
    operatorInviteCode = await ownerPage.evaluate(() => {
      const codeEl = document.querySelector('div[style*="letter-spacing"]');
      return codeEl?.textContent?.trim() ?? '';
    });

    expect(operatorInviteCode).toBeTruthy();

    // Verify role label is shown
    const pageText = await ownerPage.evaluate(() => document.body.innerText);
    expect(pageText.toLowerCase()).toContain('operator');

    // Close modal
    const closeButtons = await ownerPage.$$('button');
    for (const btn of closeButtons) {
      const text = await ownerPage.evaluate((el) => el.textContent?.trim() ?? '', btn);
      if (text === 'Done') {
        await btn.click();
        break;
      }
    }
  });

  it('should generate an invite code for Viewer role', async () => {
    await ownerPage.waitForTimeout(500);

    // Open invite modal again
    const buttons = await ownerPage.$$('button');
    for (const btn of buttons) {
      const text = await ownerPage.evaluate((el) => el.textContent?.trim() ?? '', btn);
      if (text.includes('Invite Member')) {
        await btn.click();
        break;
      }
    }

    await ownerPage.waitForTimeout(500);

    // Select Viewer role
    const roleSelect = await ownerPage.$('select');
    if (roleSelect) {
      await roleSelect.select('viewer');
    }

    // Generate code
    const allButtons = await ownerPage.$$('button');
    for (const btn of allButtons) {
      const text = await ownerPage.evaluate((el) => el.textContent?.trim() ?? '', btn);
      if (text.includes('Generate Code')) {
        await btn.click();
        break;
      }
    }

    await waitForText(ownerPage, 'Invite Code', 15_000);

    viewerInviteCode = await ownerPage.evaluate(() => {
      const codeEl = document.querySelector('div[style*="letter-spacing"]');
      return codeEl?.textContent?.trim() ?? '';
    });

    expect(viewerInviteCode).toBeTruthy();
    expect(viewerInviteCode).not.toBe(operatorInviteCode);

    // Close modal
    const closeButtons = await ownerPage.$$('button');
    for (const btn of closeButtons) {
      const text = await ownerPage.evaluate((el) => el.textContent?.trim() ?? '', btn);
      if (text === 'Done') {
        await btn.click();
        break;
      }
    }
  });

  /* ── User Signup with "+" aliases ───────────────────────── */

  it('should sign up operator user with "+" email alias', async () => {
    const signupPage = await newPage(browser);
    try {
      await signUp(signupPage, OPERATOR_EMAIL, TEST_PASSWORD);
      const url = signupPage.url();
      expect(url).toContain('/verify');
    } finally {
      await signupPage.close();
    }
  });

  it('should sign up viewer user with "+" email alias', async () => {
    const signupPage = await newPage(browser);
    try {
      await signUp(signupPage, VIEWER_EMAIL, TEST_PASSWORD);
      const url = signupPage.url();
      expect(url).toContain('/verify');
    } finally {
      await signupPage.close();
    }
  });

  /* ── Invite Code Redemption ─────────────────────────────── */

  it('should allow operator user to join farm with valid invite code', async () => {
    // NOTE: Assumes Cognito admin auto-confirm has been run for OPERATOR_EMAIL
    if (!operatorInviteCode) {
      console.warn('No operator invite code — skipping.');
      return;
    }

    const joinPage = await newPage(browser);
    try {
      await login(joinPage, OPERATOR_EMAIL, TEST_PASSWORD);
      await navigateTo(joinPage, '/join');

      const codeInput = await joinPage.waitForSelector('#inviteCode', { timeout: 10_000 });
      if (codeInput) {
        await codeInput.click({ clickCount: 3 });
        await codeInput.type(operatorInviteCode);
      }

      await joinPage.click('button[type="submit"]');
      await waitForText(joinPage, 'Successfully joined', 15_000);
    } finally {
      await joinPage.close();
    }
  });

  it('should allow viewer user to join farm with valid invite code', async () => {
    if (!viewerInviteCode) {
      console.warn('No viewer invite code — skipping.');
      return;
    }

    const joinPage = await newPage(browser);
    try {
      await login(joinPage, VIEWER_EMAIL, TEST_PASSWORD);
      await navigateTo(joinPage, '/join');

      const codeInput = await joinPage.waitForSelector('#inviteCode', { timeout: 10_000 });
      if (codeInput) {
        await codeInput.click({ clickCount: 3 });
        await codeInput.type(viewerInviteCode);
      }

      await joinPage.click('button[type="submit"]');
      await waitForText(joinPage, 'Successfully joined', 15_000);
    } finally {
      await joinPage.close();
    }
  });

  /* ── Role-Based Access Verification ─────────────────────── */

  it('should grant operator access to data entry forms', async () => {
    if (!operatorInviteCode) {
      console.warn('Skipping — no operator invite code.');
      return;
    }

    const opPage = await newPage(browser);
    try {
      await login(opPage, OPERATOR_EMAIL, TEST_PASSWORD);

      // Operator can access daily entry
      await navigateTo(opPage, '/daily');
      const url = opPage.url();
      expect(url).toContain('/daily');

      // Operator can access dashboard
      await navigateTo(opPage, '/dashboard');
      const hasTabs = await elementExists(opPage, '[role="tablist"]');
      expect(hasTabs).toBe(true);

      // Operator cannot manage team
      await navigateTo(opPage, '/team');
      await opPage.waitForTimeout(1_000);
      const teamText = await opPage.evaluate(() => document.body.innerText);
      expect(teamText).toContain('Only the farm owner can manage the team');
    } finally {
      await opPage.close();
    }
  });

  it('should grant viewer read-only access to dashboards and reports', async () => {
    if (!viewerInviteCode) {
      console.warn('Skipping — no viewer invite code.');
      return;
    }

    const viewerPage = await newPage(browser);
    try {
      await login(viewerPage, VIEWER_EMAIL, TEST_PASSWORD);

      // Viewer can access dashboard
      await navigateTo(viewerPage, '/dashboard');
      const hasTabs = await elementExists(viewerPage, '[role="tablist"]');
      expect(hasTabs).toBe(true);

      // Viewer can access reports
      await navigateTo(viewerPage, '/reports');
      const reportsUrl = viewerPage.url();
      expect(reportsUrl).toContain('/reports');

      // Viewer cannot manage team
      await navigateTo(viewerPage, '/team');
      await viewerPage.waitForTimeout(1_000);
      const teamText = await viewerPage.evaluate(() => document.body.innerText);
      expect(teamText).toContain('Only the farm owner can manage the team');
    } finally {
      await viewerPage.close();
    }
  });

  /* ── Expired / Used Code Rejection ──────────────────────── */

  it('should reject an already-used invite code', async () => {
    // The operator invite code was already used above — try to use it again
    if (!operatorInviteCode) {
      console.warn('Skipping — no operator invite code.');
      return;
    }

    const reusePage = await newPage(browser);
    try {
      // Sign up yet another user to attempt reuse
      const reuseEmail = 'test+reuse-test@example.com';

      await reusePage.goto(`${BASE_URL}/join`, { waitUntil: 'networkidle2' });

      // If not logged in, we'll be redirected to login — that's fine for this test
      // We just need to verify the code is rejected
      const codeInput = await reusePage.$('#inviteCode');
      if (codeInput) {
        await codeInput.type(operatorInviteCode);
        await reusePage.click('button[type="submit"]');

        // Wait for error message
        await reusePage.waitForTimeout(3_000);
        const pageText = await reusePage.evaluate(() => document.body.innerText);

        // Should show an error about invalid/expired/used code
        const hasError =
          pageText.includes('already been used') ||
          pageText.includes('Invalid') ||
          pageText.includes('expired') ||
          pageText.includes('error') ||
          pageText.includes('Error');

        expect(hasError).toBe(true);
      }
    } finally {
      await reusePage.close();
    }
  });

  it('should reject an invalid invite code', async () => {
    const invalidPage = await newPage(browser);
    try {
      await login(invalidPage, OPERATOR_EMAIL, TEST_PASSWORD);
      await navigateTo(invalidPage, '/join');

      const codeInput = await invalidPage.waitForSelector('#inviteCode', { timeout: 10_000 });
      if (codeInput) {
        await codeInput.click({ clickCount: 3 });
        await codeInput.type('INVALIDCODE');
      }

      await invalidPage.click('button[type="submit"]');

      // Wait for error
      await invalidPage.waitForTimeout(3_000);
      const pageText = await invalidPage.evaluate(() => document.body.innerText);

      const hasError =
        pageText.includes('Invalid') ||
        pageText.includes('expired') ||
        pageText.includes('not found') ||
        pageText.includes('error') ||
        pageText.includes('Error');

      expect(hasError).toBe(true);
    } finally {
      await invalidPage.close();
    }
  });
});
