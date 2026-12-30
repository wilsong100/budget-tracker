import { timeAgo } from '../storage';
import { PROVIDER_LABELS, sync, syncStatus } from './sync';

function ConnectButtons() {
  return (
    <div class="actions">
      {syncStatus.value!.available.map((id) => (
        <button
          key={id}
          type="button"
          class="btn btn-secondary btn-small"
          onClick={() => void sync!.connect(id)}
        >
          Connect {PROVIDER_LABELS[id]}
        </button>
      ))}
    </div>
  );
}

/** For a new or wiped device: get the budget back from the cloud instead of starting again. */
export function SyncStart({ title }: { title: string }) {
  const status = syncStatus.value;
  if (!status || status.available.length === 0 || status.provider) return null;
  return (
    <section class="panel" aria-labelledby="sync-start-h">
      <h2 id="sync-start-h">{title}</h2>
      <p>Already sync another device? Connect the same account and your budget comes back.</p>
      <ConnectButtons />
    </section>
  );
}

export function SyncPanel({ example }: { example: boolean }) {
  const status = syncStatus.value;
  if (!status || (status.available.length === 0 && !status.provider)) return null;
  const name = status.provider ? PROVIDER_LABELS[status.provider] : '';
  return (
    <section class="panel" aria-labelledby="sync-h">
      <h2 id="sync-h">Sync between devices</h2>
      {status.message && <p class="error">{status.message}</p>}
      {!status.provider ? (
        example ? (
          <p>Clear the example first, so its numbers aren’t synced.</p>
        ) : (
          <>
            <p>
              Your budget goes to your own Google Drive or Dropbox, in a folder only this app uses.
              It never goes to our server.
            </p>
            <ConnectButtons />
          </>
        )
      ) : status.phase === 'choose' ? (
        <>
          <p>
            <strong>{name} already holds a budget.</strong> What should happen? A copy of this
            device’s budget is kept first, whichever you choose.
          </p>
          <div class="actions">
            <button
              type="button"
              class="btn btn-secondary btn-small"
              onClick={() => void sync!.choose('merge')}
            >
              Merge both
            </button>
            <button
              type="button"
              class="btn btn-quiet btn-small"
              onClick={() => void sync!.choose('device')}
            >
              Use this device’s budget
            </button>
            <button
              type="button"
              class="btn btn-quiet btn-small"
              onClick={() => void sync!.choose('cloud')}
            >
              Use the cloud copy
            </button>
          </div>
          <button type="button" class="link-btn" onClick={() => void sync!.disconnect()}>
            Cancel
          </button>
        </>
      ) : (
        <>
          <p>
            Syncing with {name}.{' '}
            {status.lastSyncedAt ? `Last synced ${timeAgo(status.lastSyncedAt, Date.now())}.` : ''}
          </p>
          <div class="actions">
            {status.phase === 'reconnect' ? (
              <button
                type="button"
                class="btn btn-secondary btn-small"
                onClick={() => void sync!.connect(status.provider!)}
              >
                Reconnect {name}
              </button>
            ) : (
              <button
                type="button"
                class="btn btn-secondary btn-small"
                onClick={() => void sync!.syncNow()}
              >
                Sync now
              </button>
            )}
            <button type="button" class="link-btn" onClick={() => void sync!.disconnect()}>
              Disconnect
            </button>
          </div>
          {status.devices.length > 0 && (
            <>
              <h3>Other devices</h3>
              <ul class="list" data-testid="devices">
                {status.devices.map((d) => (
                  <li key={d.file}>
                    <span class="grow">{d.name}</span>
                    <button
                      type="button"
                      class="link-btn"
                      aria-label={`Remove ${d.name}`}
                      onClick={() => void sync!.removeDevice(d.file)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
