// The World in One Image — an entry for make.fun's news-image-20261127 bounty.
//
// A Node 22 program (standard library only) that draws one 1024x1024 PNG summing up the
// world's news of Friday 27 November 2026 and writes it to /output/entry.png
// (MAKEFUN_OUTPUT_DIR stands in for /output outside the grader's container).
//
// Everything is drawn by this program: a hand-built stroke typeface, flat illustrations
// and a broadsheet layout, rendered on a supersampled canvas and encoded as a PNG with
// node:zlib. No network, no clock, no randomness: two runs write the same bytes.

import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// PNG encoding (deterministic: fixed zlib level, no ancillary time chunks)
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePng(rgb: Uint8Array, w: number, h: number): Buffer {
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0; // filter: none
    Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (1 + w * 3) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(raw, { level: 9 })), pngChunk('IEND', Buffer.alloc(0))]);
}

// ---------------------------------------------------------------------------
// Canvas: design space is 1024x1024, supersampled x2 for smooth edges
// ---------------------------------------------------------------------------

const SS = 2;
const DW = 1024 * SS;
const px = new Uint8Array(DW * DW * 3);

type RGB = [number, number, number];
const PAPER: RGB = [247, 242, 231];
const INK: RGB = [20, 22, 27];
const RED: RGB = [198, 16, 46];
const NAVY: RGB = [22, 48, 79];
const NAVY_DARK: RGB = [10, 26, 44];
const GRAY: RGB = [92, 96, 104];
const RULE: RGB = [196, 188, 168];
const WHITE: RGB = [255, 255, 255];
const GOLD: RGB = [232, 195, 58];
const BLUE_UA: RGB = [46, 109, 180];
const GREEN: RGB = [28, 102, 70];
const TEAL: RGB = [16, 96, 110];
const SAND: RGB = [233, 220, 192];

function fillAll(c: RGB) {
  for (let i = 0; i < DW * DW; i++) {
    px[i * 3] = c[0]; px[i * 3 + 1] = c[1]; px[i * 3 + 2] = c[2];
  }
}

function setPx(dx: number, dy: number, c: RGB) {
  if (dx < 0 || dy < 0 || dx >= DW || dy >= DW) return;
  const i = (dy * DW + dx) * 3;
  px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2];
}

// All drawing calls below take design-space (1024) coordinates.
function rect(x: number, y: number, w: number, h: number, c: RGB) {
  const x0 = Math.round(x * SS), y0 = Math.round(y * SS);
  const x1 = Math.round((x + w) * SS), y1 = Math.round((y + h) * SS);
  for (let dy = y0; dy < y1; dy++) for (let dx = x0; dx < x1; dx++) setPx(dx, dy, c);
}

function circle(cx: number, cy: number, r: number, c: RGB) {
  const x0 = Math.floor((cx - r) * SS), x1 = Math.ceil((cx + r) * SS);
  const y0 = Math.floor((cy - r) * SS), y1 = Math.ceil((cy + r) * SS);
  const rr = r * SS;
  for (let dy = y0; dy <= y1; dy++) for (let dx = x0; dx <= x1; dx++) {
    const ddx = dx - cx * SS, ddy = dy - cy * SS;
    if (ddx * ddx + ddy * ddy <= rr * rr) setPx(dx, dy, c);
  }
}

function distToSeg(pxx: number, pyy: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0, dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((pxx - x0) * dx + (pyy - y0) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const ex = x0 + t * dx - pxx, ey = y0 + t * dy - pyy;
  return Math.sqrt(ex * ex + ey * ey);
}

function line(x0: number, y0: number, x1: number, y1: number, width: number, c: RGB) {
  const hw = width / 2;
  const minx = Math.floor((Math.min(x0, x1) - hw - 1) * SS), maxx = Math.ceil((Math.max(x0, x1) + hw + 1) * SS);
  const miny = Math.floor((Math.min(y0, y1) - hw - 1) * SS), maxy = Math.ceil((Math.max(y0, y1) + hw + 1) * SS);
  for (let dy = miny; dy <= maxy; dy++) for (let dx = minx; dx <= maxx; dx++) {
    if (distToSeg(dx / SS, dy / SS, x0, y0, x1, y1) <= hw) setPx(dx, dy, c);
  }
}

function polyline(pts: number[][], width: number, c: RGB, close = false) {
  const n = pts.length;
  const segs = close ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    line(a[0], a[1], b[0], b[1], width, c);
  }
}

