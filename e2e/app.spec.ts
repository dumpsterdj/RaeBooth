import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { expect, test as base, type Page } from '@playwright/test';

// Every test fails on uncaught exceptions or console errors in the page or its workers.
const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await use(errors);
      expect(errors, 'errors in the browser console').toEqual([]);
    },
    { auto: true },
  ],
});

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('console')).toContainText('renderer');
});

const out = (page: Page) => page.getByTestId('console');
const errorLines = (page: Page) => page.locator('[data-testid="console"] .line.error');

/** Runs a console command, opening the terminal drawer first if needed. */
async function command(page: Page, line: string): Promise<void> {
  const input = page.getByTestId('command');
  if (!(await input.isVisible())) await page.getByTestId('terminal-toggle').click();
  await input.fill(line);
  await input.press('Enter');
}

/** Wait until the import scan (including the on-device models) has finished. */
async function scanned(page: Page): Promise<void> {
  await expect(out(page)).toContainText('suggested style:', { timeout: 90_000 });
}

function makePng(page: Page): Promise<Buffer> {
  return page
    .evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 400;
      const ctx = c.getContext('2d')!;
      const g = ctx.createLinearGradient(0, 0, 640, 400);
      g.addColorStop(0, '#102030');
      g.addColorStop(1, '#ff8800');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 640, 400);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 120px sans-serif';
      ctx.fillText('TBM', 190, 240);
      return c.toDataURL('image/png').split(',')[1];
    })
    .then((b64) => Buffer.from(b64, 'base64'));
}

/** A WebM recorded with MediaRecorder: like screen recordings, it has no duration in its header. */
function recordWebm(page: Page, seconds: number): Promise<Buffer> {
  return page
    .evaluate(async (seconds) => {
      const c = document.createElement('canvas');
      c.width = 320;
      c.height = 240;
      document.body.append(c);
      const ctx = c.getContext('2d')!;
      const rec = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm' });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      const stopped = new Promise((resolve) => (rec.onstop = resolve));
      rec.start(100);
      const t0 = performance.now();
      await new Promise<void>((resolve) => {
        const draw = () => {
          const t = (performance.now() - t0) / 1000;
          ctx.fillStyle = `hsl(${(t * 120) % 360} 70% 35%)`;
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(160 + 100 * Math.sin(t * 3), 120, 50, 0, Math.PI * 2);
          ctx.fill();
          if (t < seconds) requestAnimationFrame(draw);
          else resolve();
        };
        draw();
      });
      rec.stop();
      await stopped;
      c.remove();
      const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(s);
    }, seconds)
    .then((b64) => Buffer.from(b64, 'base64'));
}

test('turns the built-in sample into terminal art', async ({ page }) => {
  await expect(page.getByTestId('empty')).toBeVisible();
  await page.getByTestId('empty-sample').click();
  await expect(page.getByTestId('empty')).toBeHidden();
  await command(page, 'stats on');
  await expect(page.getByTestId('stats')).toContainText(/\d+ fps · [\d.]+ ms · \d+x\d+/);
  await scanned(page);
});

test('console commands change the render settings', async ({ page }) => {
  await page.getByTestId('empty-sample').click();
  await scanned(page);
  await command(page, 'style matrix');
  await expect(out(page)).toContainText('style matrix:');
  await expect(page.locator('[data-style="matrix"]')).toHaveAttribute('aria-pressed', 'true');
  await command(page, 'stats on');
  await command(page, 'cols 100');
  await expect(page.getByTestId('stats')).toContainText(/ 100x\d+ /);
  await command(page, 'nonsense');
  await expect(errorLines(page)).toContainText('unknown command "nonsense"');
});

test('understands an imported image with the on-device models', async ({ page }) => {
  await page.getByTestId('file-input').setInputFiles({ name: 'gradient.png', mimeType: 'image/png', buffer: await makePng(page) });
  await expect(out(page)).toContainText('[scan] gradient.png :: image 640x400');
  await scanned(page);
  for (const model of ['person segmenter', 'face detector', 'object detector']) await expect(out(page)).toContainText(`${model} ready`);
  await expect(out(page)).toContainText(/person \d+% of frame/);
  await expect(errorLines(page)).toHaveCount(0);
});

test('plays a browser-recorded video', async ({ page }) => {
  const clip = await recordWebm(page, 2);
  await page.getByTestId('file-input').setInputFiles({ name: 'clip.webm', mimeType: 'video/webm', buffer: clip });
  const time = page.getByTestId('time');
  // The real length is found even though the file does not store it.
  await expect(time).toContainText(/\/ 0:0[12]\.\d/);
  await scanned(page);
  const before = await time.innerText();
  await expect.poll(() => time.innerText(), { timeout: 5_000 }).not.toBe(before);
});

