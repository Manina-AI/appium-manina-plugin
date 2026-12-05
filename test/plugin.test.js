import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ManinaPlugin, imageSize, STRATEGY } from '../lib/plugin.js';
import { makeLocator } from '../lib/locate.js';
import { savedAccount } from '../lib/auth.js';

// A 1170x2532 PNG header (iPhone pixels): enough bytes for imageSize.
function png(width, height) {
  const b = Buffer.alloc(33);
  b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.writeUInt32BE(13, 8); b.write('IHDR', 12);
  b.writeUInt32BE(width, 16); b.writeUInt32BE(height, 20);
  return b.toString('base64');
}

function fakeDriver({ width = 1170, height = 2532, windowWidth = 390 } = {}) {
  const calls = [];
  return {
    calls,
    getScreenshot: async () => png(width, height),
    getWindowRect: async () => ({ x: 0, y: 0, width: windowWidth, height: Math.round(windowWidth * height / width) }),
    performActions: async (a) => calls.push(a),
    releaseActions: async () => {},
  };
}

function plugin(answer) {
  const p = new ManinaPlugin('manina', {});
  p.seen = [];
  p.locator = async (image, text, min) => { p.seen.push({ text, min }); return answer; };
  return p;
}

const hit = { point: { x: 585, y: 1200 }, box: [450, 1150, 720, 1250], on_screen: true, present_prob: 0.99, confidence: 0.9 };

test('imageSize reads PNG and JPEG', () => {
  assert.deepEqual(imageSize(png(1080, 2400)), { width: 1080, height: 2400 });
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x09, 0x60, 0x04, 0x38, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(imageSize(jpg.toString('base64')), { width: 1080, height: 2400 });
});

test('-manina finds an element and scales pixels to iOS points', async () => {
  const p = plugin(hit), d = fakeDriver();
  const el = await p.findElement(async () => 'next', d, STRATEGY, 'blue Login button');
  const id = el.ELEMENT;
  assert.ok(id.startsWith('manina-'));
  assert.deepEqual(await p.getElementRect(null, d, id), { x: 150, y: 383, width: 90, height: 33 });
  await p.click(null, d, id);
  const move = d.calls[0][0].actions[0];
  assert.deepEqual([move.x, move.y], [195, 400]);
  assert.equal(p.seen[0].text, 'blue Login button');
});

test('Android: screenshot and window share pixels, scale 1', async () => {
  const p = plugin(hit), d = fakeDriver({ width: 1080, height: 2400, windowWidth: 1080 });
  const el = await p.findElement(null, d, STRATEGY, 'Search');
  await p.click(null, d, el.ELEMENT);
  assert.deepEqual([d.calls[0][0].actions[0].x, d.calls[0][0].actions[0].y], [585, 1200]);
});

test('not on screen: NoSuchElement, and findElements returns []', async () => {
  const p = plugin({ ...hit, on_screen: false });
  await assert.rejects(p.findElement(null, fakeDriver(), STRATEGY, 'Pay'), /did not find/);
  assert.deepEqual(await p.findElements(null, fakeDriver(), STRATEGY, 'Pay'), []);
});

test('other strategies and elements pass through to the driver', async () => {
  const p = plugin(hit);
  assert.equal(await p.findElement(async () => 'driver', fakeDriver(), 'id', 'login'), 'driver');
  assert.equal(await p.click(async () => 'driver click', fakeDriver(), 'abc'), 'driver click');
});

test('manina: tap locates and taps in one call', async () => {
  const p = plugin(hit), d = fakeDriver({ width: 1080, height: 2400, windowWidth: 1080 });
  const out = await p.maninaTap(null, d, 'Settings', 0.7);
  assert.equal(out.onScreen, true);
  assert.equal(p.seen[0].min, 0.7);
  assert.equal(d.calls.length, 1);
});

test('API key path posts to /v1/locate with the key', async () => {
  let req;
  const locate = makeLocator({ apiKey: 'hsk_test_x', fetchImpl: async (url, init) => { req = { url, init }; return new Response(JSON.stringify(hit)); } });
  await locate('AAAA', 'Login', 0.6);
  assert.match(req.url, /llm\.manina\.ai\/v1\/locate$/);
  assert.equal(req.init.headers.Authorization, 'Bearer hsk_test_x');
  assert.deepEqual(JSON.parse(req.init.body), { image: 'AAAA', text: 'Login', min_present: 0.6 });
});

