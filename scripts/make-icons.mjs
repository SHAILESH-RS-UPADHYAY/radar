// Draws every icon from public/brand/radar-mark.svg: the favicon, the PWA and Apple icons, and the extension's icons.
// Run after changing the mark: `node scripts/make-icons.mjs`. sharp comes with Next.js.
import sharp from 'sharp';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';

const mark = readFileSync('public/brand/radar-mark.svg');
const BG = '#000401';

/** The dial on the dark tile. `fill` is how much of the tile the dial covers; `round` cuts the tile's corners. */
async function icon(out, size, fill, round) {
  const d = Math.round(size * fill);
  const dial = await sharp(mark, { density: Math.ceil((72 * d) / 24) })
    .resize(d, d)
    .png()
    .toBuffer();
  const r = Math.round(size * 0.21);
  const tile = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${round ? r : 0}" fill="${BG}"/></svg>`,
  );
  await sharp(tile)
    .composite([{ input: dial, gravity: 'centre' }])
    .png()
    .toFile(out);
}

await icon('public/icon-192.png', 192, 0.84, true);
await icon('public/icon-512.png', 512, 0.84, true);
// Maskable and Apple icons are cropped by the system, so the tile is square and the dial stays in the safe zone.
await icon('public/icon-maskable-512.png', 512, 0.62, false);
await icon('public/apple-icon.png', 180, 0.8, false);
for (const s of [16, 32, 48, 128]) await icon(`extension/icons/${s}.png`, s, 0.94, true);
copyFileSync('public/brand/radar-mark.svg', 'src/app/icon.svg');

// The full logo carries its own copy of the dial, so it also works inside an <img>.
const dial = String(mark).replace('<svg ', '<svg x="4" y="4" width="24" height="24" ');
writeFileSync(
  'public/brand/radar-logo.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 132 32" fill="none">
  <rect width="132" height="32" rx="6" fill="${BG}"/>
  ${dial.trim()}
  <text x="36" y="21.5" fill="#B6FFC6" font-family="'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace" font-size="15" font-weight="800" letter-spacing="4.5">RADAR</text>
  <rect x="36" y="25.5" width="88" height=".6" fill="#00FF41" fill-opacity=".55"/>
</svg>
`,
);
console.log('icons written');
