import { describe, expect, it } from 'vitest';
import { AuthError } from '../provider';
import { dropbox } from './dropbox';
import { google } from './google';

interface Call {
  url: string;
  init: RequestInit;
}
function fake(replies: (Response | (() => Response))[]) {
  const calls: Call[] = [];
  const fetch = async (url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    const next = replies.shift();
    if (!next) throw new Error(`unexpected call ${String(url)}`);
    return typeof next === 'function' ? next() : next;
  };
  return { calls, fetch: fetch as typeof globalThis.fetch };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const REDIRECT = 'https://example.test/budget-planner/';
const header = (c: Call, name: string) => new Headers(c.init.headers).get(name);

describe('Dropbox', () => {
  it('signs in with PKCE and no secret', async () => {
    const reply = { access_token: 'a', refresh_token: 'r', expires_in: 1, account_id: 'dbid:1' };
    const { calls, fetch } = fake([json(reply)]);
    const p = dropbox({ clientId: 'key', redirectUri: REDIRECT, fetch, now: () => 0 });
    const start = await p.startSignIn('state1');
    const url = new URL(start.url);
    expect(url.origin + url.pathname).toBe('https://www.dropbox.com/oauth2/authorize');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('token_access_type')).toBe('offline');
    expect(url.searchParams.get('code_challenge')).not.toBe(start.verifier);

    const auth = await p.finishSignIn(new URL(`${REDIRECT}?code=c&state=state1`), start.verifier);
    expect(auth).toEqual({
      accessToken: 'a',
      refreshToken: 'r',
      expiresAt: 1000,
      account: 'dbid:1',
    });
    const body = new URLSearchParams(String(calls[0]!.init.body));
    expect(body.get('code_verifier')).toBe(start.verifier);
    expect(body.has('client_secret')).toBe(false);
  });

  it('refreshes an old token, then lists, reads, writes and removes in its app folder', async () => {
    const { calls, fetch } = fake([
      json({ access_token: 'new', expires_in: 100 }),
      json({
        entries: [{ '.tag': 'file', name: 'device-x.json', rev: '9' }],
        has_more: false,
      }),
      new Response('text'),
      json({}),
      json({}),
    ]);
    let saved;
    const p = dropbox({ clientId: 'key', redirectUri: REDIRECT, fetch, now: () => 10_000 });
    const session = p.session(
      { accessToken: 'old', refreshToken: 'r', expiresAt: 0, account: null },
      (a) => {
        saved = a;
      },
    );
    expect(await session.list()).toEqual([{ name: 'device-x.json', rev: '9' }]);
    expect(saved).toEqual({
      accessToken: 'new',
      refreshToken: 'r',
      expiresAt: 110_000,
      account: null,
    });
    expect(await session.pull('device-x.json')).toBe('text');
    await session.push('device-y.json', 'é');
    await session.remove('device-x.json');
    expect(header(calls[1]!, 'Authorization')).toBe('Bearer new');
    expect(JSON.parse(header(calls[3]!, 'Dropbox-API-Arg')!)).toMatchObject({
      path: '/device-y.json',
      mode: 'overwrite',
    });
  });

  it('asks to reconnect when the token is refused', async () => {
    const { fetch } = fake([json({}, 401)]);
    const p = dropbox({ clientId: 'key', redirectUri: REDIRECT, fetch, now: () => 0 });
    const session = p.session(
      { accessToken: 'a', refreshToken: null, expiresAt: 5, account: null },
      () => {},
    );
    await expect(session.list()).rejects.toBeInstanceOf(AuthError);
  });
});

describe('Google Drive', () => {
  const make = (replies: Response[], now = 0) => {
    const f = fake(replies);
    const p = google({ clientId: 'id', redirectUri: REDIRECT, fetch: f.fetch, now: () => now });
    return { ...f, p };
  };

  it('asks only for the app data folder, with no secret', async () => {
    const { p, calls } = make([json({ user: { permissionId: '42' } })]);
    const start = await p.startSignIn('s');
    const url = new URL(start.url);
    expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/drive.appdata');
    expect(url.searchParams.get('response_type')).toBe('token');
    const auth = await p.finishSignIn(
      new URL(`${REDIRECT}#access_token=t&expires_in=2&state=s`),
      null,
    );
    expect(auth).toEqual({
      accessToken: 't',
      refreshToken: null,
      expiresAt: 2000,
      account: '42',
    });
    expect(calls.map((c) => c.url)).toEqual([
      'https://www.googleapis.com/drive/v3/about?fields=user(permissionId)',
    ]);
  });

  it('asks to reconnect once the short-lived token runs out, without calling Google', async () => {
    const { p, calls } = make([], 10);
    const session = p.session(
      { accessToken: 't', refreshToken: null, expiresAt: 5, account: null },
      () => {},
    );
    await expect(session.list()).rejects.toBeInstanceOf(AuthError);
    expect(calls).toEqual([]);
  });

  it('creates a file once and updates it after that', async () => {
    const { p, calls } = make([
      json({ files: [] }),
      json({ id: '1' }),
      json({ files: [{ id: '1', name: 'device-x.json', headRevisionId: 'r1' }] }),
      new Response('text'),
      json({ id: '1' }),
      new Response(null, { status: 204 }),
    ]);
    const session = p.session(
      { accessToken: 't', refreshToken: null, expiresAt: 5, account: null },
      () => {},
    );
    await session.push('device-x.json', 'one');
    expect(calls[1]!.url).toContain('uploadType=multipart');
    expect(String(calls[1]!.init.body)).toContain('appDataFolder');
    expect(await session.list()).toEqual([{ name: 'device-x.json', rev: 'r1' }]);
    expect(await session.pull('device-x.json')).toBe('text');
    await session.push('device-x.json', 'two');
    expect(calls[4]!.init.method).toBe('PATCH');
    await session.remove('device-x.json');
    expect(calls[5]!.init.method).toBe('DELETE');
  });
});
