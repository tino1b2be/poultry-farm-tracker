/**
 * Batch Dropdown Puppeteer tests.
 * Validates: Requirements 12.3
 *
 * Prerequisites: dev server running at localhost:5173, valid test credentials,
 * at least 2 active batches with different start dates.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Browser, Page } from 'puppeteer';
import {
  launchBrowser,
  newPage,
  login,
  navigateTo,
  elementExists,
} from './setup';

describe('Batch Dropdown — Sorting & Date Display', () => {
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

  it('should show batch dropdown in Batch View', async () => {
    await navigateTo(page, '/dashboard');

    // Switch to Batch View
    const tabs = await page.$$('button[role="tab"]');
    for (const tab of tabs) {
      const text = await page.evaluate((el) => el.textContent?.trim() ?? '', tab);
      if (text === 'Batch View') {
        await tab.click();
        break;
      }
    }

    await page.waitForTimeout(1_000);

    const dropdownExists = await elementExists(page, 'select[aria-label="Select batch"]');
    expect(dropdownExists).toBe(true);
  });

  it('should display batches sorted by start date descending (newest first)', async () => {
    await navigateTo(page, '/dashboard');

    // Switch to Batch View
    const tabs = await page.$$('button[role="tab"]');
    for (const tab of tabs) {
      const text = await page.evaluate((el) => el.textContent?.trim() ?? '', tab);
      if (text === 'Batch View') {
        await tab.click();
        break;
      }
    }

    await page.waitForTimeout(1_500);

    // Get all option texts from the batch dropdown
    const options = await page.$$eval(
      'select[aria-label="Select batch"] option',
      (opts) => opts.map((o) => o.textContent?.trim() ?? ''),
    );

    if (options.length < 2) {
      // Not enough batches to verify ordering — skip gracefully
      console.warn('Fewer than 2 batches available; skipping sort order check.');
      return;
    }

    // Extract dates from bracket format: "BatchName [DD MMM YYYY] — id"
    const datePattern = /\[(\d{2} \w{3} \d{4})\]/;
    const dates = options
      .map((text) => {
        const match = text.match(datePattern);
        return match ? new Date(match[1]) : null;
      })
      .filter((d): d is Date => d !== null);

    // Verify descending order
    for (let i = 1; i < dates.length; i++) {
      expect(dates[i - 1].getTime()).toBeGreaterThanOrEqual(dates[i].getTime());
    }
  });

  it('should display start dates in brackets next to batch names', async () => {
    await navigateTo(page, '/dashboard');

    // Switch to Batch View
    const tabs = await page.$$('button[role="tab"]');
    for (const tab of tabs) {
      const text = await page.evaluate((el) => el.textContent?.trim() ?? '', tab);
      if (text === 'Batch View') {
        await tab.click();
        break;
      }
    }

    await page.waitForTimeout(1_500);

    // Get all option texts
    const options = await page.$$eval(
      'select[aria-label="Select batch"] option',
      (opts) => opts.map((o) => o.textContent?.trim() ?? ''),
    );

    if (options.length === 0) {
      console.warn('No batches available; skipping bracket date check.');
      return;
    }

    // Each option should contain a date in brackets: [DD MMM YYYY]
    const bracketPattern = /\[\d{2} \w{3} \d{4}\]/;
    for (const optText of options) {
      expect(optText).toMatch(bracketPattern);
    }
  });
});
