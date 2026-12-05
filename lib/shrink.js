// Shrink a screenshot to 540 px wide JPEG before upload. The server resizes to 540 px anyway, and a 1 to 2 MB
// PNG is most of the round trip (measured 2.4 s full PNG vs 0.9 s 540 px JPEG from Asia to the Singapore API).
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';

export const WIDTH = 540;

/** {image (base64 JPEG), width, height} at most WIDTH wide; anything unreadable is sent as it was. */
export function shrink(b64, decodeSize) {
  let src;
  try {
    const buf = Buffer.from(b64, 'base64');
    src = buf.readUInt32BE(0) === 0x89504e47 ? PNG.sync.read(buf) : jpeg.decode(buf, { useTArray: true, formatAsRGBA: true });
  } catch {
    return { image: b64, ...decodeSize(b64) };
  }
  if (src.width <= WIDTH) return { image: b64, width: src.width, height: src.height };
  const w = WIDTH, h = Math.round(src.height * WIDTH / src.width);
  const out = Buffer.alloc(w * h * 4);
  const fx = src.width / w, fy = src.height / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * fy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * fy));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * fx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * fx));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        let i = (yy * src.width + x0) * 4;
        for (let xx = x0; xx < x1; xx++, i += 4) { r += src.data[i]; g += src.data[i + 1]; b += src.data[i + 2]; n++; }
      }
      const o = (y * w + x) * 4;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
    }
  }
  return { image: jpeg.encode({ data: out, width: w, height: h }, 85).data.toString('base64'), width: w, height: h };
}