function polygon(pts: number[][], c: RGB) {
  // Scanline fill in design space, sampled at device resolution.
  let miny = Infinity, maxy = -Infinity;
  for (const p of pts) { miny = Math.min(miny, p[1]); maxy = Math.max(maxy, p[1]); }
  const y0 = Math.max(0, Math.floor(miny * SS)), y1 = Math.min(DW - 1, Math.ceil(maxy * SS));
  const n = pts.length;
  for (let dy = y0; dy <= y1; dy++) {
    const y = dy / SS;
    const xs: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
        xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.round(xs[k] * SS), xb = Math.round(xs[k + 1] * SS);
      for (let dx = xa; dx <= xb; dx++) setPx(dx, dy, c);
    }
  }
}

function downsample(): Uint8Array {
  const out = new Uint8Array(1024 * 1024 * 3);
  for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) {
    let r = 0, g = 0, b = 0;
    for (let oy = 0; oy < SS; oy++) for (let ox = 0; ox < SS; ox++) {
      const i = ((y * SS + oy) * DW + (x * SS + ox)) * 3;
      r += px[i]; g += px[i + 1]; b += px[i + 2];
    }
    const o = (y * 1024 + x) * 3, n = SS * SS;
    out[o] = Math.round(r / n); out[o + 1] = Math.round(g / n); out[o + 2] = Math.round(b / n);
  }
  return out;
}

// ---------------------------------------------------------------------------
// A hand-drawn stroke typeface. Glyphs live on a grid: cap height 10 units,
// baseline at y=10, descenders to y=13. Each glyph: [advance width, strokes]
// where strokes are ";" separated polylines of "x,y" points.
// ---------------------------------------------------------------------------

