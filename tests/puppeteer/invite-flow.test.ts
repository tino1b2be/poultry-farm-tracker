/**
 * Invite Flow Puppeteer tests.
 * Validates: Requirements 12.4
 *
 * Prerequisites:
 * - Dev server running at localhost:5173
 * - Owner account credentials in TEST_EMAIL / TEST_PASSWORD env vars
 * - Cognito user pool accessible for "+" alias signups
 *
 * NOTE: These tests create real Cognito users with "+" email aliases.
 * Email verification must be handled externally (e.g., Cognito admin auto-confirm).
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

const OPERATOR_EMAIL = process.env.TEST_OPERATOR_EMAIL || 'test+operator1@example.com';
const OPERATOR_PASSWORD = 'TestOperator123!';

describe('Invite Flow', () => {
  let browser: Browser;
  let ownerPage: Page;
  let inviteCode: string;

  beforeAll(async () => {
    browser = await launchBrowser();
    ownerPage = await newPage(browser);
    await login(ownerPage);
  });

  afterAll(async () => {
    await browser?.close();
  });

  it('should allow owner to generate an invite code', async () => {
    await navigateTo(ownerPage, '/team');

    // Click "+ Invite Member" button
    const buttons = await ownerPage.$$('button');
    for (const btn of buttons) {
      const text = await ownerPage.evaluate((el) => el.textContent?.trim() ?? '', btn);
      if (text.includes('Invite Member')) {
        await btn.click();
        break;
      }
    }

    // Wait for the invite modal to appear
    await ownerPage.waitForTimeout(500);

    // Select "Operator" role (default)
    const roleSelect = await ownerPage.$('select');
    if (roleSelect) {
      await roleSelect.select('operator');
    }

    // Click "Generate Code"
    const modalButtons = await ownerPage.$$('button');
    for (const btn of modalButtons) {
      const text = await ownerPage.evaluate((el) => el.textContent?.trim() ?? '', btn);
      if (text.includes('Generate Code')) {
        await btn.click();
        break;
      }
    }

    // Wait for the invite code to appear
    await waitForText(ownerPage, 'Invite Code', 15_000);

    // Extract the invite code from the modal
    // The code is displayed in a large font div inside the modal
    inviteCode = await ownerPage.evaluate(() => {
      const codeEl = document.querySelector('div[style*="letter-spacing"]');
      return codeEl?.textContent?.trim() ?? '';
    });

    expect(inviteCode).toBeTruthy();
    expect(inviteCode.length).toBeGreaterThan(0);

    // Close the modal
    const doneButtons = await ownerPage.$$('button');
    for (const btn of doneButtons) {
      const text = await ownerPage.evaluate((el) => el.textContent?.trim() ?? '', btn);
      if (text === 'Done') {
        await btn.click();
        break;
      }
    }
  });

  it('should allow a new user to sign up with a "+" email alias', async () => {
    const newUserPage = await newPage(browser);

    try {
      await signUp(newUserPage, OPERATOR_EMAIL, OPERATOR_PASSWORD);

      // Should be redirected to /verify page
      const url = newUserPage.url();
      expect(url).toContain('/verify');
    } finally {
      await newUserPage.close();
    }
  });

  it('should allow a verified user to join the farm using the invite code', async () => {
    // NOTE: This test assumes the user has been auto-confirmed via Cognito admin API.
    // In a real CI pipeline, you'd call adminConfirmSignUp before this step.

    if (!inviteCode) {
      console.warn('No invite code available — skipping join test.');
      return;
    }

    const joinPage = await newPage(browser);

    try {
      // Log in as the new operator user
      await login(joinPage, OPERATOR_EMAIL, OPERATOR_PASSWORD);

      // Navigate to join farm page
      await navigateTo(joinPage, '/join');

      // Fill in the invite code
      const codeInput = await joinPage.waitForSelector('#inviteCode', { timeout: 10_000 });
      if (codeInput) {
        await codeInput.click({ clickCount: 3 });
        await codeInput.type(inviteCode);
      }

      // Submit
      await joinPage.click('button[type="submit"]');

      // Wait for success message
      await waitForText(joinPage, 'Successfully joined', 15_000);
    } finally {
      await joinPage.close();
    }
  });

  it('should enforce role-based access for the operator', async () => {
    if (!inviteCode) {
      console.warn('No invite code available — skipping role check.');
      return;
    }

    const opPage = await newPage(browser);

    try {
      await login(opPage, OPERATOR_EMAIL, OPERATOR_PASSWORD);

      // Operator should be able to access the dashboard
      await navigateTo(opPage, '/dashboard');
      const hasTabs = await elementExists(opPage, '[role="tablist"]');
      expect(hasTabs).toBe(true);

      // Operator should be able to access daily entry
      await navigateTo(opPage, '/daily');
      const url = opPage.url();
      expect(url).toContain('/daily');

      // Operator should NOT be able to manage team (owner-only)
      await navigateTo(opPage, '/team');
      await opPage.waitForTimeout(1_000);
      const pageText = await opPage.evaluate(() => document.body.innerText);
      expect(pageText).toContain('Only the farm owner can manage the team');
    } finally {
      await opPage.close();
    }
  });
});
