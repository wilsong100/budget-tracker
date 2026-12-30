// Entry point for premium.js, the sync module. It is built separately and served by the
// decision-tools Worker only to licence holders, so it must never be bundled into the web app.
// The app may import types from here, and nothing else.
import { startController, type SyncController, type SyncEnvironment } from './controller';
import type { SignIn } from './provider';
import { dropbox } from './providers/dropbox';
import { google } from './providers/google';

export type { SyncController, SyncEnvironment, SyncStatus } from './controller';
export type { ConnectChoice } from './engine';
export { PROVIDER_NAMES, type ProviderId } from './provider';

export const PREMIUM_MODULE_VERSION = 1;

/** Client ids are public. A provider without one isn't offered. */
export function createSync(
  env: Omit<SyncEnvironment, 'signIns'> & { redirectUri: string },
): Promise<SyncController> {
  const { redirectUri } = env;
  const signIns: SignIn[] = [];
  const googleId = import.meta.env['VITE_GOOGLE_CLIENT_ID'] as string | undefined;
  const dropboxKey = import.meta.env['VITE_DROPBOX_APP_KEY'] as string | undefined;
  if (googleId) signIns.push(google({ clientId: googleId, redirectUri }));
  if (dropboxKey) signIns.push(dropbox({ clientId: dropboxKey, redirectUri }));
  return startController({ ...env, signIns });
}