const GLYPHS: Record<string, [number, string]> = {
  A: [8, '0,10 4,0 8,10;1.7,6.4 6.3,6.4'],
  B: [7.4, '0,0 0,10;0,0 3.8,0 5.6,1.1 5.6,3.9 3.8,5 0,5;3.8,5 5.9,6.1 5.9,8.9 4.2,10 0,10'],
  C: [8, '7.6,2.6 5.4,0.6 3,0 1,1.2 0.2,3.5 0.2,6.5 1,8.8 3,10 5.4,9.4 7.6,7.4'],
  D: [8, '0,0 0,10;0,0 4.2,0 6.8,1.8 8,5 6.8,8.2 4.2,10 0,10'],
  E: [7, '7,0 0,0 0,10 7,10;0,5 5.4,5'],
  F: [6.6, '6.6,0 0,0 0,10;0,5 5,5'],
  G: [8.4, '8,2.8 5.8,0.7 3.4,0 1.2,1.3 0.2,3.6 0.2,6.4 1.2,8.7 3.4,10 5.8,9.5 8.2,7.6 8.2,5.4 5.2,5.4'],
  H: [8, '0,0 0,10;8,0 8,10;0,5 8,5'],
  I: [2.6, '1.3,0 1.3,10'],
  J: [6, '6,0 6,7.6 4.8,9.5 2.8,10 1,9.3 0.2,7.8'],
  K: [7.6, '0,0 0,10;7.4,0 0.6,5.6;1.8,4.4 7.6,10'],
  L: [6.4, '0,0 0,10 6.4,10'],
  M: [9.6, '0,10 0,0 4.8,6.4 9.6,0 9.6,10'],
  N: [8.4, '0,10 0,0 8.4,10 8.4,0'],
  O: [8.6, '3,0 5.6,0 7.6,1.6 8.6,5 7.6,8.4 5.6,10 3,10 1,8.4 0,5 1,1.6 3,0'],
  P: [7.4, '0,10 0,0 4.2,0 6.6,1.2 6.6,3.8 4.2,5.2 0,5.2'],
  Q: [8.6, '3,0 5.6,0 7.6,1.6 8.6,5 7.6,8.4 5.6,10 3,10 1,8.4 0,5 1,1.6 3,0;5.4,7.2 8.8,10.8'],
  R: [7.6, '0,10 0,0 4.2,0 6.6,1.2 6.6,3.8 4.2,5.2 0,5.2;3.4,5.2 7.6,10'],
  S: [7.4, '7,1.8 5,0.3 2.6,0 0.8,1.4 0.8,3.4 2.2,4.8 5.2,5.6 6.8,7 6.8,8.8 5.2,10 2.4,9.7 0.4,8.2'],
  T: [7.6, '0,0 7.6,0;3.8,0 3.8,10'],
  U: [8.2, '0,0 0,7.4 1.2,9.4 3.4,10 4.8,10 7,9.4 8.2,7.4 8.2,0'],
  V: [8, '0,0 4,10 8,0'],
  W: [11, '0,0 2.4,10 5.5,3.4 8.6,10 11,0'],
  X: [7.6, '0,0 7.6,10;7.6,0 0,10'],
  Y: [7.8, '0,0 3.9,4.8 7.8,0;3.9,4.8 3.9,10'],
  Z: [7.4, '0,0 7.4,0 0,10 7.4,10'],
  '0': [8, '2.8,0 5.2,0 7.4,1.8 8,5 7.4,8.2 5.2,10 2.8,10 0.6,8.2 0,5 0.6,1.8 2.8,0'],
  '1': [5.4, '0.6,2.4 3,0 3,10;0.6,10 5.4,10'],
  '2': [7.4, '0.6,2.8 1.6,0.7 4,0 6.2,1 6.8,2.8 6.2,5 0,10 7.4,10'],
  '3': [7.2, '0.6,1.6 2.6,0 4.8,0.4 6,2 5.2,4.2 3.4,5;3.4,5 5.4,5.6 6.4,7.6 5.6,9.6 3,10 0.8,8.6'],
  '4': [7.8, '5.4,10 5.4,0 0,7 7.8,7'],
  '5': [7, '6.8,0 1,0 0.8,4.4 3,3.8 5.4,4.4 6.6,6.4 6.2,8.8 4.4,10 1.8,9.8 0.2,8.4'],
  '6': [7.6, '6.8,2 4.8,0.2 2.6,0.8 1,3.2 0.4,6.4 1.4,9.2 3.6,10 5.8,9.4 7,7.6 6.6,5.4 4.8,4.2 2.6,4.6 0.6,6.4'],
  '7': [7, '0,0 7,0 3.4,10'],
  '8': [7.6, '3.8,5 2,3.8 1.8,1.6 3,0.2 4.6,0.2 5.8,1.6 5.6,3.8 3.8,5 1.6,6.4 1.8,8.8 3.2,10 4.4,10 5.8,8.8 6,6.4 3.8,5'],
  '9': [7.6, '0.8,8 2.8,9.8 5,9.2 6.6,6.8 7.2,3.6 6.2,1 4,0 2,0.6 0.6,2.4 1,4.6 2.8,5.8 5,5.4 6.8,3.6'],
  '.': [2.4, '1.2,9.7 1.2,10'],
  ',': [2.4, '1.7,9.2 1,11.6'],
  "'": [2.2, '1.1,0 1.1,2.4'],
  ':': [2.4, '1.2,2.7 1.2,3.1;1.2,9.5 1.2,9.9'],
  ';': [2.4, '1.2,2.7 1.2,3.1;1.7,9.2 1,11.6'],
  '-': [4.6, '0.4,5 4.2,5'],
  '!': [2.4, '1.2,0 1.2,7;1.2,9.5 1.2,9.9'],
  '?': [6.8, '0.8,2.4 2,0.4 4.4,0.2 6,1.6 5.6,3.6 3.6,5 3.4,7;3.4,9.5 3.4,9.9'],
  '/': [4.6, '0.4,10 4.2,0'],
  '%': [9.6, '0.4,2.6 1.2,0.8 2.8,0.8 3.4,2.6 2.6,4.2 1,4.2 0.4,2.6;9.2,0 2.8,10;6.2,7.4 7,5.8 8.6,5.8 9.2,7.4 8.4,9 6.8,9 6.2,7.4'],
  '$': [7, '7,1.8 5,0.3 2.6,0 0.8,1.4 0.8,3.4 2.2,4.8 5.2,5.6 6.8,7 6.8,8.8 5.2,10 2.4,9.7 0.4,8.2;3.5,-0.8 3.5,10.8'],
  '+': [6, '0.4,5 5.6,5;3,2.2 3,7.8'],
  '&': [8.4, '7.6,9.6 3,4.6 1,2.8 1.4,0.6 3.4,0.2 4.4,1.8 0.8,6.4 0.6,8.8 2.2,10 4.6,9.6 7.8,6.4;5.6,4.2 7.8,6.4'],
  '(': [3.6, '3.2,0.6 1.2,3 0.6,5 1.2,7 3.2,9.4'],
  ')': [3.6, '0.4,0.6 2.4,3 3,5 2.4,7 0.4,9.4'],
  '·': [2.4, '1.2,4.8 1.2,5.2'],
  '"': [3.6, '0.8,0 0.8,2.4;2.8,0 2.8,2.4'],
  ' ': [4.2, ''],
};

