import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 4173;
const URL = `http://127.0.0.1:${PORT}/`;
const SHOTS = path.resolve('e2e-shots');
fs.mkdirSync(SHOTS, { recursive: true });

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch { /* retry */ }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not start within ${timeoutMs}ms`);
}

const viteBin = path.resolve('node_modules/.bin/vite');
const server = spawn(viteBin, ['preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  stdio: 'ignore',
});

const errors = [];
let browser;

try {
  await waitForServer(URL);
  browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();

  page.on('pageerror', err => errors.push(`PAGEERROR: ${err.message}`));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`CONSOLE.ERROR: ${msg.text()}`); });

  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForSelector('#phase1');
  await page.waitForSelector('#synthetic-stage');
  await page.waitForFunction(() => window.__timestudy?.state?.ui?.loaded === true);

  // 1. Phase 1 screenshot & layouts
  await page.screenshot({ path: path.join(SHOTS, '01-phase1.png') });
  await page.getByText('Left / Right').click();
  if ((await page.getAttribute('#phase1', 'data-layout')) !== 'split_h') throw new Error('Expected split_h layout');
  await page.getByText('Cinema').click();
  await page.click('#btn-drawer');
  await page.waitForSelector('#cinema-drawer');
  await page.getByText('Top / Bottom').click();

  // Record a quick observation via virtual clock & lane click
  const obsBefore = await page.evaluate(() => window.__timestudy.state.project.observations.length);
  await page.evaluate(() => window.__timestudy.media.seek(12));
  await page.click('#lane-fetch');
  await page.waitForSelector('#rec-indicator');
  await page.evaluate(() => window.__timestudy.media.seek(17.2));
  await page.click('#lane-fetch');
  const obsAfter = await page.evaluate(() => window.__timestudy.state.project.observations.length);
  if (obsAfter !== obsBefore + 1) throw new Error(`Expected observation count ${obsBefore + 1}, got ${obsAfter}`);
  await page.evaluate(() => { window.__timestudy.cancelCaptures(); window.__timestudy.undo(); });

  // Verify Live Stopwatch button present & test Floating popup + panel toggle in Phase 1
  await page.waitForSelector('#btn-live-stopwatch');
  await page.click('#btn-toggle-side');
  await page.click('#btn-toggle-side');
  await page.locator('#timeline .tl-bar').first().click();
  await page.waitForSelector('#obs-popup');
  await page.click('#obs-popup .floating-popup-close');

  // 2. Executive Overview
  await page.click('#nav-overview');
  await page.waitForSelector('#view-overview');
  await page.screenshot({ path: path.join(SHOTS, '02-overview.png') });

  // 3. Variations & Mudas + Sample Adequacy KPI + PiP tagging
  await page.click('#nav-variations');
  await page.waitForSelector('#view-variations');
  await page.waitForSelector('#kpi-sample-adequacy');
  const spikes0 = Number(await page.textContent('#kpi-spikes .v'));
  if (!(spikes0 > 0)) throw new Error('Expected unexplained spikes in demo');
  await page.locator('#table-spikes button:has-text("Watch")').first().click();
  await page.waitForSelector('#pip-modal');
  await page.screenshot({ path: path.join(SHOTS, '03-variations-pip.png') });
  await page.locator('#pip-muda button:has-text("Motion")').click();
  const spikes1 = Number(await page.textContent('#kpi-spikes .v'));
  if (spikes1 !== spikes0 - 1) throw new Error(`Expected spikes to drop from ${spikes0} to ${spikes0 - 1}, got ${spikes1}`);
  await page.click('#pip-close');

  // 4. Gantt & SWCT (incl. All Operations & Show untimed)
  await page.click('#nav-gantt');
  await page.waitForSelector('#view-gantt');
  await page.waitForSelector('#chart-gantt-observed');
  await page.waitForSelector('#chart-gantt-swct');
  await page.selectOption('#sel-gantt-video', '__all');
  await page.getByText('All Operations').click();
  await page.screenshot({ path: path.join(SHOTS, '04-gantt.png') });

  // 5. Yamazumi Future State + Water Spider + A3 + RPW + REBA + Mixed-Model Variants
  await page.click('#nav-yamazumi');
  await page.waitForSelector('#view-yamazumi');
  await page.getByText('Kaizen Future State').click();
  await page.waitForSelector('#kaizen-panel');
  await page.click('#btn-water-spider');
  await page.click('#btn-a3');
  await page.screenshot({ path: path.join(SHOTS, '05-yamazumi-future.png') });
  await page.click('#btn-a3');
  await page.click('#btn-add-variant');
  await page.waitForSelector('#sel-variant-mode');
  await page.click('#chk-yam-ergo');
  await page.waitForSelector('#table-ergo-exposure');
  await page.locator('[data-ergo-preset$=":heavy"]').first().click();
  await page.click('#btn-autobalance-rpw');
  await page.screenshot({ path: path.join(SHOTS, '14-yamazumi-mixed-ergo.png') });

  // 5b. Standard Work SOP & SWS (with operation snapshot capture)
  await page.click('#nav-sop');
  await page.waitForSelector('#view-sop');
  await page.waitForSelector('#sop-steps-list');
  await page.locator('[data-sop-capture]').first().click();
  await page.screenshot({ path: path.join(SHOTS, '12-sop.png') });

  // 5c. SMED Analysis (gains routed to PDCA; no local #roi-card)
  await page.click('#nav-smed');
  await page.waitForSelector('#view-smed');
  await page.click('#btn-load-smed-template');
  await page.waitForSelector('#table-smed');
  await page.waitForSelector('#kpi-smed-pdca');
  const smedLocalRoi = await page.locator('#view-smed #roi-card').count();
  if (smedLocalRoi !== 0) throw new Error('SMED should not render a local #roi-card; gains live in 3. PDCA');
  await page.locator('[data-smed-toggle]').first().click();
  await page.screenshot({ path: path.join(SHOTS, '13-smed-roi.png') });

  // 6. Shopfloor Layout (1. Mesure) -> Spaghetti Diagram (2. Analyse)
  await page.click('#nav-layout');
  await page.waitForSelector('#view-layout');
  await page.waitForSelector('#layout-editor');
  await page.click('#btn-add-obstacle');
  await page.click('#btn-layout-open-spaghetti');
  await page.waitForSelector('#view-spaghetti');
  await page.waitForSelector('#chart-spaghetti');
  await page.getByText('Straight line').click();
  await page.getByText('Aisle routing (A*)').click();
  await page.screenshot({ path: path.join(SHOTS, '06-spaghetti.png') });

  // 7. Mini-VSM & WIP
  await page.click('#nav-vsm');
  await page.waitForSelector('#view-vsm');
  await page.waitForSelector('#chart-vsm');
  await page.screenshot({ path: path.join(SHOTS, '07-vsm.png') });

  // 8. Takt & Capacity
  await page.click('#nav-capacity');
  await page.waitForSelector('#view-capacity');
  const capRows = await page.locator('#table-capacity tbody tr').count();
  if (capRows !== 5) throw new Error(`Expected 5 shift regimes, got ${capRows}`);
  await page.screenshot({ path: path.join(SHOTS, '08-capacity.png') });

  // 8b. Master PDCA & ROI Hub (verify consolidated KPI + table + create action)
  await page.click('#nav-pdca');
  await page.waitForSelector('#view-pdca');
  await page.waitForSelector('#kpi-pdca-roi-annual');
  await page.waitForSelector('#table-pdca-consolidation');
  await page.click('#btn-pdca-new');
  await page.waitForSelector('[data-pdca-card]');

  // 8c. Methodology & Settings (apply BTE/ILO preset -> verify multiplier -> reset)
  await page.click('#nav-settings');
  await page.waitForSelector('#view-settings');
  await page.click('[data-preset="classic-bte"]');
  const multText = await page.locator('#kpi-meth-factor .v').textContent();
  if (!multText || !multText.includes('1.120')) throw new Error(`Expected ×1.120 multiplier, got ${multText}`);
  await page.click('#btn-meth-reset');
  await page.screenshot({ path: path.join(SHOTS, '10-settings.png') });

  // 8d. PERT & Precedence (auto-chain + verify chart + verify Gantt SWCT renders cleanly)
  await page.click('#nav-pert');
  await page.waitForSelector('#view-pert');
  await page.click('#btn-pert-autochain');
  await page.waitForSelector('#chart-pert');
  await page.screenshot({ path: path.join(SHOTS, '11-pert.png') });
  await page.click('#nav-gantt');
  await page.waitForSelector('#kpi-gantt-wait');

  // 9. Exports: verify Study Diff T0/T1 & 12-sheet Excel .xlsx download
  await page.click('#nav-exports');
  await page.waitForSelector('#view-exports');
  await page.click('#btn-diff-sim');
  await page.waitForSelector('#table-study-diff');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#btn-export-xlsx'),
  ]);
  const dlPath = await download.path();
  const stat = fs.statSync(dlPath);
  if (stat.size < 4000) throw new Error(`Downloaded xlsx unexpectedly small (${stat.size} bytes)`);

  // 9b. 3-Pillar Navigation + Standalone Live Stopwatch + Restored Live Multi-Track Gantt
  await page.click('#pillar-pdca');
  await page.waitForSelector('#view-pdca');
  await page.click('#btn-pdca-open-diff');
  await page.waitForSelector('#view-exports');
  await page.click('#pillar-analyse');
  await page.waitForSelector('#view-gantt');
  await page.click('#pillar-analyse');
  await page.waitForSelector('#view-overview');
  await page.click('#pillar-mesure');
  await page.click('#nav-live');
  await page.waitForSelector('#view-live');
  await page.waitForSelector('#live-stopwatch-stage');
  await page.waitForSelector('#live-timeline-wrap #timeline');
  const obsBeforeLive = await page.evaluate(() => window.__timestudy.state.project.observations.length);
  await page.click('#btn-live-next');
  await page.evaluate(() => window.__timestudy.media.tick(3.2));
  await page.click('#btn-live-stop');
  const obsAfterLive = await page.evaluate(() => window.__timestudy.state.project.observations.length);
  if (obsAfterLive !== obsBeforeLive + 1) throw new Error(`Expected Live observation count ${obsBeforeLive + 1}, got ${obsAfterLive}`);
  const liveBars = await page.locator('#live-timeline-wrap #timeline .tl-bar').count();
  if (liveBars < 1) throw new Error('Expected Live Multi-Track Gantt (#live-timeline-wrap) to render at least 1 .tl-bar');
  await page.screenshot({ path: path.join(SHOTS, '15-live-stopwatch.png') });
  await page.evaluate(() => { window.__timestudy.cancelCaptures(); window.__timestudy.undo(); });

  // 9c. Built-in Demo B (EV-Pack Module 400V — Usine Lyon-Vénissieux) -> Master 3. PDCA ROI check
  await page.click('#btn-load-demo-b');
  await page.waitForSelector('#phase1');
  await page.click('#nav-pdca');
  await page.waitForSelector('#view-pdca');
  const demoBRoi = await page.textContent('#kpi-pdca-roi-annual');
  if (!demoBRoi || !demoBRoi.includes('78,033')) throw new Error(`Expected Demo B ROI 78,033 EUR/yr, got ${demoBRoi}`);
  await page.screenshot({ path: path.join(SHOTS, '16-demo-b-ev-pack.png') });
  await page.click('#btn-load-demo');
  await page.waitForSelector('#phase1');

  // 10. Dark mode + 1280x720 check across Mesure / Analyse / PDCA views
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.click('#btn-theme');
  for (const v of ['live', 'layout', 'overview', 'pert', 'sop', 'smed', 'settings', 'pdca']) {
    await page.click(`#nav-${v}`);
    await page.waitForSelector(`#view-${v}`);
  }
  await page.click('#nav-overview');
  await page.screenshot({ path: path.join(SHOTS, '09-dark-overview.png') });

  if (errors.length) {
    throw new Error(`Browser errors detected:\n${errors.join('\n')}`);
  }
  console.log(`E2E PASSED: 16 views verified, 0 console/page errors, xlsx=${stat.size} bytes, screenshots in ${SHOTS}`);
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
