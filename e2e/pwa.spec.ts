import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { completeSetup, openApp } from './helpers';

test.describe('installable app', () => {
  test('links a manifest scoped to /budget-planner/ with its icons', async ({ page, request }) => {
    await page.goto('./');
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    const manifest = await (await request.get(href!)).json();

    expect(manifest.scope).toBe('/budget-planner/');
    expect(manifest.start_url).toBe('/budget-planner/');
    expect(manifest.display).toBe('standalone');
    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
    for (const icon of manifest.icons) {
      const response = await request.get(icon.src);
      expect(response.headers()['content-type']).toBe('image/png');
    }
    const touch = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
    expect((await request.get(touch!)).headers()['content-type']).toBe('image/png');
  });

  test('Chrome finds nothing stopping it being installed', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Uses the Chrome DevTools protocol');
    await openApp(page);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    const cdp = await page.context().newCDPSession(page);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    // Playwright's contexts are like private windows, which Chrome never installs from.
    expect(installabilityErrors.filter((e) => e.errorId !== 'in-incognito')).toEqual([]);
  });

  test('opens and saves with no network', async ({ page, context, browserName }) => {
    // Playwright's WebKit can't serve a reload from a service worker while offline.
    test.skip(browserName === 'webkit', 'Checked by hand on a real iPhone');
    await openApp(page);
    await completeSetup(page);
    // Wait for the number: that's when setup has been saved.
    await expect(page.getByRole('link', { name: 'Spend', exact: true })).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));

    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('body[data-ready="true"]')).toBeAttached();
    await page.getByRole('link', { name: 'Spend', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Spend', exact: true })).toBeVisible();
    await page.getByLabel('Log a spend').fill('coffee 3.40');
    await page.keyboard.press('Enter');
    await expect(page.getByText('£3.40').first()).toBeVisible();
    await page.reload();
    await expect(page.getByText('£3.40').first()).toBeVisible();
  });
});

test.describe('Add to Home Screen guide', () => {
  const guide = 'Add it to your Home Screen';

  test('shows on an iPhone before setup, and not elsewhere', async ({ page }) => {
    await openApp(page);
    await expect(page.getByRole('heading', { name: guide })).toHaveCount(
      test.info().project.name === 'iphone' ? 1 : 0,
    );
  });

  test('is not shown once opened from the Home Screen', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await openApp(page);
    await expect(page.getByRole('button', { name: 'Set up my budget' })).toBeVisible();
    await expect(page.getByRole('heading', { name: guide })).toHaveCount(0);
  });

  test('tells someone with a budget to back it up first', async ({ page }) => {
    test.skip(test.info().project.name !== 'iphone');
    await openApp(page);
    await completeSetup(page);
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByRole('heading', { name: guide })).toBeVisible();
    await expect(page.getByText(/back up your budget first/i)).toBeVisible();
  });
});

test('the offline file has no manifest and no service worker', async ({ page }) => {
  test.skip(test.info().project.name === 'android' || test.info().project.name === 'iphone');
  await page.goto(pathToFileURL(resolve('dist/offline/budget.html')).href);
  await expect(page.getByRole('button', { name: 'Set up my budget' })).toBeVisible();
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
});

test('says it is not financial advice', async ({ page }) => {
  await openApp(page);
  await completeSetup(page);
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByText(/not financial advice/i)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Disclaimer and privacy' })).toHaveAttribute(
    'href',
    '/disclaimer/',
  );
});