const glyphCache = new Map<string, { w: number; strokes: number[][][] }>();
function glyph(ch: string) {
  let g = glyphCache.get(ch);
  if (g) return g;
  const def = GLYPHS[ch] ?? GLYPHS['?'];
  const strokes = def[1] === '' ? [] : def[1].split(';').map((s) =>
    s.trim().split(' ').map((pt) => pt.split(',').map(Number)),
  );
  g = { w: def[0], strokes };
  glyphCache.set(ch, g);
  return g;
}

interface TextOpts {
  pen?: number;      // pen width in glyph units (cap height = 10 units)
  color?: RGB;
  tracking?: number; // extra advance per char, in glyph units
  align?: 'left' | 'center' | 'right';
}

function textWidth(text: string, capH: number, tracking = 0.55): number {
  const s = capH / 10;
  let w = 0;
  for (const ch of text) w += (glyph(ch).w + tracking) * s;
  return w - tracking * s;
}

function drawText(text: string, x: number, yTop: number, capH: number, opts: TextOpts = {}): number {
  const s = capH / 10;
  const pen = (opts.pen ?? 1.05) * s;
  const color = opts.color ?? INK;
  const tracking = opts.tracking ?? 0.55;
  let cx = x;
  if (opts.align === 'center') cx = x - textWidth(text, capH, tracking) / 2;
  if (opts.align === 'right') cx = x - textWidth(text, capH, tracking);
  for (const ch of text) {
    const g = glyph(ch);
    for (const stroke of g.strokes) {
      const pts = stroke.map(([gx, gy]) => [cx + gx * s, yTop + gy * s] as number[]);
      polyline(pts, pen, color);
    }
    cx += (g.w + tracking) * s;
  }
  return cx - x;
}

// Word-wrap a paragraph; returns the y just past the last line.
function drawPara(text: string, x: number, y: number, capH: number, lineH: number, maxW: number, opts: TextOpts = {}): number {
  const tracking = opts.tracking ?? 0.55;
  const words = text.split(' ');
  let lineText = '';
  let cy = y;
  const flush = () => {
    if (lineText) drawText(lineText, x, cy, capH, opts);
    cy += lineH;
    lineText = '';
  };
  for (const word of words) {
    const trial = lineText ? lineText + ' ' + word : word;
    if (textWidth(trial, capH, tracking) > maxW && lineText) flush();
    lineText = lineText ? lineText + ' ' + word : word;
    if (lineText === word && textWidth(word, capH, tracking) > maxW) {
      // A single word wider than the column: draw it anyway on its own line.
      flush();
    }
  }
  if (lineText) { drawText(lineText, x, cy, capH, opts); cy += lineH; }
  return cy;
}

// Shrink capH until the text fits maxW (for the date line and headlines).
function fitCapH(text: string, maxW: number, start: number, tracking = 0.55): number {
  let capH = start;
  while (capH > 8 && textWidth(text, capH, tracking) > maxW) capH -= 1;
  return capH;
}

// ---------------------------------------------------------------------------
// The day's news — Friday 27 November 2026, as reported that day.
// Baked in as data: the program itself runs with no network.
// ---------------------------------------------------------------------------

const LEAD = {
  tag: 'LEAD STORY · MIDDLE EAST',
  headline: 'GULF ON EDGE AS TANKERS HIT MINES OFF HORMUZ',
  body: "IRAN SAID TWO OIL TANKERS STRUCK NAVAL MINES IN THE STRAIT OF HORMUZ, THE CHOKEPOINT FOR A FIFTH OF THE WORLD'S OIL. A DRONE STRIKE IN KUWAIT KILLED TWO ITALIAN TECHNICIANS; TEHRAN DENIED BLAME, GULF STATES CONDEMNED THE ATTACKS, AND AN EXPLOSION WAS REPORTED BESIDE A SHIP OFF DUBAI.",
};

