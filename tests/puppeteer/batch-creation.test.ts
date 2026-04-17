/**
 * Batch Creation Puppeteer tests.
 * Validates: Requirements 12.2
 *
 * Prerequisites: dev server running at localhost:5173, valid test credentials (owner role).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Browser, Page } from 'puppeteer';
import {
  launchBrowser,
  newPage,
  login,
  navigateTo,
  waitForText,
  elementExists,
} from './setup';

describe('Batch Creation — Friendly Naming', () => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    browser = await launchBrowser();
    page = await newPage(browser);
    await login(page);
  });

  afterAll(async () => {
    await browser?.close();
  });

  it('should generate a friendly Batch_Name when no name is provided', async () => {
    await navigateTo(page, '/batches');

    // Click "+ New Batch" button
    const newBatchBtn = await page.waitForSelector(
      'button',
      { timeout: 10_000 },
    );
    const buttons = await page.$$('button');
    for (const btn of buttons) {
      const text = await page.evaluate((el) => el.textContent?.trim() ?? '', btn);
      if (text.includes('New Batch')) {
        await btn.click();
        break;
      }
    }

    // Wait for the form to appear
    await page.waitForTimeout(500);

    // Fill required fields — leave name empty for auto-generation
    // Flock type defaults to "broiler"

    // Birds Stocked
    const birdsInput = await page.$('input[type="number"][inputmode="numeric"]');
    if (birdsInput) {
      await birdsInput.click({ clickCount: 3 });
      await birdsInput.type('50');
    }

    // Start Date — use today's date (already defaulted)

    // Initial Investment
    const decimalInputs = await page.$$('input[type="number"][inputmode="decimal"]');
    if (decimalInputs.length >= 1) {
      await decimalInputs[0].click({ clickCount: 3 });
      await decimalInputs[0].type('25');
    }

    // Chick Cost
    if (decimalInputs.length >= 2) {
      await decimalInputs[1].click({ clickCount: 3 });
      await decimalInputs[1].type('60');
    }

    // Submit the form
    const createBtn = await page.$('button');
    const allButtons = await page.$$('button');
    for (const btn of allButtons) {
      const text = await page.evaluate((el) => el.textContent?.trim() ?? '', btn);
      if (text === 'Create Batch') {
        await btn.click();
        break;
      }
    }

    // Wait for success message
    await waitForText(page, 'Batch created', 15_000);

    // Verify the batch list now shows a batch with the friendly name format
    // Format: "Broilers-YYYY-MM-DD-A"
    const today = new Date().toISOString().slice(0, 10);
    const expectedPattern = `Broilers-${today}`;

    // Check that the page contains text matching the pattern
    const pageText = await page.evaluate(() => document.body.innerText);
    const hasFriendlyName = pageText.includes(expectedPattern);
    expect(hasFriendlyName).toBe(true);
  });
});