test('exports every format', async ({ page }) => {
  await page.getByTestId('empty-sample').click();
  await scanned(page);
  await page.getByTestId('export-tab').click();
  const kinds: [string, RegExp][] = [
    ['txt', /\.txt$/],
    ['html', /\.html$/],
    ['ans', /\.ans$/],
    ['png', /\.png$/],
    ['gif', /\.gif$/],
    ['player', /\.play\.mjs$/],
    ['video', /\.(mp4|webm)$/],
  ];
  for (const [kind, name] of kinds) {
    const download = page.waitForEvent('download', { timeout: 90_000 });
    await page.locator(`[data-export="${kind}"]`).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(name);
    const path = test.info().outputPath(file.suggestedFilename());
    await file.saveAs(path);
    expect(statSync(path).size, `${kind} size`).toBeGreaterThan(200);
    // The terminal player is a standalone Node script; make sure it at least parses.
    if (kind === 'player') execFileSync(process.execPath, ['--check', path]);
    await expect(page.getByTestId('job')).toBeHidden();
  }
  await expect(errorLines(page)).toHaveCount(0);
});

test('shares the current look through a link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await command(page, 'style matrix');
  await command(page, 'theme amber');
  await page.getByTestId('tab-style').click();
  await page.getByTestId('share-link').click();
  await expect(out(page)).toContainText('link to this look copied');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/#look=[\w-]+$/);

  const matrixCard = page.locator('[data-style="matrix"]');
  // Pasted into the open tab (only the hash changes), then opened fresh.
  for (const fresh of [false, true]) {
    await command(page, 'reset');
    await expect(matrixCard).toHaveAttribute('aria-pressed', 'false');
    if (fresh) await page.goto('about:blank');
    await page.goto(link);
    await expect(out(page)).toContainText('applied the shared look (style matrix)');
    await expect(matrixCard).toHaveAttribute('aria-pressed', 'true');
    expect(new URL(page.url()).hash).toBe('');
  }
});

test('photo booth: shoots a photo, a strip and a Polaroid, then saves the gallery', async ({ page }) => {
  await page.getByTestId('empty-sample').click();
  await command(page, 'stats on');
  await expect(page.getByTestId('stats')).toContainText(/\d+ fps · [\d.]+ ms · \d+x\d+/);
  await command(page, 'timer off');
  await expect(page.getByTestId('timer')).toContainText('Off');

  await page.getByTestId('shutter').click();
  await expect(out(page)).toContainText('photo captured:');
  await command(page, 'shoot strip');
  await expect(page.locator('[data-mode="strip"]')).toHaveAttribute('aria-checked', 'true');
  await expect(out(page)).toContainText('strip captured:', { timeout: 30_000 });
  const shots = page.getByTestId('shot');
  await expect(shots).toHaveCount(2);

  // Newest first: the strip opens in the lightbox and downloads as a PNG.
  await shots.first().getByRole('button', { name: /^View Strip/ }).click();
  const one = page.waitForEvent('download');
  await page.getByTestId('shot-save').click();
  expect((await one).suggestedFilename()).toMatch(/-strip\.png$/);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('shot-save')).toBeHidden();

  // Polaroid: caption and card from the popover, then the print ejects over the booth and opens.
  await page.locator('[data-mode="polaroid"]').click();
  await page.getByTestId('polaroid-tool').click();
  await page.getByTestId('polaroid-caption').fill('Hello booth');
  await page.locator('[data-frame="cream"]').click();
  await expect(page.locator('[data-frame="cream"]')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('polaroid-caption').press('Enter');
  await expect(page.getByTestId('polaroid-pop')).toBeHidden();
  await command(page, 'polaroid');
  await expect(out(page)).toContainText('frame cream, caption "Hello booth"');
  await page.getByTestId('shutter').click();
  await expect(out(page)).toContainText('polaroid captured:');
  await expect(shots).toHaveCount(3);
  await page.getByTestId('print-out').click();
  const print = page.waitForEvent('download');
  await page.getByTestId('shot-save').click();
  expect((await print).suggestedFilename()).toMatch(/-polaroid\.png$/);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('print-out')).toBeHidden();

  const all = page.waitForEvent('download');
  await page.getByTestId('save-all').click();
  const zip = await all;
  expect(zip.suggestedFilename()).toMatch(/^raebooth-gallery-\d{8}-\d{6}\.zip$/);
  const path = test.info().outputPath(zip.suggestedFilename());
  await zip.saveAs(path);
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('PK\x03\x04');
  expect(bytes.includes('-strip.png')).toBe(true);
  expect(bytes.includes('-polaroid.png')).toBe(true);
  await expect(errorLines(page)).toHaveCount(0);
});

test('renders the webcam live', async ({ page }) => {
  await page.getByTestId('webcam').click();
  await expect(out(page)).toContainText(/camera ".+" \d+x\d+/);
  await command(page, 'stats on');
  await expect(page.getByTestId('stats')).toContainText(/[1-9]\d* fps/);
  await scanned(page);
  await expect(errorLines(page)).toHaveCount(0);
});