const STORIES = [
  {
    tag: 'EUROPE · WAR IN UKRAINE',
    chip: 'ua' as const,
    headline: 'TRUMP: I URGED PUTIN TO END AGGRESSION IN EUROPE',
    body: "TRUMP SAID HE ASKED PUTIN TO CEASE HOSTILITIES ACROSS EUROPE, WHILE NATO WARNED MOSCOW NOT TO WIDEN THE WAR. ZELENSKYY SAID THE KREMLIN IS READYING LARGE-SCALE STRIKES ON UKRAINE'S ENERGY SITES.",
  },
  {
    tag: 'AFRICA · HEALTH',
    chip: 'cross' as const,
    headline: 'CONGO EBOLA CASES PASS 12,000 AS FIGHTING BLOCKS AID',
    body: "CASES IN CONGO'S EBOLA OUTBREAK SURPASSED 12,000 AS FIGHTING DISRUPTS AID DELIVERIES AND RESPONSE TEAMS STRUGGLE TO REACH THE COMMUNITIES WHERE THE VIRUS IS SPREADING.",
  },
  {
    tag: 'AMERICAS · CYBER SECURITY',
    chip: 'cloud' as const,
    headline: 'HACKERS BREACH THE US AIR FORCE CLOUD PLATFORM',
    body: "HACKERS BROKE INTO CLOUD ONE, THE US AIR FORCE'S FLAGSHIP CLOUD PLATFORM, REUTERS REPORTED; THE INTRUSION COULD EXPOSE VAST TACTICAL, PERSONNEL AND LOGISTICS DATA.",
  },
  {
    tag: 'ASIA · TRADE AND WORK',
    chip: 'shirt' as const,
    headline: 'GARMENT WORKERS CLASH; ORDERS SHIFT TO INDIA',
    body: 'BANGLADESH GARMENT WORKERS CLASHED WITH POLICE AFTER REJECTING A 36% WAGE RISE AS TOO SMALL. GLOBAL BRANDS HAVE SHIFTED ABOUT $254M OF ORDERS TO INDIA AMID THE UNREST, FACTORY OWNERS SAY.',
  },
];

const ALSO_TODAY = [
  'UK NET MIGRATION AT 77,000, LOWEST SINCE 1997',
  'CHINA TESTS TAIWAN LANDING TACTICS IN FUJIAN',
  'EGYPT FUEL TANKER FIRE KILLS 31 IN AL-WARRAQ',
  'TURKEY RATIFIES MECCA DEFENCE PACT',
  'EU LEADERS CHOOSE DE COS AS NEXT ECB PRESIDENT',
  'UN: WORLD SHIPPING TRADE TO FLATLINE IN 2026',
];

// ---------------------------------------------------------------------------
// Illustrations (flat shapes, drawn with the canvas primitives)
// ---------------------------------------------------------------------------

// The lead picture: a tanker crossing a strait, a naval mine, a low sun.
function drawLeadScene(x: number, y: number, w: number, h: number) {
  rect(x, y, w, h, NAVY);
  // sky glow: pale disc of a sun, low on the horizon
  circle(x + w * 0.78, y + h * 0.34, h * 0.16, SAND);
  // distant headland silhouettes
  polygon([[x, y + h * 0.52], [x + w * 0.22, y + h * 0.30], [x + w * 0.40, y + h * 0.52]], NAVY_DARK);
  polygon([[x + w * 0.66, y + h * 0.52], [x + w * 0.86, y + h * 0.36], [x + w, y + h * 0.52]], NAVY_DARK);
  // sea
  rect(x, y + h * 0.52, w, h * 0.48, NAVY_DARK);
  // tanker: hull, deck, bridge and container stacks
  const base = y + h * 0.66, bx = x + w * 0.16, bw = w * 0.52;
  polygon([[bx, base], [bx + bw, base], [bx + bw * 0.94, base + h * 0.11], [bx + bw * 0.08, base + h * 0.11]], INK);
  rect(bx + bw * 0.06, base - h * 0.055, bw * 0.80, h * 0.055, INK);
  const contCols: RGB[] = [[150, 84, 48], [96, 116, 84], [120, 92, 58], [84, 96, 128]];
  for (let i = 0; i < 4; i++) {
    rect(bx + bw * (0.10 + i * 0.15), base - h * 0.155, bw * 0.135, h * 0.10, contCols[i]);
  }
  rect(bx + bw * 0.80, base - h * 0.20, bw * 0.09, h * 0.145, INK); // bridge tower
  rect(bx + bw * 0.815, base - h * 0.185, bw * 0.06, h * 0.03, GOLD); // bridge window
  line(bx + bw * 0.845, base - h * 0.20, bx + bw * 0.845, base - h * 0.27, 3, INK); // mast
  // waves
  for (let r = 0; r < 3; r++) {
    const wy = y + h * (0.84 + r * 0.055);
    const pts: number[][] = [];
    for (let i = 0; i <= 40; i++) pts.push([x + (w * i) / 40, wy + Math.sin(i * 0.9 + r * 2.1) * h * 0.012]);
    polyline(pts, 2.2, [120, 150, 180]);
  }
  // naval mine, right foreground: spiked ball on a chain, ringed in red
  const mx = x + w * 0.865, my = y + h * 0.70;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    line(mx, my, mx + Math.cos(a) * h * 0.085, my + Math.sin(a) * h * 0.085, 3.5, INK);
  }
  circle(mx, my, h * 0.052, INK);
  const ring: number[][] = [];
  for (let i = 0; i <= 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    ring.push([mx + Math.cos(a) * h * 0.098, my + Math.sin(a) * h * 0.098]);
  }
  polyline(ring, 3, RED);
  line(mx, my + h * 0.085, mx, y + h * 0.97, 2.5, [90, 100, 116]);
}

