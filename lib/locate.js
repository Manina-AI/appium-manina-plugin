// One locate call: a screenshot and a plain-language description in, the element's point and box out
// (in the screenshot's pixels). With MANINA_API_KEY it goes to llm.manina.ai/v1/locate (API credit);
// otherwise to the signed-in account (account credit, the same call the Playground and the Manina CLI make).
import { LLM, savedAccount, Session, sessionKey, SignedOutError } from './auth.js';

const VERSION = '0.1.0';
const UA = 'appium-manina-plugin/' + VERSION;

export class LocateError extends Error {
  constructor(status, detail) {
    const why = { 401: 'not signed in or the key is invalid', 402: 'out of credit: top up at https://manina.ai/account', 400: 'the request was refused', 413: 'the screenshot is too large', 503: 'Manina is busy, try again' }[status];
    super(`Manina locate failed (${status}${why ? ': ' + why : ''})${detail ? ' ' + detail : ''}`);
    this.status = status;
  }
}

/** Picks the billing path once per plugin: API key first, then the saved account. */
export function makeLocator({ apiKey = process.env.MANINA_API_KEY, account = savedAccount(), fetchImpl = fetch } = {}) {
  if (apiKey) {
    return async (image, text, minPresent) => post(fetchImpl, LLM + '/v1/locate', 'Bearer ' + apiKey, { image, text, min_present: minPresent });
  }
  if (!account) throw new SignedOutError();
  const session = new Session(account, fetchImpl);
  const viaAccount = async (image, text, minPresent) => {
    const out = await post(fetchImpl, session.api + '/api/playground/locate', 'Bearer ' + (await session.token()), { image, text });
    if (typeof out.present_prob === 'number' && typeof out.confidence === 'number') {
      out.on_screen = out.present_prob >= minPresent && out.confidence >= minPresent;
    }
    return out;
  };
  // Signed in: a session key goes straight to the model API like an API key; the account route is the fallback.
  return async (image, text, minPresent) => {
    const body = { image, text, min_present: minPresent };
    const key = await sessionKey(session);
    if (!key) return viaAccount(image, text, minPresent);
    try {
      return await post(fetchImpl, LLM + '/v1/locate', 'Bearer ' + key, body);
    } catch (e) {
      if (e.status !== 401) throw e;
      const fresh = await sessionKey(session, { renew: true });
      return fresh ? post(fetchImpl, LLM + '/v1/locate', 'Bearer ' + fresh, body) : viaAccount(image, text, minPresent);
    }
  };
}

async function post(fetchImpl, url, auth, body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { Authorization: auth, 'Content-Type': 'application/json', 'User-Agent': UA },
      body: JSON.stringify(body),
    });
    // 503 busy is never billed and says Retry-After: 1; a few quick retries ride out a short spike.
    if (res.status === 503 && attempt < 3) { await new Promise((r) => setTimeout(r, 1000)); continue; }
    const text = await res.text();
    if (!res.ok) throw new LocateError(res.status, text.slice(0, 200));
    return JSON.parse(text);
  }
}
