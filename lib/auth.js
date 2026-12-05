// Where the plugin's calls are billed: an API key (MANINA_API_KEY, prepaid API credit) or the Manina account the
// Manina CLI signed in (account credit, including the free credit). The account session is shared with the CLI:
// the same auth.json, so `manina auth login manina` or `appium-manina login` signs in both.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';

export const LIVE = { name: 'live', site: 'https://manina.ai', api: 'https://api.manina.ai' };
export const LLM = process.env.MANINA_LLM || 'https://llm.manina.ai';

export class SignedOutError extends Error {
  constructor() {
    super('Manina: not signed in. Run `npx appium-manina login` (or `manina auth login manina`), or set MANINA_API_KEY.');
  }
}

/** The CLI's config dir: MANINA_CONFIG_DIR, or the user's config dir + /manina. */
export function configDir() {
  if (process.env.MANINA_CONFIG_DIR) return process.env.MANINA_CONFIG_DIR;
  const base = process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support')
    : process.platform === 'win32' ? (process.env.AppData || join(homedir(), 'AppData', 'Roaming'))
    : (process.env.XDG_CONFIG_HOME || join(homedir(), '.config'));
  return join(base, 'manina');
}

const authFile = () => join(configDir(), 'auth.json');

function readAll() {
  try { return JSON.parse(readFileSync(authFile(), 'utf8')); } catch { return {}; }
}

function writeAll(all) {
  mkdirSync(configDir(), { recursive: true, mode: 0o700 });
  const tmp = join(configDir(), `.manina-${randomBytes(6).toString('hex')}.tmp`);
  writeFileSync(tmp, JSON.stringify(all, null, 2), { mode: 0o600 });
  renameSync(tmp, authFile());
}

/** The saved account (the CLI's `manina` oauth credential), or undefined. */
export function savedAccount() {
  const a = readAll().manina;
  if (a?.type === 'oauth' && a.refresh && a.firebaseApiKey !== undefined) return a;
  // Manina CLI 0.1 kept the session in session.json.
  try {
    const s = JSON.parse(readFileSync(join(configDir(), 'session.json'), 'utf8'));
    if (s.refresh_token) return { type: 'oauth', refresh: s.refresh_token, access: '', expires: 0, env: s.env, email: s.email, firebaseApiKey: s.firebase_api_key };
  } catch {}
  return undefined;
}

export function saveAccount(account) { writeAll({ ...readAll(), manina: account }); }

export function forget() {
  const all = readAll();
  if (!all.manina) return false;
  delete all.manina;
  writeAll(all);
  return true;
}

/**
 * A session key: an hsk_ key of kind "session" minted with the sign-in, so calls go straight to the model API
 * (as fast as an API key) and are billed like the account (free credit first, then the balance). Stored with the
 * account in auth.json (shared with the Manina CLI) and minted again when missing, expired or refused.
 * Returns null when the account service can't mint one (older server): the caller uses the account route.
 */
export async function sessionKey(session, { renew = false, name = 'Appium plugin' } = {}) {
  const saved = session.account.sessionKey;
  if (!renew && saved?.key && (!saved.expiresAt || saved.expiresAt - Date.now() > 60_000)) return saved.key;
  // A server that can't mint one is asked again after 10 minutes, not on every call.
  if (session.noSessionKeyUntil > Date.now()) return null;
  const none = () => { session.noSessionKeyUntil = Date.now() + 10 * 60_000; return null; };
  let res;
  try {
    res = await session.fetch(session.api + '/api/account/api-keys', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + (await session.token()), 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: `${name} on ${hostname()}`.slice(0, 80), kind: 'session' }),
    });
  } catch { return none(); }
  const out = res.ok ? await res.json().catch(() => ({})) : {};
  if (!out.key || out.apiKey?.kind !== 'session') return none();
  session.account = { ...session.account, sessionKey: { key: out.key, id: out.apiKey.id, expiresAt: out.apiKey.expiresAt ?? null } };
  saveAccount(session.account);
  return out.key;
}

/** Revokes the saved session key (best effort), e.g. on logout. */
export async function revokeSessionKey(account, fetchImpl = fetch) {
  const id = account?.sessionKey?.id;
  if (!id) return;
  try {
    const session = new Session(account, fetchImpl);
    await fetchImpl(session.api + '/api/account/api-keys/' + encodeURIComponent(id), { method: 'DELETE', headers: { Authorization: 'Bearer ' + (await session.token()) } });
  } catch {}
}

/** An account session: ID tokens (1 h) from the saved refresh token, refreshed 5 minutes early. */
export class Session {
  constructor(account, fetchImpl = fetch) {
    this.account = account;
    this.fetch = fetchImpl;
    this.idToken = '';
    this.expires = 0;
  }

  get api() { return this.account.env?.api || LIVE.api; }

  async token() {
    if (this.idToken && this.expires - Date.now() > 5 * 60_000) return this.idToken;
    const res = await this.fetch('https://securetoken.googleapis.com/v1/token?key=' + encodeURIComponent(this.account.firebaseApiKey), {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: this.account.refresh }),
    });
    if ([400, 401, 403].includes(res.status)) throw new SignedOutError();
    const out = res.ok ? await res.json().catch(() => ({})) : {};
    if (!out.id_token) throw new Error(`Manina: sign-in refresh failed (${res.status})`);
    this.idToken = out.id_token;
    this.expires = Date.now() + Number(out.expires_in || 0) * 1000;
    if (out.refresh_token && out.refresh_token !== this.account.refresh) {
      this.account = { ...this.account, refresh: out.refresh_token };
      saveAccount(this.account);
    }
    return this.idToken;
  }
}

/**
 * Sign in through manina.ai/cli/login: the page posts the session to a one-time server on 127.0.0.1.
 * `open(url)` shows the link (opens a browser, or prints it).
 */
export async function login(open, env = LIVE, timeoutMs = 10 * 60_000) {
  const state = randomBytes(24).toString('hex');
  let done;
  const posted = new Promise((resolve) => { done = resolve; });
  const server = createServer((req, res) => {
    const refuse = () => { res.writeHead(400).end('This sign-in link is not for this request.'); };
    if (req.method !== 'POST' || new URL(req.url, 'http://x').pathname !== '/callback') return refuse();
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on('end', () => {
      const f = new URLSearchParams(body);
      if (!same(f.get('state') || '', state) || !f.get('refresh_token')) return refuse();
      const account = { type: 'oauth', refresh: f.get('refresh_token'), access: '', expires: 0, env, email: f.get('email') || undefined, firebaseApiKey: f.get('api_key') || '' };
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        .end('<!doctype html><meta charset="utf-8"><title>Manina</title><body style="font:16px system-ui;margin:15vh auto;max-width:28em;text-align:center"><h1>Signed in</h1><p>The Manina Appium plugin is signed in. You can close this tab.</p>');
      done(account);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    open(`${env.site}/cli/login?port=${server.address().port}&state=${state}`);
    let timer;
    const account = await Promise.race([
      posted,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Sign-in timed out after 10 minutes; run it again.')), timeoutMs); }),
    ]).finally(() => clearTimeout(timer));
    const session = new Session(account);
    await session.token();
    saveAccount(session.account);
    return session;
  } finally {
    server.close();
  }
}

function same(a, b) {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

