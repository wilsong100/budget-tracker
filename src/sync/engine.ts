// One sync (docs/PLAN.md, Differentiator 3). Each device writes only its own file, so two
// devices can never overwrite each other. A device's file holds the records it changed last,
// plus any that no other file holds, so replaced versions drop out and nothing goes missing
// when a device is removed.
import { canonicalJson } from '../storage/canonicalJson';
import { mergeRecords, recordSignature } from '../storage/merge';
import { isValidRecord, migrateRecords } from '../storage/migrations';
import { SCHEMA_VERSION, type StoredRecord } from '../storage/records';
import { sha256Hex } from '../storage/sha256';
import type { BudgetStore } from '../storage/store';
import type { RemoteFile, SyncProvider } from './provider';

export type EngineStore = Pick<
  BudgetStore,
  | 'deviceId'
  | 'allRecords'
  | 'applyRemote'
  | 'replaceWithRemote'
  | 'restoreRecords'
  | 'snapshot'
  | 'outboxHead'
  | 'clearOutbox'
>;

/** What we last saw of another device's file. */
export interface KnownFile {
  rev: string;
  deviceName: string;
  seenAt: number;
  index: Record<string, [hlc: string, sum: string]>;
}

export interface SyncState {
  files: Record<string, KnownFile>;
  /** Digest of our file as last sent. */
  uploaded: string | null;
}

export interface SyncRun {
  store: EngineStore;
  provider: SyncProvider;
  state: SyncState;
  deviceName: string;
  now: number;
}

export type ConnectChoice = 'merge' | 'device' | 'cloud';

interface DeviceFile {
  format: 'budget-sync';
  schemaVersion: number;
  deviceId: string;
  deviceName: string;
  records: StoredRecord[];
}

export const fileName = (deviceId: string) => `device-${deviceId}.json`;
const isDeviceFile = (name: string) => /^device-.+\.json$/.test(name);

/** Null for a file that can't be read: it is left alone, and tried again when it changes. */
function parseDeviceFile(text: string): DeviceFile | null {
  let file: Partial<DeviceFile> | null;
  try {
    file = JSON.parse(text) as Partial<DeviceFile> | null;
  } catch {
    return null;
  }
  if (
    file?.format !== 'budget-sync' ||
    !Number.isInteger(file.schemaVersion) ||
    !Array.isArray(file.records) ||
    !file.records.every(isValidRecord)
  ) {
    return null;
  }
  // Throws for a newer schema: better to stop and ask for an update than to mangle it.
  if (file.schemaVersion! > SCHEMA_VERSION)
    throw new Error('Another device uses a newer version of the app. Reload to update.');
  return {
    ...(file as DeviceFile),
    records: migrateRecords(file.records, file.schemaVersion!),
  };
}

/** Every device's file, ours included: we may have synced before and since lost or cleared. */
export async function cloudFiles(run: SyncRun): Promise<RemoteFile[]> {
  return (await run.provider.list()).filter((f) => isDeviceFile(f.name));
}

export async function syncOnce(run: SyncRun): Promise<SyncState> {
  const { store, provider, state } = run;
  const mine = fileName(store.deviceId);
  const listing = (await provider.list()).filter((f) => isDeviceFile(f.name));

  const files: SyncState['files'] = {};
  for (const { name, rev } of listing) {
    if (name === mine) continue;
    const known = state.files[name];
    if (known?.rev === rev) {
      files[name] = known;
      continue;
    }
    const file = parseDeviceFile(await provider.pull(name));
    if (!file) continue;
    await store.applyRemote(file.records);
    files[name] = {
      rev,
      deviceName: file.deviceName,
      seenAt: run.now,
      index: Object.fromEntries(file.records.map((r) => [r.id, recordSignature(r)])),
    };
  }

  // Read the outbox before the records: a change made in between stays queued.
  const head = await store.outboxHead();
  const records = (await store.allRecords())
    .filter(
      (r) => r.device_id === store.deviceId || !Object.values(files).some((f) => covers(f, r)),
    )
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const text = canonicalJson({
    format: 'budget-sync',
    schemaVersion: SCHEMA_VERSION,
    deviceId: store.deviceId,
    deviceName: run.deviceName,
    records,
  } satisfies DeviceFile);
  const digest = sha256Hex(text);
  if (digest !== state.uploaded || !listing.some((f) => f.name === mine))
    await provider.push(mine, text);
  await store.clearOutbox(head);
  return { files, uploaded: digest };
}

function covers(file: KnownFile, record: StoredRecord): boolean {
  const theirs = file.index[record.id];
  if (!theirs) return false;
  const [hlc, sum] = recordSignature(record);
  return theirs[0] > hlc || (theirs[0] === hlc && theirs[1] === sum);
}

/** The first sync of a device that already has a budget, to a folder that has one too. */
export async function connectWith(run: SyncRun, choice: ConnectChoice): Promise<SyncState> {
  const { store, provider } = run;
  await store.snapshot();
  if (choice !== 'cloud') {
    // Take our own earlier file in, or the first upload would overwrite it unread.
    const mine = fileName(store.deviceId);
    if ((await cloudFiles(run)).some((f) => f.name === mine))
      await store.applyRemote(parseDeviceFile(await provider.pull(mine))?.records ?? []);
  }
  if (choice === 'device') {
    // Take the cloud's records in, then put ours back as a new, deliberate change.
    const local = await store.allRecords();
    const state = await syncOnce(run);
    await store.restoreRecords(local);
    return syncOnce({ ...run, state });
  }
  if (choice === 'cloud') {
    const merged = new Map<string, StoredRecord>();
    for (const { name } of await cloudFiles(run)) {
      for (const record of parseDeviceFile(await provider.pull(name))?.records ?? []) {
        const held = merged.get(record.id);
        merged.set(record.id, held ? mergeRecords(held, record) : record);
      }
    }
    if (merged.size > 0) await store.replaceWithRemote([...merged.values()]);
  }
  return syncOnce(run);
}

export function devicesIn(state: SyncState): { file: string; name: string; seenAt: number }[] {
  return Object.entries(state.files).map(([file, f]) => ({
    file,
    name: f.deviceName,
    seenAt: f.seenAt,
  }));
}

/** Takes in a device's records, deletes its file and carries its records in ours. */
export async function removeDevice(run: SyncRun, file: string): Promise<SyncState> {
  const state = await syncOnce(run);
  await run.provider.remove(file);
  return syncOnce({ ...run, state });
}
