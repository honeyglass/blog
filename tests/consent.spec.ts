import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';

/**
 * Google Analytics loads only after the visitor accepts the category "analytics" in the
 * cookie banner, and stays off after "Reject all". The footer opens the choice again.
 *
 * The browser has no network (scripts/browser-server.ts), so the two third parties are
 * answered here: the banner's library with the file cdn.jsdelivr.net serves under the URL
 * below, and Google Tag Manager with an empty script whose requests are counted. A new
 * version in public/cookieconsent.js asks for another URL, which nothing answers, so these
 * tests fail until the file in tests/fixtures/ follows.
 */

const BANNER =
  'https://cdn.jsdelivr.net/gh/orestbida/cookieconsent@v3.0.0/dist/cookieconsent.umd.js';
const BANNER_FILE = fileURLToPath(
  new URL('./fixtures/cookieconsent-3.0.0.umd.js', import.meta.url),
);

/** The URLs asked of Google so far, one list per test. */
let asked: string[];

test.beforeEach(async ({ context, baseURL }) => {
  asked = [];
  const preview = new URL(baseURL!).origin;
  await context.route('**', route => {
    const url = route.request().url();
    if (new URL(url).origin === preview) return route.continue();
    if (url === BANNER) {
      return route.fulfill({ path: BANNER_FILE, contentType: 'text/javascript' });
    }
    if (new URL(url).hostname.endsWith('.googletagmanager.com')) {
      asked.push(url);
      return route.fulfill({
        body: '',
        contentType: 'text/javascript',
        headers: { 'access-control-allow-origin': '*' },
      });
    }
    return route.abort();
  });
  await context.addInitScript(() => {
    // The banner stays away from bots, and takes a browser under automation for one.
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
    // Partytown fires pt0 once it has run every script it found on the page.
    document.addEventListener('pt0', () => {
      document.documentElement.dataset.partytownDone = '';
    });
  });
});

const banner = (page: Page) => page.getByRole('dialog', { name: 'We use cookies' });

const settings = (page: Page) => page.getByRole('dialog', { name: 'Manage cookie preferences' });

/** Waits until Partytown has run what the page gave it, so a script it did not run stays unrun. */
async function partytownDone(page: Page) {
  await expect(page.locator('html[data-partytown-done]')).toBeAttached();
}

/** Opens the archive by a click, which swaps the page without a reload (ClientRouter). */
async function openArchive(page: Page) {
  await page.getByText('Blog', { exact: true }).click();
  await expect(page).toHaveURL(/\/blog/);
  await expect(page).toHaveTitle('Blog | honey.glass');
}

test('asks nothing of Google before the visitor chooses', async ({ page }) => {
  await page.goto('/');
  await expect(banner(page)).toBeVisible();
  await partytownDone(page);

  expect(asked).toEqual([]);
});

test('asks nothing of Google after "Reject all", on the next page neither', async ({ page }) => {
  await page.goto('/');
  await banner(page).getByRole('button', { name: 'Reject all' }).click();
  await openArchive(page);
  await page.reload();
  await partytownDone(page);

  await expect(banner(page)).toBeHidden();
  expect(asked).toEqual([]);
});

test('loads Google Analytics after "Accept all"', async ({ page }) => {
  await page.goto('/');
  await banner(page).getByRole('button', { name: 'Accept all' }).click();

  await expect.poll(() => asked).toHaveLength(1);
});

test('loads Google Analytics on the next page of a visitor who accepted', async ({ page }) => {
  await page.goto('/');
  await banner(page).getByRole('button', { name: 'Accept all' }).click();
  await expect.poll(() => asked).toHaveLength(1);
  await openArchive(page);

  await expect.poll(() => asked).toHaveLength(2);
});

test('still asks for a choice on the next page, and follows it', async ({ page }) => {
  await page.goto('/');
  await expect(banner(page)).toBeVisible();
  await openArchive(page);
  await banner(page).getByRole('button', { name: 'Accept all' }).click();

  await expect.poll(() => asked).toHaveLength(1);
});

test('opens the cookie settings from the footer, on the next page too', async ({ page }) => {
  await page.goto('/');
  await banner(page).getByRole('button', { name: 'Reject all' }).click();
  await page.getByRole('button', { name: 'Cookie settings' }).click();
  await expect(settings(page)).toBeVisible();
  // The close button is an icon, which has no size without the CDN's styles.
  await page.keyboard.press('Escape');
  await expect(settings(page)).toBeHidden();

  await openArchive(page);
  await page.getByRole('button', { name: 'Cookie settings' }).click();
  await expect(settings(page)).toBeVisible();
});

test('stops Google Analytics at once when the visitor withdraws', async ({ page }) => {
  await page.goto('/');
  await banner(page).getByRole('button', { name: 'Accept all' }).click();
  await expect.poll(() => asked).toHaveLength(1);

  // What runs already ends only with the page, so the withdrawal has to load it anew.
  const reloaded = page.waitForEvent('load');
  await page.getByRole('button', { name: 'Cookie settings' }).click();
  await settings(page).getByRole('button', { name: 'Reject all' }).click();
  await reloaded;
  await partytownDone(page);

  await expect(banner(page)).toBeHidden();
  expect(asked).toHaveLength(1);
});
