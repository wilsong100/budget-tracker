import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { completeSetup, openApp } from './helpers';

// The built premium.js, served as the Worker would to a licence holder, with a stand-in Dropbox.
interface Folder {
  files: Map<string, { text: string; rev: number }>;
  rev: number;
  /** The account signing in, and whether its token is being refused. */
  account: string;
  refused: boolean;
  /** Requests to our own site that carried anything. */
  sentToUs: string[];
}
const newFolder = (): Folder => ({
  files: new Map(),
  rev: 0,
  account: 'dbid:one',
  refused: false,
  sentToUs: [],
});

async function licensed(context: BrowserContext, folder: Folder) {
  // No service worker here, so every request can be intercepted. (Blocking them outright would
  // make the app think it was in a private window.)
  await context.addInitScript(() => {
    if ('serviceWorker' in navigator)
      navigator.serviceWorker.register = () => new Promise(() => {});
  });
  await context.route('**/budget-planner/premium.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: readFileSync('dist/premium/premium.js', 'utf8'),
    }),
  );
  context.on('request', (request) => {
    const url = new URL(request.url());
    // Dropbox sends the browser back with a one-time code, useless without the key kept on the
    // device. Anything else with a query or a body would be us being told something.
    const signInReturn = /^\?code=abc&state=bp-dropbox-[\w-]+$/.test(url.search);
    if (url.hostname === 'localhost' && (request.method() !== 'GET' || url.search) && !signInReturn)
      folder.sentToUs.push(request.url());
  });
  await context.route('https://www.dropbox.com/oauth2/authorize**', (route) => {
    const q = new URL(route.request().url()).searchParams;
    const back = `${q.get('redirect_uri')}?code=abc&state=${q.get('state')}`;
    return route.fulfill({
      contentType: 'text/html',
      body: `<script>location.replace(${JSON.stringify(back)})</script>`,
    });
  });
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'POST, OPTIONS',
  };
  await context.route(/https:\/\/(api|content)\.dropboxapi\.com\//, (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const reply = (body: unknown) =>
      route.fulfill({
        headers: cors,
        contentType: 'application/json',
        body: typeof body === 'string' ? body : JSON.stringify(body),
      });
    const path = new URL(request.url()).pathname;
    const arg = () => JSON.parse(request.headers()['dropbox-api-arg']!) as { path: string };
    if (path.endsWith('/token')) {
      return reply({
        access_token: 'a',
        refresh_token: 'r',
        expires_in: 14_400,
        account_id: folder.account,
      });
    }
    if (folder.refused) return route.fulfill({ status: 401, headers: cors });
    if (path.endsWith('/list_folder')) {
      return reply({
        has_more: false,
        entries: [...folder.files].map(([name, f]) => ({
          '.tag': 'file',
          name,
          rev: String(f.rev),
        })),
      });
    }
    if (path.endsWith('/upload')) {
      folder.files.set(arg().path.slice(1), {
        text: request.postData() ?? '',
        rev: ++folder.rev,
      });
      return reply({});
    }
    if (path.endsWith('/download')) return reply(folder.files.get(arg().path.slice(1))!.text);
    if (path.endsWith('/delete_v2')) {
      folder.files.delete((request.postDataJSON() as { path: string }).path.slice(1));
      return reply({});
    }
    return route.fulfill({ status: 404 });
  });
}

// Read from the sync panel, not the status chip: Playwright's WebKit is taken for a private
// window, and that warning rightly comes first on the chip.
const synced = (page: Page) => expect(page.getByText(/Last synced/)).toBeVisible();

async function connectFromSettings(page: Page) {
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Connect Dropbox' }).click();
}

test('without a licence there is no sync', async ({ page }) => {
  await openApp(page);
  await completeSetup(page);
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Keeping your budget safe' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sync between devices' })).toHaveCount(0);
});

test('a second device gets the budget and new spends, and nothing comes to us', async ({
  page,
  context,
  browser,
}) => {
  const folder = newFolder();
  await licensed(context, folder);
  await openApp(page);
  await completeSetup(page);
  await connectFromSettings(page);
  await synced(page);
  expect(page.url()).not.toContain('code=');

  const other = await browser.newContext();
  await licensed(other, folder);
  const phone = await other.newPage();
  await openApp(phone, test.info().project.use.baseURL);
  await phone.getByRole('button', { name: 'Connect Dropbox' }).click();
  await expect(phone.getByRole('link', { name: 'Spend', exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Spend', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Spend', exact: true })).toBeVisible();
  await page.getByLabel('Log a spend').fill('coffee 3.40');
  await page.getByLabel('Log a spend').press('Enter');
  // Five seconds after the change it goes up; the other device fetches on "Sync now".
  await expect
    .poll(() => [...folder.files.values()].some((f) => f.text.includes('coffee')), {
      timeout: 15_000,
    })
    .toBe(true);
  await phone.getByRole('link', { name: 'Settings' }).click();
  await phone.getByRole('button', { name: 'Sync now' }).click();
  await phone.getByRole('link', { name: 'Spend', exact: true }).click();
  await expect(phone.getByText('£3.40').first()).toBeVisible();

  expect(folder.sentToUs).toEqual([]);
  await other.close();
});

