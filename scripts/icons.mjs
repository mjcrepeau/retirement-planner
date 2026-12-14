// Generates the app icon set in public/: the favicon (SVG + ICO), the Apple
// touch icon and the PWA manifest icons.
//
//   node scripts/icons.mjs
//
// The mark is the app's own chart: a stacked balance that grows to a rounded
// peak at retirement and draws down after it, in the pre-tax, Roth and
// taxable colours of the dark theme, on a slate tile.
//
// The SVGs are written directly; the PNGs are rendered with Playwright's
// Chromium, which is not a project dependency (it needs a global install, or
// `npx -p playwright node scripts/icons.mjs`). Only rerun this to change the
// design: the generated files are committed.

import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../public/', import.meta.url));

const BACKGROUND = ['#2a3533', '#151b1a']; // top → bottom
const BANDS = ['#86a8f7', '#5ccfa7', '#eec160']; // pre-tax, Roth, taxable (bottom → top)
const BAND_TOPS = [0.42, 0.73, 1]; // cumulative share of the balance

const RETIRE_AT = 0.62; // where the peak sits, as a share of the width
const START = 0.24; // the starting balance, as a share of the peak
const END = 0.52; // the balance left at the right edge
const SOFTNESS = 22; // rounding of the peak (higher is sharper)
const PEAK_Y = 12; // in the 64-unit viewBox
const CORNER = 14; // tile corner radius for the rounded variants

/** Balance at t ∈ [0, 1]: compound growth, then a steady drawdown, joined by a smooth minimum. */
function balance(t) {
  const k = 1.6;
  const growth = START + ((1 - START) * (Math.exp((k * t) / RETIRE_AT) - 1)) / (Math.exp(k) - 1);
  const drawdown = 1 - ((1 - END) * (t - RETIRE_AT)) / (1 - RETIRE_AT);
  return -Math.log(Math.exp(-SOFTNESS * growth) + Math.exp(-SOFTNESS * drawdown)) / SOFTNESS;
}

function bandPath(lo, hi, samples = 64) {
  const top = [];
  const bottom = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const x = 64 * t;
    const height = (64 - PEAK_Y) * balance(t);
    top.push([x, 64 - height * hi]);
    bottom.push([x, 64 - height * lo]);
  }
  const points = [...top, ...bottom.reverse()];
  return 'M' + points.map(([x, y]) => `${+x.toFixed(2)} ${+y.toFixed(2)}`).join('L') + 'Z';
}

function iconSvg({ rounded }) {
  const radius = rounded ? CORNER : 0;
  const bands = BANDS.map(
    (fill, i) => `<path fill="${fill}" d="${bandPath(i === 0 ? 0 : BAND_TOPS[i - 1], BAND_TOPS[i])}"/>`,
  ).join('');
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
    '<defs>',
    `<clipPath id="tile"><rect width="64" height="64" rx="${radius}"/></clipPath>`,
    `<linearGradient id="bg" x2="0" y2="1"><stop offset="0" stop-color="${BACKGROUND[0]}"/><stop offset="1" stop-color="${BACKGROUND[1]}"/></linearGradient>`,
    '</defs>',
    `<g clip-path="url(#tile)"><rect width="64" height="64" fill="url(#bg)"/>${bands}</g>`,
    '</svg>',
    '',
  ].join('');
}

/** An ICO file holding PNG images (supported everywhere ICO still matters). */
function ico(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const entry = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, entry);
    header.writeUInt8(size >= 256 ? 0 : size, entry + 1);
    header.writeUInt16LE(1, entry + 4); // colour planes
    header.writeUInt16LE(32, entry + 6); // bits per pixel
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map((p) => p.data)]);
}

const rounded = iconSvg({ rounded: true });
// Square, full-bleed artwork for platforms that apply their own mask: iOS
// rounds the touch icon itself, and Android crops maskable icons to its
// launcher shape (the peak stays inside the 80% safe circle).
const square = iconSvg({ rounded: false });

writeFileSync(OUT + 'icon.svg', rounded);

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();
const page = await browser.newPage();

async function render(svg, size) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}

const targets = [
  ['apple-touch-icon.png', square, 180],
  ['icon-192.png', rounded, 192],
  ['icon-512.png', rounded, 512],
  ['icon-maskable-512.png', square, 512],
];
for (const [name, svg, size] of targets) {
  writeFileSync(OUT + name, await render(svg, size));
}

const favicons = [];
for (const size of [16, 32, 48]) {
  favicons.push({ size, data: await render(rounded, size) });
}
writeFileSync(OUT + 'favicon.ico', ico(favicons));

await browser.close();
console.log(`Wrote icons to ${OUT}`);
