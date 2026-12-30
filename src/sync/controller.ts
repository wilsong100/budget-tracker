// Runs sync for the app: sign-in, when to sync, and what to show. One operation at a time,
// across tabs too.
import {
  cloudFiles,
  connectWith,
  devicesIn,
  removeDevice,
  syncOnce,
  type ConnectChoice,
  type EngineStore,
  type SyncRun,
  type SyncState,
} from './engine';
import {
  AuthError,
  PROVIDER_NAMES,
  type Auth,
  type ProviderId,
  type SignIn,
  type SyncProvider,
} from './provider';
import type { BudgetStore } from '../storage/store';

export interface SyncStatus {
  /** Providers this build has a client id for. */
  available: ProviderId[];
  provider: ProviderId | null;
  phase: 'off' | 'idle' | 'syncing' | 'offline' | 'reconnect' | 'choose' | 'error';
  lastSyncedAt: number | null;
  message: string | null;
  devices: { file: string; name: string; seenAt: number }[];
}

export interface SyncEnvironment {
  store: EngineStore & Pick<BudgetStore, 'getMeta' | 'setMeta' | 'subscribe'>;
  signIns: SignIn[];
  /** The address the sign-in came back to, if this page load is that. */
  returnUrl: string | null;
  navigate: (url: string) => void;
  /** Whether this device already has a budget of its own. */
  isSetUp: () => boolean;
  onStatus: (status: SyncStatus) => void;
  deviceName: string;
}

interface Saved {
  provider: ProviderId;
  auth: Auth;
  state: SyncState;
  lastSyncedAt: number | null;
  choosing: boolean;
  /** Set when someone reconnected with another account: nothing syncs until that's put right. */
  wrongAccount?: boolean;
}

interface PendingSignIn {
  provider: ProviderId;
  state: string;
  verifier: string | null;
}

const AFTER_CHANGE_MS = 5_000;
const EVERY_MS = 120_000;
const EMPTY: SyncState = { files: {}, uploaded: null };
const wrongAccountMessage = (provider: ProviderId) =>
  `That’s a different ${PROVIDER_NAMES[provider]} account, so nothing was synced. Reconnect with the one you used before, or disconnect first.`;

export interface SyncController {
  connect(provider: ProviderId): Promise<void>;
  choose(choice: ConnectChoice): Promise<void>;
  syncNow(): Promise<void>;
  removeDevice(file: string): Promise<void>;
  disconnect(): Promise<void>;
}

