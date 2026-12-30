import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BudgetStore } from '../storage/store';
import { connectWith, devicesIn, removeDevice, syncOnce, type SyncState } from './engine';
import { AuthError, type SyncProvider } from './provider';

/** An in-memory cloud folder that records who writes what. */
function cloud() {
  const files = new Map<string, { text: string; rev: number }>();
  const writes: { by: string; name: string }[] = [];
  let rev = 0;
  let expired = false;
  const as = (by: string): SyncProvider => {
    const check = () => {
      if (expired) throw new AuthError();
    };
    return {
      id: 'dropbox',
      async list() {
        check();
        return [...files].map(([name, f]) => ({ name, rev: String(f.rev) }));
      },
      async pull(name) {
        check();
        return files.get(name)!.text;
      },
      async push(name, text) {
        check();
        writes.push({ by, name });
        files.set(name, { text, rev: ++rev });
      },
      async remove(name) {
        check();
        files.delete(name);
      },
    };
  };
  return { files, writes, as, expire: (on: boolean) => (expired = on) };
}

let time: number;
let open: BudgetStore[] = [];

async function device(name: string, folder: ReturnType<typeof cloud>) {
  const store = await BudgetStore.open({
    name,
    now: () => time,
    dexie: { indexedDB: new IDBFactory(), IDBKeyRange },
  });
  open.push(store);
  let state: SyncState = { files: {}, uploaded: null };
  const provider = folder.as(store.deviceId);
  return {
    store,
    name,
    provider,
    get state() {
      return state;
    },
    async sync() {
      time += 1000;
      state = await syncOnce({ store, provider, state, deviceName: name, now: time });
    },
    async connect(choice: 'merge' | 'device' | 'cloud') {
      time += 1000;
      state = await connectWith({ store, provider, state, deviceName: name, now: time }, choice);
    },
    async remove(file: string) {
      time += 1000;
      state = await removeDevice({ store, provider, state, deviceName: name, now: time }, file);
    },
    async live() {
      return (await store.allRecords())
        .filter((r) => !r.deleted)
        .map((r) => r.data)
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    },
  };
}

beforeEach(() => {
  time = Date.parse('2026-12-01T09:00:00Z');
});
afterEach(() => {
  for (const store of open) store.close();
  open = [];
});

const snapshots = async (s: BudgetStore) =>
  (await s.listSnapshots()).filter((x) => x.reason !== 'daily').length;