test('asks what to do when both already have a budget', async ({ page, context, browser }) => {
  const folder = newFolder();
  await licensed(context, folder);
  await openApp(page);
  await completeSetup(page);
  await connectFromSettings(page);
  await synced(page);

  const other = await browser.newContext();
  await licensed(other, folder);
  const second = await other.newPage();
  await openApp(second, test.info().project.use.baseURL);
  await completeSetup(second);
  await connectFromSettings(second);
  await expect(second.getByText('Dropbox already holds a budget.')).toBeVisible();
  expect(folder.files.size).toBe(1);
  await second.getByRole('button', { name: 'Merge both' }).click();
  await synced(second);
  await expect(second.getByTestId('devices').getByRole('listitem')).toHaveCount(1);
  expect(folder.files.size).toBe(2);
  await other.close();
});

test('deleting the budget on one device leaves the cloud copy', async ({ page, context }) => {
  const folder = newFolder();
  await licensed(context, folder);
  await openApp(page);
  await completeSetup(page);
  await connectFromSettings(page);
  await synced(page);
  const before = [...folder.files.values()][0]!.text;

  await page.getByRole('button', { name: 'Delete my budget…' }).click();
  await page.getByRole('button', { name: 'Delete my budget', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Set up my budget' })).toBeVisible();
  expect([...folder.files.values()][0]!.text).toBe(before);
  await expect(page.getByRole('button', { name: 'Connect Dropbox' })).toBeVisible();
});

test('deleting while the sync module is unavailable still stops syncing', async ({
  page,
  context,
}) => {
  const folder = newFolder();
  await licensed(context, folder);
  await openApp(page);
  await completeSetup(page);
  await connectFromSettings(page);
  await synced(page);
  const before = [...folder.files.values()][0]!.text;

  await context.route('**/budget-planner/premium.js*', (route) => route.fulfill({ status: 501 }));
  await page.reload();
  await page.getByRole('button', { name: 'Delete my budget…' }).click();
  await page.getByRole('button', { name: 'Delete my budget', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Set up my budget' })).toBeVisible();

  await context.unroute('**/budget-planner/premium.js*');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Connect Dropbox' })).toBeVisible();
  expect([...folder.files.values()][0]!.text).toBe(before);
});

test('connecting again after deleting brings the budget back, and deletes nothing', async ({
  page,
  context,
}) => {
  const folder = newFolder();
  await licensed(context, folder);
  await openApp(page);
  await completeSetup(page);
  await connectFromSettings(page);
  await synced(page);

  await page.getByRole('button', { name: 'Delete my budget…' }).click();
  await page.getByRole('button', { name: 'Delete my budget', exact: true }).click();
  await page.getByRole('button', { name: 'Connect Dropbox' }).click();

  await page.getByRole('link', { name: 'Bills', exact: true }).click();
  await expect(page.getByText('Energy').first()).toBeVisible();
  expect([...folder.files.values()][0]!.text).toContain('Energy');
  expect([...folder.files.values()][0]!.text).not.toContain('"deleted":1');
});

test('reconnecting with a different account sends it nothing', async ({ page, context }) => {
  const folder = newFolder();
  await licensed(context, folder);
  await openApp(page);
  await completeSetup(page);
  await connectFromSettings(page);
  await synced(page);

  folder.refused = true;
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(page.getByRole('button', { name: 'Reconnect Dropbox' })).toBeVisible();
  folder.refused = false;
  folder.account = 'dbid:two';
  const before = folder.rev;
  await page.getByRole('button', { name: 'Reconnect Dropbox' }).click();

  await expect(page.getByText(/different Dropbox account/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reconnect Dropbox' })).toBeVisible();
  expect(folder.rev).toBe(before);

  folder.account = 'dbid:one';
  await page.getByRole('button', { name: 'Reconnect Dropbox' }).click();
  await synced(page);
  await expect(page.getByRole('button', { name: 'Sync now' })).toBeVisible();
});
