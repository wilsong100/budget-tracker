// The app's side of sync. The code that does it is premium.js, fetched at run time: without a
// licence the server refuses it, and everything here stays hidden.
import { signal } from '@preact/signals';
import { buildTarget, canSync } from '../build-target';
import type { SyncController, SyncStatus } from '../sync';
import { budget, hooks, requireStore, setSyncHealth, setUp } from './state';

export const syncStatus = signal<SyncStatus | null>(null);
export let sync: SyncController | null = null;

export const PROVIDER_LABELS = { google: 'Google Drive', dropbox: 'Dropbox' } as const;

/**
 * If this page load is a provider sending the browser back from sign-in, returns the address
 * and takes the token out of it, so it isn't left in the history. Call before the router.
 */
export function takeSignInReturn(): string | null {
  if (!/[?#&]state=bp-/.test(location.href)) return null;
  const url = location.href;
  history.replaceState(null, '', `${location.pathname}#/settings`);
  return url;
}

function deviceName(): string {
  const agent = navigator.userAgent;
  if (/iPhone/.test(agent)) return 'iPhone';
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1))
    return 'iPad';
  if (/Android/.test(agent)) return 'Android phone';
  if (/Windows/.test(agent)) return 'Windows computer';
  if (/Macintosh/.test(agent)) return 'Mac';
  return 'Computer';
}

let attempts = 0;

export async function startSync(returnUrl: string | null): Promise<void> {
  if (!canSync(buildTarget())) return;
  const base = import.meta.env.BASE_URL;
  let module: typeof import('../sync');
  try {
    module = (await import(
      /* @vite-ignore */ `${base}premium.js${attempts++ ? `?retry=${attempts}` : ''}`
    )) as typeof import('../sync');
  } catch {
    // Not licensed, or offline. Try again when the signal comes back.
    addEventListener('online', () => void startSync(returnUrl), { once: true });
    if (await requireStore().getMeta('sync'))
      setSyncHealth({ lastSyncedAt: null, state: 'offline' });
    return;
  }
  sync = await module.createSync({
    store: requireStore(),
    redirectUri: `${location.origin}${base}`,
    returnUrl,
    navigate: (url) => location.assign(url),
    isSetUp: () => setUp.value && !budget.value.prefs.example,
    deviceName: deviceName(),
    onStatus(status) {
      syncStatus.value = status;
      setSyncHealth(
        status.provider === null
          ? null
          : {
              lastSyncedAt: status.lastSyncedAt,
              state: status.phase,
              provider: PROVIDER_LABELS[status.provider],
            },
      );
    },
  });
  // Deleting the budget is for this device only: stop syncing first, or it would empty them all.
  hooks.beforeClear = () => sync!.disconnect();
}