describe('sync', () => {
  it('shows one device’s spend on the other after its next sync', async () => {
    const folder = cloud();
    const a = await device('A', folder);
    const b = await device('B', folder);
    await a.store.put('spend', { amount: 340 });
    await a.sync();
    await b.sync();
    expect(await b.live()).toEqual([{ amount: 340 }]);
    expect(await a.store.outboxSize()).toBe(0);
    expect(await b.store.outboxSize()).toBe(0);
  });

  it('keeps the newer of two offline edits to one bill, with no duplicate', async () => {
    const folder = cloud();
    const a = await device('A', folder);
    const b = await device('B', folder);
    const bill = await a.store.put('bill', { amount: 1 });
    await a.sync();
    await b.sync();
    time += 1000;
    await a.store.put('bill', { amount: 2 }, bill.id);
    time += 1000;
    await b.store.put('bill', { amount: 3 }, bill.id);
    await a.sync();
    await b.sync();
    await a.sync();
    expect(await a.live()).toEqual([{ amount: 3 }]);
    expect(await b.live()).toEqual([{ amount: 3 }]);
  });

  it('spreads a deletion', async () => {
    const folder = cloud();
    const a = await device('A', folder);
    const b = await device('B', folder);
    const r = await a.store.put('spend', { amount: 5 });
    await a.sync();
    await b.sync();
    await b.store.remove(r.id);
    await b.sync();
    await a.sync();
    expect(await a.live()).toEqual([]);
  });

  it('merges settings field by field', async () => {
    const folder = cloud();
    const a = await device('A', folder);
    const b = await device('B', folder);
    await a.store.put('setting', { theme: 'system', buffer: 0 }, 'prefs');
    await a.sync();
    await b.sync();
    time += 1000;
    await a.store.put('setting', { theme: 'dark', buffer: 0 }, 'prefs');
    time += 1000;
    await b.store.put('setting', { theme: 'system', buffer: 500 }, 'prefs');
    for (const d of [a, b, a, b]) await d.sync();
    expect(await a.live()).toEqual([{ theme: 'dark', buffer: 500 }]);
    expect(await b.live()).toEqual([{ theme: 'dark', buffer: 500 }]);
  });

  it('only ever writes its own file, and writes nothing when nothing changed', async () => {
    const folder = cloud();
    const a = await device('A', folder);
    const b = await device('B', folder);
    await a.store.put('spend', { amount: 1 });
    await b.store.put('spend', { amount: 2 });
    for (const d of [a, b, a, b]) await d.sync();
    const count = folder.writes.length;
    for (const d of [a, b, a, b]) await d.sync();
    expect(folder.writes.length).toBe(count);
    for (const w of folder.writes) expect(w.name).toBe(`device-${w.by}.json`);
  });

  it('drops records another device has since replaced from its own file', async () => {
    const folder = cloud();
    const a = await device('A', folder);
    const b = await device('B', folder);
    const r = await a.store.put('spend', { amount: 1 });
    await a.sync();
    await b.sync();
    await b.store.put('spend', { amount: 2 }, r.id);
    await b.sync();
    await a.sync();
    expect(folder.files.get(`device-${a.store.deviceId}.json`)!.text).not.toContain(r.id);
  });

  it('keeps a removed device’s records for devices that join later', async () => {
    const folder = cloud();
    const a = await device('A', folder);
    const b = await device('B', folder);
    await a.store.put('spend', { amount: 7 });
    await a.sync();
    await b.sync();
    expect(devicesIn(b.state).map((d) => d.name)).toEqual(['A']);
    await b.remove(`device-${a.store.deviceId}.json`);
    expect(folder.files.size).toBe(1);
    const c = await device('C', folder);
    await c.sync();
    expect(await c.live()).toEqual([{ amount: 7 }]);
  });

  it('snapshots before applying more than 50 changes', async () => {
    const folder = cloud();
    const a = await device('A', folder);
    const b = await device('B', folder);
    await b.store.put('spend', { amount: 0 });
    for (let i = 1; i <= 51; i++) await a.store.put('spend', { amount: i });
    await a.sync();
    await b.sync();
    expect(await snapshots(b.store)).toBe(1);
  });

  it('reports an expired sign-in, keeps saving, and catches up', async () => {
    const folder = cloud();
    const a = await device('A', folder);
    folder.expire(true);
    await a.store.put('spend', { amount: 1 });
    await expect(a.sync()).rejects.toBeInstanceOf(AuthError);
    expect(await a.store.outboxSize()).toBe(1);
    folder.expire(false);
    await a.sync();
    expect(folder.files.size).toBe(1);
    expect(await a.store.outboxSize()).toBe(0);
  });

  it('leaves a damaged file alone', async () => {
    const folder = cloud();
    const a = await device('A', folder);
    folder.files.set('device-broken.json', { text: '{nonsense', rev: 1 });
    await a.store.put('spend', { amount: 1 });
    await a.sync();
    expect(await a.live()).toEqual([{ amount: 1 }]);
    expect(folder.files.get('device-broken.json')!.text).toBe('{nonsense');
  });

  it('refuses a file from a newer version of the app', async () => {
    const folder = cloud();
    const a = await device('A', folder);
    folder.files.set('device-new.json', {
      text: JSON.stringify({
        format: 'budget-sync',
        schemaVersion: 99,
        deviceId: 'new',
        deviceName: 'New',
        records: [],
      }),
      rev: 1,
    });
    await expect(a.sync()).rejects.toThrow(/newer version/);
  });
});

describe('connecting to a folder that already holds a budget', () => {
  async function two() {
    const folder = cloud();
    const a = await device('A', folder);
    await a.store.put('payRule', { amount: 100 }, 'pay');
    await a.store.put('spend', { amount: 1 });
    await a.sync();
    const b = await device('B', folder);
    time += 1000;
    await b.store.put('payRule', { amount: 200 }, 'pay');
    await b.store.put('spend', { amount: 2 });
    return { a, b };
  }

  it('merges both, with a snapshot first', async () => {
    const { a, b } = await two();
    await b.connect('merge');
    await a.sync();
    const want = [{ amount: 1 }, { amount: 2 }, { amount: 200 }];
    expect(await a.live()).toEqual(want);
    expect(await b.live()).toEqual(want);
    expect(await snapshots(b.store)).toBeGreaterThan(0);
  });

  it('can use this device’s budget everywhere', async () => {
    const { a, b } = await two();
    await b.connect('device');
    await a.sync();
    expect(await a.live()).toEqual([{ amount: 2 }, { amount: 200 }]);
    expect(await b.live()).toEqual([{ amount: 2 }, { amount: 200 }]);
    expect(await snapshots(b.store)).toBeGreaterThan(0);
  });

  it('can use the cloud copy, leaving other devices unchanged', async () => {
    const { a, b } = await two();
    await b.connect('cloud');
    await a.sync();
    expect(await a.live()).toEqual([{ amount: 1 }, { amount: 100 }]);
    expect(await b.live()).toEqual([{ amount: 1 }, { amount: 100 }]);
    expect(await snapshots(b.store)).toBeGreaterThan(0);
  });
});

describe('connecting again after deleting the budget', () => {
  it('brings it back from the cloud and deletes nothing', async () => {
    const folder = cloud();
    const a = await device('A', folder);
    await a.store.put('spend', { amount: 9 });
    await a.sync();
    for (const choice of ['cloud', 'merge'] as const) {
      await a.store.wipe();
      expect(await a.live()).toEqual([]);
      await a.connect(choice);
      expect(await a.live()).toEqual([{ amount: 9 }]);
    }
  });
});
