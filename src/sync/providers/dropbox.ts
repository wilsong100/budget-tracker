// Dropbox, "App folder" access: the app can only see /Apps/<app name>/. Sign-in is OAuth with
// PKCE in the browser, so there is no secret, and it gives a long-lived refresh token.
import {
  AuthError,
  check,
  type Auth,
  type RemoteFile,
  type SignIn,
  type SignInOptions,
} from '../provider';

const AUTHORIZE = 'https://www.dropbox.com/oauth2/authorize';
const TOKEN = 'https://api.dropboxapi.com/oauth2/token';
const API = 'https://api.dropboxapi.com/2/files';
const CONTENT = 'https://content.dropboxapi.com/2/files';

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

interface TokenReply {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  account_id?: string;
}

export function dropbox(options: SignInOptions): SignIn {
  const { clientId, redirectUri } = options;
  const request = options.fetch ?? ((...args) => globalThis.fetch(...args));
  const now = options.now ?? Date.now;

  async function token(
    params: Record<string, string>,
    previous: Pick<Auth, 'refreshToken' | 'account'>,
  ): Promise<Auth> {
    const response = await request(TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...params, client_id: clientId }).toString(),
    });
    // A withdrawn refresh token comes back as 400.
    if (response.status === 400) throw new AuthError();
    const reply = (await (await check(response)).json()) as TokenReply;
    return {
      accessToken: reply.access_token,
      refreshToken: reply.refresh_token ?? previous.refreshToken,
      expiresAt: now() + reply.expires_in * 1000,
      account: reply.account_id ?? previous.account,
    };
  }

  return {
    id: 'dropbox',
    async startSignIn(state) {
      const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      const query = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        code_challenge: base64url(new Uint8Array(hash)),
        code_challenge_method: 'S256',
        token_access_type: 'offline',
        state,
      });
      return { url: `${AUTHORIZE}?${query}`, verifier };
    },
    async finishSignIn(url, verifier) {
      const code = url.searchParams.get('code');
      if (!code || !verifier) throw new AuthError();
      return token(
        {
          grant_type: 'authorization_code',
          code,
          code_verifier: verifier,
          redirect_uri: redirectUri,
        },
        { refreshToken: null, account: null },
      );
    },
    session(initial, saveAuth) {
      let auth = initial;
      async function call(url: string, headers: Record<string, string>, body?: string) {
        // Refresh a minute early.
        if (auth.refreshToken && auth.expiresAt - 60_000 < now()) {
          auth = await token(
            { grant_type: 'refresh_token', refresh_token: auth.refreshToken },
            auth,
          );
          saveAuth(auth);
        }
        return check(
          await request(url, {
            method: 'POST',
            headers: { Authorization: `Bearer ${auth.accessToken}`, ...headers },
            ...(body === undefined ? {} : { body }),
          }),
        );
      }
      const rpc = (path: string, body: unknown) =>
        call(`${API}/${path}`, { 'Content-Type': 'application/json' }, JSON.stringify(body));

      return {
        id: 'dropbox',
        async list() {
          interface Page {
            entries: { '.tag': string; name: string; rev: string }[];
            has_more: boolean;
            cursor: string;
          }
          const files: RemoteFile[] = [];
          let page = (await (await rpc('list_folder', { path: '' })).json()) as Page;
          for (;;) {
            for (const e of page.entries)
              if (e['.tag'] === 'file') files.push({ name: e.name, rev: e.rev });
            if (!page.has_more) return files;
            page = (await (
              await rpc('list_folder/continue', { cursor: page.cursor })
            ).json()) as Page;
          }
        },
        async pull(name) {
          const arg = JSON.stringify({ path: `/${name}` });
          return (await call(`${CONTENT}/download`, { 'Dropbox-API-Arg': arg })).text();
        },
        async push(name, text) {
          const arg = JSON.stringify({ path: `/${name}`, mode: 'overwrite', mute: true });
          await call(
            `${CONTENT}/upload`,
            { 'Dropbox-API-Arg': arg, 'Content-Type': 'application/octet-stream' },
            text,
          );
        },
        async remove(name) {
          await rpc('delete_v2', { path: `/${name}` });
        },
      };
    },
  };
}
