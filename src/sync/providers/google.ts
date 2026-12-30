// Google Drive's hidden app data folder (drive.appdata, a non-sensitive scope). Google won't
// exchange a code from a browser app without a client secret, so this uses the redirect token
// flow: tokens last about an hour and there is no refresh token.
import {
  AuthError,
  check,
  type Auth,
  type RemoteFile,
  type SignIn,
  type SignInOptions,
} from '../provider';

const AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const FILES = 'https://www.googleapis.com/drive/v3/files';
const ABOUT = 'https://www.googleapis.com/drive/v3/about?fields=user(permissionId)';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const BOUNDARY = 'budget-planner-boundary';

interface DriveFile {
  id: string;
  name: string;
  headRevisionId: string;
}

export function google(options: SignInOptions): SignIn {
  const { clientId, redirectUri } = options;
  const request = options.fetch ?? ((...args) => globalThis.fetch(...args));
  const now = options.now ?? Date.now;

  return {
    id: 'google',
    async startSignIn(state) {
      const query = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'token',
        scope: SCOPE,
        state,
      });
      return { url: `${AUTHORIZE}?${query}`, verifier: null };
    },
    async finishSignIn(url): Promise<Auth> {
      const reply = new URLSearchParams(url.hash.slice(1));
      const accessToken = reply.get('access_token');
      if (!accessToken) throw new AuthError();
      const about = (await (
        await check(await request(ABOUT, { headers: { Authorization: `Bearer ${accessToken}` } }))
      ).json()) as { user?: { permissionId?: string } };
      return {
        account: about.user?.permissionId ?? null,
        accessToken,
        refreshToken: null,
        expiresAt: now() + Number(reply.get('expires_in') ?? 3600) * 1000,
      };
    },
    session(auth) {
      /** Drive addresses files by id, so remember which id each name has. */
      const ids = new Map<string, string>();

      async function call(url: string, init: RequestInit = {}) {
        if (auth.expiresAt <= now()) throw new AuthError();
        const headers = new Headers(init.headers);
        headers.set('Authorization', `Bearer ${auth.accessToken}`);
        return check(await request(url, { ...init, headers }));
      }

      async function list(): Promise<RemoteFile[]> {
        const files: DriveFile[] = [];
        let pageToken: string | undefined;
        do {
          const query = new URLSearchParams({
            spaces: 'appDataFolder',
            fields: 'nextPageToken,files(id,name,headRevisionId)',
            pageSize: '1000',
            ...(pageToken ? { pageToken } : {}),
          });
          const page = (await (await call(`${FILES}?${query}`)).json()) as {
            files: DriveFile[];
            nextPageToken?: string;
          };
          files.push(...page.files);
          pageToken = page.nextPageToken;
        } while (pageToken);
        ids.clear();
        for (const f of files) ids.set(f.name, f.id);
        return files.map((f) => ({ name: f.name, rev: f.headRevisionId }));
      }

      async function idOf(name: string): Promise<string | undefined> {
        if (!ids.has(name)) await list();
        return ids.get(name);
      }

      return {
        id: 'google',
        list,
        async pull(name) {
          const id = await idOf(name);
          return (await call(`${FILES}/${id}?alt=media`)).text();
        },
        async push(name, text) {
          const id = await idOf(name);
          if (id) {
            await call(`${UPLOAD}/${id}?uploadType=media`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: text,
            });
            return;
          }
          const metadata = JSON.stringify({ name, parents: ['appDataFolder'] });
          const part = (body: string) =>
            `--${BOUNDARY}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${body}\r\n`;
          const created = (await (
            await call(`${UPLOAD}?uploadType=multipart`, {
              method: 'POST',
              headers: { 'Content-Type': `multipart/related; boundary=${BOUNDARY}` },
              body: `${part(metadata)}${part(text)}--${BOUNDARY}--`,
            })
          ).json()) as { id: string };
          ids.set(name, created.id);
        },
        async remove(name) {
          const id = await idOf(name);
          if (!id) return;
          await call(`${FILES}/${id}`, { method: 'DELETE' });
          ids.delete(name);
        },
      };
    },
  };
}