test('signed in, older server: no session key, falls back to the account route', async () => {
  const urls = [];
  const fetchImpl = async (url, init) => {
    urls.push(url);
    if (url.startsWith('https://securetoken')) return new Response(JSON.stringify({ id_token: 'idt', expires_in: '3600' }));
    if (url.endsWith('/api/account/api-keys')) return new Response('{"error":"invalid"}', { status: 400 });
    assert.equal(init.headers.Authorization, 'Bearer idt');
    return new Response(JSON.stringify({ ...hit, present_prob: 0.8, confidence: 0.55 }));
  };
  const locate = makeLocator({ apiKey: '', account: { type: 'oauth', refresh: 'r', firebaseApiKey: 'k', env: { api: 'https://api.example' } }, fetchImpl });
  const out = await locate('AAAA', 'Login', 0.6);
  assert.equal(urls.at(-1), 'https://api.example/api/playground/locate');
  assert.equal(out.on_screen, false); // confidence 0.55 < 0.6
});

test('signed in: mints a session key, goes straight to /v1/locate, re-mints once on 401', async () => {
  process.env.MANINA_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'manina-'));
  const calls = []; let minted = 0, refused = false;
  const fetchImpl = async (url, init) => {
    calls.push([url, init.headers?.Authorization]);
    if (url.startsWith('https://securetoken')) return new Response(JSON.stringify({ id_token: 'idt', expires_in: '3600' }));
    if (url.endsWith('/api/account/api-keys')) {
      assert.equal(JSON.parse(init.body).kind, 'session');
      minted++;
      return new Response(JSON.stringify({ key: 'hsk_live_s' + minted, apiKey: { id: 'id' + minted, kind: 'session', expiresAt: Date.now() + 86400e3 } }), { status: 201 });
    }
    if (url.endsWith('/v1/locate') && init.headers.Authorization === 'Bearer hsk_live_s1' && !refused) { refused = true; return new Response('{}', { status: 401 }); }
    return new Response(JSON.stringify(hit));
  };
  const locate = makeLocator({ apiKey: '', account: { type: 'oauth', refresh: 'r', firebaseApiKey: 'k', env: { api: 'https://api.example' } }, fetchImpl });
  await locate('AAAA', 'Login', 0.6);
  await locate('AAAA', 'Login', 0.6);
  const direct = calls.filter(([u]) => u.endsWith('/v1/locate')).map(([, a]) => a);
  assert.deepEqual(direct, ['Bearer hsk_live_s1', 'Bearer hsk_live_s2', 'Bearer hsk_live_s2']);
  assert.equal(minted, 2);
  assert.equal(savedAccount().sessionKey.key, 'hsk_live_s2');
  assert.ok(!calls.some(([u]) => u.includes('/api/playground/')));
  delete process.env.MANINA_CONFIG_DIR;
});

test('402 explains how to top up; signed out explains how to sign in', async () => {
  const locate = makeLocator({ apiKey: 'k', fetchImpl: async () => new Response('{"error":"insufficient"}', { status: 402 }) });
  await assert.rejects(locate('A', 'x', 0.5), /top up/);
  assert.throws(() => makeLocator({ apiKey: '', account: null }), /appium-manina login/);
});

test('reads the Manina CLI session from MANINA_CONFIG_DIR', () => {
  const dir = mkdtempSync(join(tmpdir(), 'manina-'));
  writeFileSync(join(dir, 'auth.json'), JSON.stringify({ manina: { type: 'oauth', refresh: 'r', firebaseApiKey: 'k', email: 'a@b.c' } }));
  process.env.MANINA_CONFIG_DIR = dir;
  assert.equal(savedAccount().email, 'a@b.c');
  delete process.env.MANINA_CONFIG_DIR;
});

test('shrink: a real 1080x2400 PNG goes up as a 540 px JPEG, taps map back to device pixels', async () => {
  const { PNG } = await import('pngjs');
  const big = new PNG({ width: 1080, height: 2400 });
  big.data.fill(200);
  const p = plugin({ ...hit, point: { x: 270, y: 600 }, box: [200, 550, 340, 650] });
  const d = { ...fakeDriver({ width: 1080, height: 2400, windowWidth: 1080 }), getScreenshot: async () => PNG.sync.write(big).toString('base64') };
  let sentWidth;
  p.locator = async (image) => { sentWidth = imageSize(image).width; return { ...hit, point: { x: 270, y: 600 }, box: [200, 550, 340, 650] }; };
  const el = await p.findElement(null, d, STRATEGY, 'center');
  await p.click(null, d, el.ELEMENT);
  assert.equal(sentWidth, 540);
  assert.deepEqual([d.calls[0][0].actions[0].x, d.calls[0][0].actions[0].y], [540, 1200]);
});