export async function startController(env: SyncEnvironment): Promise<SyncController> {
  const { store } = env;
  let status: SyncStatus = {
    available: env.signIns.map((s) => s.id),
    provider: null,
    phase: 'off',
    lastSyncedAt: null,
    message: null,
    devices: [],
  };
  const show = (change: Partial<SyncStatus>) => {
    status = { ...status, ...change };
    env.onStatus(status);
  };
  const load = async () => (await store.getMeta('sync')) as Saved | undefined;
  const persist = async (saved: Saved) => {
    await store.setMeta('sync', saved);
    show({
      provider: saved.provider,
      lastSyncedAt: saved.lastSyncedAt,
      devices: devicesIn(saved.state),
    });
  };

  let queue: Promise<unknown> = Promise.resolve();
  /** Runs after anything already under way, here or in another tab. */
  function serially<T>(task: () => Promise<T>): Promise<T> {
    const locked = () =>
      navigator.locks ? navigator.locks.request('budget-planner-sync', task) : task();
    const result = queue.then(locked, locked);
    queue = result.catch(() => undefined);
    return result as Promise<T>;
  }

  function session(saved: Saved): SyncProvider {
    const signIn = env.signIns.find((s) => s.id === saved.provider);
    if (!signIn) throw new AuthError();
    return signIn.session(saved.auth, (auth) => {
      saved.auth = auth;
      // Saved straight away, in case the rest of the sync fails.
      void store.setMeta('sync', saved);
    });
  }

  /** Does one sync operation and records how it went. */
  async function run(operation: (run: SyncRun) => Promise<SyncState>): Promise<void> {
    const saved = await load();
    if (!saved) return;
    show({ phase: 'syncing', message: null });
    try {
      const now = Date.now();
      const state = await operation({
        store,
        provider: session(saved),
        state: saved.state,
        deviceName: env.deviceName,
        now,
      });
      await persist({ ...saved, state, lastSyncedAt: now, choosing: false, wrongAccount: false });
      show({ phase: 'idle' });
    } catch (error) {
      if (error instanceof AuthError) show({ phase: 'reconnect' });
      else if (!navigator.onLine || error instanceof TypeError) show({ phase: 'offline' });
      else show({ phase: 'error', message: error instanceof Error ? error.message : null });
    }
  }

  const syncNow = () =>
    serially(async () => {
      const saved = await load();
      if (saved && !saved.choosing && !saved.wrongAccount) await run(syncOnce);
    });

  /** The second half of signing in, after the provider sends the browser back. */
  async function finishSignIn(returnUrl: string): Promise<boolean> {
    const pending = (await store.getMeta('syncSignIn')) as PendingSignIn | undefined;
    const signIn = env.signIns.find((s) => s.id === pending?.provider);
    if (!pending || !signIn) return false;
    const url = new URL(returnUrl);
    const state =
      url.searchParams.get('state') ?? new URLSearchParams(url.hash.slice(1)).get('state');
    if (state !== pending.state) return false;
    await store.setMeta('syncSignIn', undefined);
    let auth: Auth;
    try {
      auth = await signIn.finishSignIn(url, pending.verifier);
    } catch {
      show({ message: 'Sign-in didn’t finish, so nothing was changed. Try again.' });
      return false;
    }
    const before = await load();
    if (before?.provider === pending.provider && !before.choosing) {
      const same = auth.account !== null && auth.account === before.auth.account;
      await persist(
        same ? { ...before, auth, wrongAccount: false } : { ...before, wrongAccount: true },
      );
      return false; // A reconnect: nothing else changes.
    }
    const saved: Saved = {
      provider: pending.provider,
      auth,
      state: EMPTY,
      lastSyncedAt: null,
      choosing: false,
    };
    await persist(saved);
    return true;
  }

  async function firstSync(): Promise<void> {
    const saved = await load();
    if (!saved) return;
    // With no budget of its own, this device takes the cloud's, whatever it may once have held.
    const choice = env.isSetUp() ? 'merge' : 'cloud';
    if (env.isSetUp()) {
      try {
        const provider = session(saved);
        const held = await cloudFiles({
          store,
          provider,
          state: saved.state,
          deviceName: env.deviceName,
          now: Date.now(),
        });
        if (held.length > 0) {
          await persist({ ...saved, choosing: true });
          show({ phase: 'choose' });
          return;
        }
      } catch {
        // Fall through: run() reports what went wrong. Merge is the safe default.
      }
    }
    await run((r) => connectWith(r, choice));
  }

  const isNew = await serially(async () => (env.returnUrl ? finishSignIn(env.returnUrl) : false));
  const saved = await load();
  if (saved) {
    show({
      provider: saved.provider,
      lastSyncedAt: saved.lastSyncedAt,
      devices: devicesIn(saved.state),
      phase: saved.choosing ? 'choose' : saved.wrongAccount ? 'reconnect' : 'idle',
      message: saved.wrongAccount ? wrongAccountMessage(saved.provider) : null,
    });
  } else show({});

  let timer: ReturnType<typeof setTimeout> | undefined;
  store.subscribe(() => {
    void store.outboxHead().then((head) => {
      if (head === 0) return;
      clearTimeout(timer);
      timer = setTimeout(() => void syncNow(), AFTER_CHANGE_MS);
    });
  });
  addEventListener('online', () => void syncNow());
  addEventListener('offline', () => {
    if (status.provider) show({ phase: 'offline' });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncNow();
  });
  setInterval(() => void syncNow(), EVERY_MS);
  void (isNew ? serially(firstSync) : syncNow());

  return {
    async connect(provider) {
      const signIn = env.signIns.find((s) => s.id === provider);
      if (!signIn) return;
      const state = `bp-${provider}-${crypto.randomUUID()}`;
      const { url, verifier } = await signIn.startSignIn(state);
      await store.setMeta('syncSignIn', { provider, state, verifier } satisfies PendingSignIn);
      env.navigate(url);
    },
    choose: (choice) => serially(() => run((r) => connectWith(r, choice))),
    syncNow,
    removeDevice: (file) => serially(() => run((r) => removeDevice(r, file))),
    disconnect: () =>
      serially(async () => {
        clearTimeout(timer);
        await store.setMeta('sync', undefined);
        show({ provider: null, phase: 'off', lastSyncedAt: null, message: null, devices: [] });
      }),
  };
}
