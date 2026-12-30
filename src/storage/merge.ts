// Which version of a record wins when two devices hold different ones: the newer (HLC), except
// preferences, which merge field by field so changing the theme on one device doesn't undo a
// buffer set on another. Merging is the same in either order, so devices converge.
import { canonicalJson, type Json } from './canonicalJson';
import type { StoredRecord } from './records';
import { sha256Hex } from './sha256';

/** Records whose fields are independent settings. The balance, say, is not one of these. */
export const FIELD_MERGED_IDS: readonly string[] = ['prefs'];

type Fields = Record<string, Json>;
const isFields = (v: Json): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The clock of each field after a local write: unchanged fields keep theirs. */
export function stampFields(
  previous: StoredRecord | undefined,
  data: Json,
  hlc: string,
): Record<string, string> | undefined {
  if (!isFields(data)) return undefined;
  const before = previous && !previous.deleted && isFields(previous.data) ? previous : null;
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => {
      const old = (before?.data as Fields | undefined)?.[key];
      const same = old !== undefined && canonicalJson(old) === canonicalJson(value);
      return [key, same ? (before!.fieldHlc?.[key] ?? before!.hlc) : hlc];
    }),
  );
}

export function mergeRecords(local: StoredRecord, remote: StoredRecord): StoredRecord {
  const [older, newer] = local.hlc < remote.hlc ? [local, remote] : [remote, local];
  if (
    !FIELD_MERGED_IDS.includes(local.id) ||
    !isFields(older.data) ||
    !isFields(newer.data) ||
    older.deleted ||
    newer.deleted
  ) {
    return newer === local ? local : remote;
  }
  const data: Fields = { ...newer.data };
  const fieldHlc: Record<string, string> = {};
  for (const key of new Set([...Object.keys(older.data), ...Object.keys(newer.data)])) {
    const inOld = older.data[key];
    const inNew = newer.data[key];
    const oldAt = older.fieldHlc?.[key] ?? older.hlc;
    const newAt = newer.fieldHlc?.[key] ?? newer.hlc;
    const takeOld = inNew === undefined || (inOld !== undefined && oldAt > newAt);
    data[key] = takeOld ? inOld! : inNew;
    fieldHlc[key] = takeOld ? oldAt : newAt;
  }
  return { ...newer, data, fieldHlc };
}

/** Enough to tell whether another copy of a record already says what this one says. */
export function recordSignature(record: StoredRecord): [hlc: string, sum: string] {
  return [record.hlc, sha256Hex(canonicalJson(record)).slice(0, 16)];
}