// Small square chips for the grid stories.
function drawChip(kind: string, x: number, y: number, size: number) {
  if (kind === 'ua') {
    rect(x, y, size, size / 2, BLUE_UA);
    rect(x, y + size / 2, size, size / 2, GOLD);
    // a white lightning bolt for the energy grid under attack
    polygon([
      [x + size * 0.56, y + size * 0.12], [x + size * 0.36, y + size * 0.54],
      [x + size * 0.50, y + size * 0.54], [x + size * 0.42, y + size * 0.88],
      [x + size * 0.66, y + size * 0.44], [x + size * 0.52, y + size * 0.44],
    ], WHITE);
  } else if (kind === 'cross') {
    rect(x, y, size, size, RED);
    const t = size * 0.20, cx = x + size / 2, cy = y + size / 2;
    rect(cx - t / 2, cy - size * 0.32, t, size * 0.64, WHITE);
    rect(cx - size * 0.32, cy - t / 2, size * 0.64, t, WHITE);
  } else if (kind === 'cloud') {
    rect(x, y, size, size, NAVY);
    const cy = y + size * 0.56;
    circle(x + size * 0.36, cy, size * 0.17, WHITE);
    circle(x + size * 0.55, cy - size * 0.10, size * 0.21, WHITE);
    circle(x + size * 0.70, cy, size * 0.15, WHITE);
    rect(x + size * 0.19, cy, size * 0.66, size * 0.17, WHITE);
    // the crack: a red break through the cloud
    polyline([[x + size * 0.52, y + size * 0.30], [x + size * 0.45, y + size * 0.52], [x + size * 0.56, y + size * 0.58], [x + size * 0.47, y + size * 0.80]], 3.2, RED);
  } else {
    // 'shirt': a garment on a green field
    rect(x, y, size, size, GREEN);
    polygon([
      [x + size * 0.38, y + size * 0.24], [x + size * 0.20, y + size * 0.32],
      [x + size * 0.28, y + size * 0.50], [x + size * 0.34, y + size * 0.46],
      [x + size * 0.34, y + size * 0.78], [x + size * 0.66, y + size * 0.78],
      [x + size * 0.66, y + size * 0.46], [x + size * 0.72, y + size * 0.50],
      [x + size * 0.80, y + size * 0.32], [x + size * 0.62, y + size * 0.24],
      [x + size * 0.56, y + size * 0.32], [x + size * 0.44, y + size * 0.32],
    ], WHITE);
  }
  // hairline frame
  polyline([[x, y], [x + size, y], [x + size, y + size], [x, y + size]], 1.6, INK, true);
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

function drawPage() {
  fillAll(PAPER);
  const M = 48;              // margin
  const W = 1024 - M * 2;    // text width = 928
  const BODY: TextOpts = { pen: 0.92, color: [38, 40, 46], tracking: 1.0 };

  // frame: a heavy outer rule and a hairline inside it
  polyline([[20, 20], [1004, 20], [1004, 1004], [20, 1004]], 3.2, INK, true);
  polyline([[29, 29], [995, 29], [995, 995], [29, 995]], 1.1, INK, true);

  // ---- masthead ----
  drawText('THE WORLD IN ONE IMAGE', M, 44, 15, { pen: 1.35, tracking: 2.2 });
  drawText('ONE DAY · ONE PICTURE', M + W, 47, 12, { pen: 1.1, color: GRAY, tracking: 1.6, align: 'right' });
  rect(M, 70, W, 2.2, INK);
  const dateText = 'FRIDAY 27 NOVEMBER 2026';
  const dateCap = fitCapH(dateText, W, 58, 0.8);
  drawText(dateText, M, 82, dateCap, { pen: 1.62, tracking: 0.8 });
  const dateBottom = 82 + dateCap + 12;
  rect(M, dateBottom, W, 5, RED);
  rect(M, dateBottom + 8, W, 1.6, INK);
  drawText("THE DAY'S MOST CONSEQUENTIAL STORIES, ACROSS EVERY REGION AND FIELD", M, dateBottom + 19, 12, { pen: 1.05, color: GRAY, tracking: 1.1 });

  // ---- lead story ----
  const leadY = dateBottom + 44;
  drawLeadScene(M, leadY, W, 158);
  polyline([[M, leadY], [M + W, leadY], [M + W, leadY + 158], [M, leadY + 158]], 1.6, INK, true);
  let y = leadY + 172;
  drawText(LEAD.tag, M, y, 14, { pen: 1.3, color: RED, tracking: 1.4 });
  y += 24;
  const leadHeadCap = fitCapH(LEAD.headline, W, 40, 0.6);
  y = drawPara(LEAD.headline, M, y, leadHeadCap, leadHeadCap * 1.22, W, { pen: 1.5, tracking: 0.6 });
  y += 4;
  y = drawPara(LEAD.body, M, y, 14.5, 22.5, W, { ...BODY, tracking: 1.05 });

  // ---- divider ----
  y += 8;
  rect(M, y, W, 1.6, INK);
  y += 16;

  // ---- grid: two by two, fixed row rhythm ----
  const colW = (W - 28) / 2;
  const colX = [M, M + colW + 28];
  const ROW_H = 148;
  for (let r = 0; r < 2; r++) {
    const rowY = y + r * (ROW_H + 10);
    for (let c = 0; c < 2; c++) {
      const s = STORIES[r * 2 + c];
      const x = colX[c];
      drawChip(s.chip, x, rowY + 2, 54);
      drawText(s.tag, x + 68, rowY + 2, 11, { pen: 1.25, color: RED, tracking: 0.9 });
      drawPara(s.headline, x + 68, rowY + 19, 17.5, 22.5, colW - 68, { pen: 1.42, tracking: 0.5 });
      drawPara(s.body, x, rowY + 68, 11.5, 16.8, colW, BODY);
    }
    if (r === 0) rect(M, rowY + ROW_H + 4, W, 1, RULE);
  }
  y += 2 * ROW_H + 10;

  // ---- also today band (fixed slot: 858..976) ----
  const bandY = 858;
  void y;
  rect(M, bandY, W, 976 - bandY, INK);
  drawText('ALSO TODAY', M + 18, bandY + 13, 13.5, { pen: 1.35, color: GOLD, tracking: 1.6 });
  const itemCap = 11.3, itemLH = 21;
  const colW2 = (W - 36 - 24) / 2;
  for (let i = 0; i < ALSO_TODAY.length; i++) {
    const col = i % 2, row = Math.floor(i / 2);
    const ix = M + 18 + col * (colW2 + 24);
    const iy = bandY + 44 + row * itemLH;
    circle(ix + 3, iy + itemCap / 2, 2.6, RED);
    drawPara(ALSO_TODAY[i], ix + 14, iy, itemCap, itemLH, colW2 - 14, { pen: 0.92, color: [238, 236, 228], tracking: 0.5 });
  }

  // ---- footer ----
  drawText('ALL EVENTS REPORTED ON FRIDAY 27 NOVEMBER 2026 · SOURCES: REUTERS · BBC NEWS · UN AGENCIES · AGENCY REPORTS', 512, 984, 10.5, { pen: 0.95, color: GRAY, tracking: 0.7, align: 'center' });
}

drawPage();
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'entry.png'), encodePng(downsample(), 1024, 1024));
