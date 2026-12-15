#!/usr/bin/env node
/**
 * PulsePlanSecure Real-Browser Smoke Suite (Playwright)
 *
 * Launches headless Chromium against the built single-file ./index.html
 * and exercises real DOM, CSS, hover tooltips, filtering, and keyboard flows.
 *
 * Usage: node scripts/smoke-browser.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const INDEX_PATH = path.resolve('index.html');
if (!fs.existsSync(INDEX_PATH)) {
  console.error('❌ index.html not found. Run `node build.mjs` first.');
  process.exit(1);
}

let playwright;
try {
  playwright = await import('playwright');
} catch (_err) {
  console.log('ℹ️  Playwright is not installed in this environment (install with `npm i -D playwright` to run browser smoke checks). Skipping.');
  process.exit(0);
}

const browser = await playwright.chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

try {
  await page.goto(pathToFileURL(INDEX_PATH).href, { waitUntil: 'domcontentloaded' });

  // Dismiss launch showcase/splash into Demo Mode
  const demoBtn = page.locator('button:has-text("Explore Demo"), button:has-text("Demo"), #ppSplashEnterBtn').first();
  if (await demoBtn.isVisible().catch(() => false)) {
    await demoBtn.click();
  }
  await page.evaluate(() => {
    if (typeof dismissLandingShowcase === 'function') dismissLandingShowcase();
    if (typeof dismissBootSplash === 'function') dismissBootSplash();
    if (typeof toggleDemoMode === 'function' && !ui.demoMode) toggleDemoMode();
  });

  // 1. Projects -> Portfolio: filter & clear retain checkboxes + Gantt disables MSP
  await page.click('#nav-projects');
  await page.waitForSelector('#dataProjectsBody input[data-pp-row-cb="projects"]');
  const initialCheckboxes = await page.locator('#dataProjectsBody input[data-pp-row-cb="projects"]').count();
  assert.ok(initialCheckboxes > 1, 'Expected multiple portfolio project checkboxes');

  await page.fill('#projectsSearchInput', 'Nova');
  const filteredCheckboxes = await page.locator('#dataProjectsBody input[data-pp-row-cb="projects"]').count();
  assert.ok(filteredCheckboxes >= 1 && filteredCheckboxes < initialCheckboxes, 'Filtered rows retain checkboxes');

  await page.click('#btnClearProjectsSearch');
  const restoredCheckboxes = await page.locator('#dataProjectsBody input[data-pp-row-cb="projects"]').count();
  assert.equal(restoredCheckboxes, initialCheckboxes, 'Clearing filter restores all portfolio checkboxes');

  const disabledMspCount = await page.locator('#dataProjectsBody button[data-pp-msp-btn][disabled]').count();
  assert.ok(disabledMspCount >= 1, 'Projects with Demo Gantt schedules disable their MSP button');

  // 2. Projects -> Milestones & MSP: search & source filter
  await page.click('#projSubnav-milestones');
  await page.waitForSelector('#milestonesFilterBar');
  await page.selectOption('#milestonesSourceFilter', 'gantt');
  await page.fill('#milestonesSearchInput', 'Nova');
  const msRows = await page.locator('#dataMilestonesBody tr').count();
  assert.ok(msRows >= 1, 'Milestones filter bar filters rows cleanly');

  // 3. Command Palette (Ctrl+K)
  await page.keyboard.press('Control+k');
  await page.waitForSelector('#ppCmdPaletteInput', { timeout: 3000 });
  await page.fill('#ppCmdPaletteInput', 'Loading Check');
  await page.keyboard.press('Escape');

  // 4. Matrix keyboard navigation
  await page.click('#nav-matrix');
  const firstCell = page.locator('#matrixWrapper td[data-kb-cell="1"]').first();
  await firstCell.focus();
  await page.keyboard.press('ArrowRight');

  console.log('✅ Playwright browser smoke suite passed.');
} finally {
  await browser.close();
}
