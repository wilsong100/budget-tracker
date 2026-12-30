// Renders the app icons into public/icons. Run by hand when the mark changes.
import { chromium } from '@playwright/test';

// The maskable icon keeps the mark inside the middle 80%, which every mask shape leaves alone.
const ICONS = [
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['icon-maskable-512.png', 512, 0.75],
  ['apple-touch-icon.png', 180, 1],
];

const svg = (
  size,
  scale,
) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
  <rect width="100" height="100" fill="#0c4a47"/>
  <g transform="translate(50 50) scale(${scale}) translate(-50 -50)">
    <rect x="22" y="27" width="56" height="12" rx="6" fill="#e3a04f"/>
    <rect x="22" y="44" width="42" height="12" rx="6" fill="#7fa9cc"/>
    <rect x="22" y="61" width="28" height="12" rx="6" fill="#8fb77f"/>
  </g>
</svg>`;

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, scale] of ICONS) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0">${svg(size, scale)}</body>`);
  await page.screenshot({ path: `public/icons/${name}` });
}
await browser.close();
