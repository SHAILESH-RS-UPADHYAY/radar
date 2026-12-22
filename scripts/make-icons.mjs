// Draws every icon from public/brand/radar-dial.svg (the dial of the portfolio, beam standing still): the favicons,
// the PWA and Apple icons, the README's logo and the extension's icons. Run it after changing the dial:
// `node scripts/make-icons.mjs`. sharp comes with Next.js.
import sharp from 'sharp';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';

const mark = readFileSync('public/brand/radar-dial.svg');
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

/**
 * The bare dial at a browser tab's sizes. Drawn 16 times larger, scaled down and lightly sharpened: drawn straight at
 * 16 px, the beam, the job dot and the hub run into each other.
 */
async function favicon(size) {
  const large = await sharp(mark, { density: 72 * (size / 24) * 16 })
    .png()
    .toBuffer();
  const small = await sharp(large).resize(size, size).png().toBuffer();
  return sharp(small).sharpen({ sigma: 0.6, m1: 0.6, m2: 1.2 }).png().toBuffer();
}

/** An .ico file that holds PNGs: a header, one 16-byte entry per picture, then the pictures. */
function ico(pictures) {
  const head = Buffer.alloc(6 + 16 * pictures.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pictures.length, 4);
  let offset = head.length;
  pictures.forEach(({ size, png }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size, at);
    head.writeUInt8(size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...pictures.map((p) => p.png)]);
}

// The page head links these by Next's file convention: icon.svg, icon1.png (16), icon2.png (32), icon3.png (48).
copyFileSync('public/brand/radar-dial.svg', 'src/app/icon.svg');
const pictures = [];
for (const [i, size] of [16, 32, 48].entries()) {
  const png = await favicon(size);
  writeFileSync(`src/app/icon${i + 1}.png`, png);
  pictures.push({ size, png });
}
// No page links it: browsers ask for /favicon.ico by themselves on a PDF or a JSON answer.
writeFileSync('public/favicon.ico', ico(pictures));

await icon('public/icon-192.png', 192, 0.84, true);
await icon('public/icon-512.png', 512, 0.84, true);
// Maskable and Apple icons are cropped by the system, so the tile is square and the dial stays in the safe zone.
await icon('public/icon-maskable-512.png', 512, 0.74, false);
await icon('src/app/apple-icon.png', 180, 0.8, false);
for (const s of [16, 32, 48, 128]) await icon(`extension/icons/${s}.png`, s, 0.94, true);

// The README's logo turns like the one on the portfolio, unless the reader asked for less motion. An <img> plays the
// keyframes inside its own SVG.
writeFileSync(
  '.github/logo.svg',
  String(mark)
    .replace('<svg ', '<svg role="img" aria-label="RADAR" ')
    .replace(
      '  <defs>',
      `  <style>
    #ping { opacity: 0 }
    @media (prefers-reduced-motion: no-preference) {
      #beam { transform-origin: 12px 12px; animation: spin 3.2s linear infinite }
      #job { opacity: .35; animation: blip 3.2s ease-out .34s infinite }
      #ping { transform-box: fill-box; transform-origin: center; animation: ping 3.2s ease-out .34s infinite }
    }
    @keyframes spin { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }
    @keyframes blip { 0% { opacity: 1 } 70%, 100% { opacity: .35 } }
    @keyframes ping { 0% { opacity: .9; transform: scale(1) } 40%, 100% { opacity: 0; transform: scale(3.2) } }
  </style>
  <defs>`,
    )
    .replace(
      '  <circle id="job"',
      '  <circle id="ping" cx="15.8" cy="7.2" r="1.1" stroke="#FACC15" stroke-width=".5"/>\n  <circle id="job"',
    ),
);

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
