// What sync needs from a cloud folder. Google Drive and Dropbox implement it; a server store
// could later, without changing the engine.

export type ProviderId = 'google' | 'dropbox';

export const PROVIDER_NAMES: Record<ProviderId, string> = {
  google: 'Google Drive',
  dropbox: 'Dropbox',
};

export interface RemoteFile {
  name: string;
  /** Changes whenever the file does. */
  rev: string;
}

/** A signed-in connection to the app's own folder. */
export interface SyncProvider {
  readonly id: ProviderId;
  list(): Promise<RemoteFile[]>;
  pull(name: string): Promise<string>;
  push(name: string, text: string): Promise<void>;
  remove(name: string): Promise<void>;
}

/** Kept only in this device's IndexedDB; never in records, backups or our server. */
export interface Auth {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
  /** Which account this is, so a reconnect can't quietly move the budget to another. */
  account: string | null;
}

export interface SignIn {
  readonly id: ProviderId;
  startSignIn(state: string): Promise<{ url: string; verifier: string | null }>;
  finishSignIn(url: URL, verifier: string | null): Promise<Auth>;
  session(auth: Auth, saveAuth: (auth: Auth) => void): SyncProvider;
}

export interface SignInOptions {
  clientId: string;
  redirectUri: string;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
}

/** The sign-in has expired or been withdrawn: the user needs to reconnect. */
export class AuthError extends Error {
  constructor() {
    super('sign in again');
    this.name = 'AuthError';
  }
}

export async function check(response: Response): Promise<Response> {
  if (response.status === 401) throw new AuthError();
  if (!response.ok) throw new Error(`sync request failed: ${response.status}`);
  return response;
}
