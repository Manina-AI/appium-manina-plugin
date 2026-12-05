// Appium plugin: find iOS and Android elements by a plain-language description with the `-manina` strategy.
//   driver.find_element('-manina', 'blue Login button').click()
// The plugin takes a screenshot, asks Manina where the element is, and returns an element whose click is a tap
// at that point. Other strategies and commands pass straight through to the driver.
import { BasePlugin } from 'appium/plugin.js';
import { errors } from 'appium/driver.js';
import { randomUUID } from 'node:crypto';
import { makeLocator } from './locate.js';
import { shrink } from './shrink.js';

export const STRATEGY = '-manina';
const W3C = 'element-6066-11e4-a52f-4f39-b6b6-58b63e7b5a10';
const PREFIX = 'manina-';

/** Width and height of a PNG or JPEG from its base64 data. */
export function imageSize(b64) {
  const buf = Buffer.from(b64.slice(0, 64 * 1024), 'base64');
  if (buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  for (let i = 2; i < buf.length - 9;) { // JPEG: walk markers to a SOFn frame
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
    i += 2 + buf.readUInt16BE(i + 2);
  }
  throw new Error('Manina: unreadable screenshot');
}

export class ManinaPlugin extends BasePlugin {
  static executeMethodMap = {
    'manina: tap': { command: 'maninaTap', params: { required: ['description'], optional: ['minPresent'] } },
    'manina: locate': { command: 'maninaLocate', params: { required: ['description'], optional: ['minPresent'] } },
  };

  constructor(name, cliArgs = {}, driverId = null) {
    super(name, cliArgs, driverId);
    this.elements = new Map();
    this.minPresent = Number(cliArgs.minPresent ?? process.env.MANINA_MIN_PRESENT ?? 0.5);
    this.locator = null;
  }

  /** Locate on the current screen; the result in the driver's tap coordinates (pixels on Android, points on iOS). */
  async locate(driver, description, minPresent = this.minPresent) {
    this.locator ??= makeLocator();
    const t0 = Date.now();
    const shot = await driver.getScreenshot();
    const t1 = Date.now();
    const sent = shrink(shot, imageSize);
    const size = { width: sent.width, height: sent.height };
    const out = await this.locator(sent.image, description, minPresent);
    const t2 = Date.now();
    // The window size only changes with rotation, which also changes the screenshot's size.
    const shape = imageSize(shot).width + 'x' + size.height;
    if (this.winShape !== shape) { this.win = await driver.getWindowRect().catch(() => null); this.winShape = shape; }
    const win = this.win;
    const scale = win?.width ? win.width / size.width : 1;
    const box = Array.isArray(out.box) ? out.box : [out.point.x, out.point.y, out.point.x + 1, out.point.y + 1];
    const s = (v) => Math.round(v * scale);
    this.log.info(`manina "${description}": on_screen=${out.on_screen} present=${out.present_prob} point=${out.point?.x},${out.point?.y} scale=${scale.toFixed(3)} screenshot=${t1 - t0}ms locate=${t2 - t1}ms server=${out.latency_ms ?? '?'}ms bytes=${sent.image.length}`);
    return {
      description,
      onScreen: Boolean(out.on_screen),
      presentProb: out.present_prob ?? null,
      confidence: out.confidence ?? null,
      point: { x: s(out.point.x), y: s(out.point.y) },
      rect: { x: s(box[0]), y: s(box[1]), width: Math.max(1, s(box[2] - box[0])), height: Math.max(1, s(box[3] - box[1])) },
      id: out.id ?? null,
      ms: { screenshot: t1 - t0, locate: t2 - t1, server: out.latency_ms ?? null },
    };
  }

  async findElement(next, driver, strategy, selector) {
    if (strategy !== STRATEGY) return await next();
    const hit = await this.locate(driver, selector);
    if (!hit.onScreen) throw new errors.NoSuchElementError(`Manina did not find "${selector}" on screen (present ${hit.presentProb}, confidence ${hit.confidence}).`);
    const id = PREFIX + randomUUID();
    this.elements.set(id, hit);
    return { ELEMENT: id, [W3C]: id };
  }

  async findElements(next, driver, strategy, selector) {
    if (strategy !== STRATEGY) return await next();
    try { return [await this.findElement(next, driver, strategy, selector)]; } catch (e) {
      if (e instanceof errors.NoSuchElementError) return [];
      throw e;
    }
  }

  own(id) { return typeof id === 'string' && this.elements.get(id); }

  async tap(driver, { x, y }) {
    await driver.performActions([{
      type: 'pointer', id: 'manina-finger', parameters: { pointerType: 'touch' },
      actions: [{ type: 'pointerMove', duration: 0, x, y }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 80 }, { type: 'pointerUp', button: 0 }],
    }]);
    await driver.releaseActions?.().catch(() => {});
  }

  async click(next, driver, id) {
    const el = this.own(id);
    return el ? await this.tap(driver, el.point) : await next();
  }

  async getElementRect(next, driver, id) { const el = this.own(id); return el ? el.rect : await next(); }
  async getLocation(next, driver, id) { const el = this.own(id); return el ? { x: el.rect.x, y: el.rect.y } : await next(); }
  async getSize(next, driver, id) { const el = this.own(id); return el ? { width: el.rect.width, height: el.rect.height } : await next(); }
  async elementDisplayed(next, driver, id) { return this.own(id) ? true : await next(); }
  async getText(next, driver, id) { const el = this.own(id); return el ? el.description : await next(); }

  async setValue(next, driver, text, id) {
    const el = this.own(id);
    if (!el) return await next();
    await this.tap(driver, el.point);
    const value = Array.isArray(text) ? text.join('') : String(text);
    const keys = [...value].flatMap((c) => [{ type: 'keyDown', value: c }, { type: 'keyUp', value: c }]);
    await driver.performActions([{ type: 'key', id: 'manina-keys', actions: keys }]);
  }

  async execute(next, driver, script, args) {
    return await this.executeMethod(next, driver, script, args);
  }

  async maninaLocate(next, driver, description, minPresent) { return await this.locate(driver, description, minPresent); }

  async maninaTap(next, driver, description, minPresent) {
    const hit = await this.locate(driver, description, minPresent);
    if (!hit.onScreen) throw new errors.NoSuchElementError(`Manina did not find "${description}" on screen.`);
    await this.tap(driver, hit.point);
    return hit;
  }
}

export default ManinaPlugin;
