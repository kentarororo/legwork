// Reads a message out of a picture the game took of itself. An addon can't write files or go online, but it can
// draw small coloured cells and ask the game for a screenshot (addon/Legwork/Send.lua). The top left corner of
// that picture then holds the message, and the connector reads it from the player's Screenshots folder.
//
// The cells: 240 across, square. Row 0 is a ruler (lit, dark, lit, ...) that gives the size of a cell. Row 1 starts
// with the eight colours in order, so a colour filter, gamma or a dim screen doesn't matter. Then the message,
// three bits per cell (red, green, blue): "LW", version, flags (1 = compressed), length (2 bytes), Adler-32
// (4 bytes), and the bytes themselves.
import zlib from 'zlib';

export const COLS = 240, HEAD = 10;

export function adler32(buf) {
  let a = 1, b = 0;
  for (const c of buf) { a = (a + c) % 65521; b = (b + a) % 65521; }
  return ((b << 16) | a) >>> 0;
}

// { width, height, at(x, y) -> [r, g, b] } from an uncompressed or run-length TGA, or an 8-bit PNG.
export function readTga(buf) {
  if (buf.length < 18) return null;
  const type = buf[2], width = buf.readUInt16LE(12), height = buf.readUInt16LE(14), bpp = buf[16], top = !!(buf[17] & 0x20);
  if (!(type === 2 || type === 10) || !(bpp === 24 || bpp === 32) || buf[1] !== 0 || !width || !height) return null;
  const n = bpp / 8, start = 18 + buf[0], size = width * height * n;
  let px = buf.subarray(start);
  if (type === 10) {
    const out = Buffer.alloc(size); let i = 0, o = 0;
    while (o < size) {
      if (i >= px.length) return null;
      const h = px[i++], count = (h & 0x7f) + 1, bytes = Math.min(count * n, size - o);
      if (h & 0x80) { if (i + n > px.length) return null; for (let k = 0; k < bytes; k++) out[o + k] = px[i + k % n]; i += n; }
      else { if (i + bytes > px.length) return null; px.copy(out, o, i, i + bytes); i += bytes; }
      o += bytes;
    }
    px = out;
  } else if (px.length < size) return null; // still being written
  return { width, height, at: (x, y) => { const o = ((top ? y : height - 1 - y) * width + x) * n; return [px[o + 2], px[o + 1], px[o]]; } };
}
export function readPng(buf) {
  if (buf.length < 45 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  let i = 8, head = null, done = false; const parts = [];
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i), kind = buf.toString('latin1', i + 4, i + 8), data = buf.subarray(i + 8, i + 8 + len);
    if (kind === 'IHDR') head = data; else if (kind === 'IDAT') parts.push(data); else if (kind === 'IEND') { done = true; break; }
    i += 12 + len;
  }
  if (!head || !done || head[8] !== 8 || ![2, 6].includes(head[9]) || head[12] !== 0) return null;
  const width = head.readUInt32BE(0), height = head.readUInt32BE(4), n = head[9] === 6 ? 4 : 3, line = width * n;
  if (width > 16384 || height > 16384) return null;
  let raw; try { raw = zlib.inflateSync(Buffer.concat(parts), { maxOutputLength: (line + 1) * height + 1 }); } catch { return null; }
  if (raw.length < (line + 1) * height) return null;
  const out = Buffer.alloc(line * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (line + 1)], src = y * (line + 1) + 1, to = y * line;
    for (let x = 0; x < line; x++) {
      const a = x >= n ? out[to + x - n] : 0, b = y ? out[to + x - line] : 0, c = x >= n && y ? out[to + x - line - n] : 0;
      let add = 0;
      if (f === 1) add = a; else if (f === 2) add = b; else if (f === 3) add = (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[to + x] = (raw[src + x] + add) & 255;
    }
  }
  return { width, height, at: (x, y) => { const o = y * line + x * n; return [out[o], out[o + 1], out[o + 2]]; } };
}

// The message in a picture as text, or null when there is none (then it's the player's own picture).
export function readMessage(img) {
  if (!img || img.width < COLS * 2 || img.height < 8) return null;
  const sum = (x, y) => { const [r, g, b] = img.at(x, y); return r + g + b; };
  // The ruler: every change from lit to dark and back, along a line of pixels that has them all. It is at the top,
  // or a little lower: on a MacBook the game's own windows start under the camera notch.
  const ruler = y => {
    let lo = Infinity, hi = -1;
    for (let x = 0; x < 48; x++) { const v = sum(x, y); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (hi - lo < 30) return null;
    const mid = (hi + lo) / 2, turns = [];
    let was = sum(0, y) > mid;
    if (!was) return null; // it starts lit
    for (let x = 1; x < img.width && turns.length < COLS - 1; x++) { const on = sum(x, y) > mid; if (on !== was) { turns.push(x); was = on; } }
    if (turns.length < COLS - 1) return null;
    const w = (turns[COLS - 2] - turns[0]) / (COLS - 2);
    return w < 1.9 || w > 40 || !turns.every((t, i) => Math.abs(t - (turns[0] + i * w)) <= 1.01) ? null : { cell: w, left: turns[0] - w };
  };
  let cell = 0, left = 0, top = 0;
  for (let y = 0; y < Math.min(img.height / 6, 400) && !cell; y++) {
    const r = ruler(y); if (!r) continue;
    let end = y; while (end + 1 < img.height && end - y < r.cell && ruler(end + 1)) end++;
    ({ cell, left } = r); top = y ? (y + end + 1 - cell) / 2 : 0;
  }
  if (!cell) return null;
  const at = (c, r) => { const x = Math.round(left + (c + 0.5) * cell - 0.5), y = Math.round(top + (r + 0.5) * cell - 0.5); return y < img.height && x < img.width && x >= 0 ? img.at(x, y) : null; };
  const colours = []; for (let i = 0; i < 8; i++) { const c = at(i, 1); if (!c) return null; colours.push(c); }
  const near = c => { let best = 0, d = Infinity; for (let i = 0; i < 8; i++) { const p = colours[i], q = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (q < d) { d = q; best = i; } } return best; };
  let n = 8, bits = 0, have = 0;
  const bytes = count => {
    const out = Buffer.alloc(count);
    for (let i = 0; i < count; i++) {
      while (have < 8) { const c = at(n % COLS, 1 + Math.floor(n / COLS)); if (!c) return null; bits = ((bits << 3) | near(c)) & 0xffff; have += 3; n++; }
      out[i] = (bits >> (have - 8)) & 255; have -= 8;
    }
    return out;
  };
  const h = bytes(HEAD);
  if (!h || h[0] !== 0x4c || h[1] !== 0x57 || h[2] !== 1) return null;
  const body = bytes(h.readUInt16BE(4));
  if (!body || adler32(body) !== h.readUInt32BE(6)) return { damaged: true };
  if (!(h[3] & 1)) return { text: body.toString('utf8') };
  for (const open of [zlib.inflateSync, zlib.inflateRawSync]) { try { return { text: open(body, { maxOutputLength: 65536 }).toString('utf8') }; } catch {} }
  return { damaged: true };
}
export const readPicture = buf => readMessage(readTga(buf) || readPng(buf));
