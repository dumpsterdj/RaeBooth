// Rasterises public/logo.svg into the PWA icons using the locally installed Edge/Chromium via Playwright.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const pub = fileURLToPath(new URL('../public/', import.meta.url));
const svg = await readFile(`${pub}logo.svg`, 'utf8');
const BG = '#050805';

const ICONS = [
  { file: 'pwa-64x64.png', size: 64, scale: 1, bg: null },
  { file: 'pwa-192x192.png', size: 192, scale: 1, bg: null },
  { file: 'pwa-512x512.png', size: 512, scale: 1, bg: null },
  // Maskable icons are cropped to a circle, so keep the mark inside the 80% safe zone on a full-bleed background.
  { file: 'maskable-icon-512x512.png', size: 512, scale: 0.72, bg: BG },
  { file: 'apple-touch-icon-180x180.png', size: 180, scale: 0.86, bg: BG },
];

async function launch() {
  for (const channel of ['msedge', 'chrome', undefined]) {
    try {
      return await chromium.launch(channel ? { channel } : {});
    } catch {
      // Try the next available browser.
    }
  }
  throw new Error('No Chromium-based browser found. Install Edge/Chrome or run "npx playwright install chromium".');
}

const browser = await launch();
try {
  const page = await browser.newPage();
  for (const icon of ICONS) {
    const inner = Math.round(icon.size * icon.scale);
    await page.setViewportSize({ width: icon.size, height: icon.size });
    await page.setContent(
      `<html><body style="margin:0;width:${icon.size}px;height:${icon.size}px;display:grid;place-items:center;background:${icon.bg ?? 'transparent'}">
        <img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${inner}" height="${inner}">
      </body></html>`,
    );
    await page.waitForFunction(() => document.images[0]?.complete);
    const png = await page.screenshot({ omitBackground: !icon.bg });
    await writeFile(`${pub}${icon.file}`, png);
    console.log(`wrote public/${icon.file}`);
  }
} finally {
  await browser.close();
}
