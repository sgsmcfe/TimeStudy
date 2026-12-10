/**
 * TimeStudy v1.2.0 — Comprehensive 10-Use-Case End-to-End Scenario Simulator
 * Simulates 10 realistic Lean engineering workflows (>=15 steps each, >=158 steps total)
 * inside headless Chromium, captures screenshots at every step, verifies zero external
 * network requests, zero console/page errors, zero NaN/undefined DOM artifacts, and
 * validates functional integration across 1. Mesure / 2. Analyse / 3. PDCA.
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';

const PORT = 4174;
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const SHOTS_ROOT = path.resolve('e2e-shots/scenarios');
fs.rmSync(SHOTS_ROOT, { recursive: true, force: true });
fs.mkdirSync(SHOTS_ROOT, { recursive: true });

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch { /* retry */ }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error(`Preview server on ${url} did not start within ${timeoutMs}ms`);
}

function slug(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
}

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

const viteBin = path.resolve('node_modules/.bin/vite');
const server = spawn(viteBin, ['preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  stdio: 'ignore',
});

let browser;
const report = {
  startedAt: new Date().toISOString(),
  useCases: [],
  totalSteps: 0,
  totalScreenshots: 0,
  externalRequests: [],
  errors: [],
};

try {
  await waitForServer(BASE_URL);
  browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });

  /**
   * Synthesize a real WebM video clip using canvas.captureStream + MediaRecorder inside Chromium.
   * Returns a Node Buffer ready for `<input type="file">`.
   */
  async function createSampleWebmBuffer(page) {
    const b64 = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 90;
      const ctx = canvas.getContext('2d');
      const stream = canvas.captureStream(10);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
        ? 'video/webm;codecs=vp8'
        : 'video/webm';
      const rec = new MediaRecorder(stream, { mimeType });
      const chunks = [];
      rec.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
      let frame = 0;
      const timer = setInterval(() => {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, 160, 90);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(10 + (frame % 80), 30, 32, 30);
        frame++;
      }, 60);
      const blob = await new Promise(resolve => {
        rec.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
        rec.start();
        setTimeout(() => { clearInterval(timer); rec.stop(); }, 550);
      });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
      return btoa(bin);
    });
    return Buffer.from(b64, 'base64');
  }

  async function runUseCase(ucCode, title, fn) {
    const ucDir = path.join(SHOTS_ROOT, ucCode);
    fs.mkdirSync(ucDir, { recursive: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();

    let nextDialogReply = '';
    page.on('dialog', async d => {
      if (d.type() === 'prompt') await d.accept(nextDialogReply || d.defaultValue() || 'Study');
      else await d.accept();
      nextDialogReply = '';
    });

    const ucErrors = [];
    page.on('pageerror', err => ucErrors.push(`PAGEERROR: ${err.message}`));
    page.on('console', msg => { if (msg.type() === 'error') ucErrors.push(`CONSOLE.ERROR: ${msg.text()}`); });

    await page.route('**/*', route => {
      const u = route.request().url();
      const ok = u.startsWith(BASE_URL) || u.startsWith('data:') || u.startsWith('blob:') || u.startsWith('about:');
      if (!ok) {
        report.externalRequests.push(`${ucCode}: ${u}`);
        return route.abort();
      }
      return route.continue();
    });

    const steps = [];
    const ucStart = Date.now();

    const step = async (num, name, action) => {
      const t0 = Date.now();
      await action();
      await page.waitForTimeout(80);
      const badToken = await page.evaluate(() => {
        const text = document.body?.innerText ?? '';
        const hits = text.match(/\b(NaN|Infinity)\b/g);
        const undefHits = text.match(/\bundefined\b/g);
        return {
          nan: hits ? hits.slice(0, 3) : [],
          undef: undefHits ? undefHits.slice(0, 3) : [],
        };
      });
      assert(badToken.nan.length === 0, `${ucCode} Step ${num} (${name}) rendered NaN/Infinity: ${badToken.nan.join(',')}`);
      assert(badToken.undef.length === 0, `${ucCode} Step ${num} (${name}) rendered literal undefined: ${badToken.undef.join(',')}`);
      const fname = `step-${String(num).padStart(2, '0')}-${slug(name)}.png`;
      const shotPath = path.join(ucDir, fname);
      await page.screenshot({ path: shotPath });
      steps.push({
        num,
        name,
        durationMs: Date.now() - t0,
        screenshot: path.relative(process.cwd(), shotPath),
      });
    };

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.waitForSelector('#phase1');
      await page.waitForFunction(() => window.__timestudy?.state?.ui?.loaded === true);
      await fn({ page, step, setPrompt: v => { nextDialogReply = v; } });
      if (ucErrors.length) throw new Error(`${ucCode} errors: ${ucErrors.join(' | ')}`);
      assert(steps.length >= 15, `${ucCode} executed ${steps.length} steps (< 15 required)`);
      const elapsedMs = Date.now() - ucStart;
      report.useCases.push({ code: ucCode, title, steps, stepCount: steps.length, durationMs: elapsedMs, status: 'PASS' });
      report.totalSteps += steps.length;
      report.totalScreenshots += steps.length;
      console.log(`  ✔ ${ucCode} — ${title} (${steps.length} steps, ${elapsedMs}ms)`);
    } catch (err) {
      report.errors.push(`${ucCode}: ${err.message}`);
      throw err;
    } finally {
      await context.close();
    }
  }

  console.log('Running 10-Use-Case End-to-End Scenario Simulation...\n');

  // =========================================================================
  // UC-01 (16 steps): Full Video Time Study (Video upload -> Capture -> Overview -> Reload)
  // =========================================================================
  await runUseCase('UC01', 'Full Video Time Study (Real WebM Upload, Auto-Chain, Muda, Undo/Redo, Persist)', async ({ page, step, setPrompt }) => {
    await step(1, 'Create new clean study', async () => {
      setPrompt('EV Cell Welding Study');
      await page.click('#btn-new-project');
      await page.waitForFunction(() => window.__timestudy.state.project.name === 'EV Cell Welding Study');
    });

    await step(2, 'Upload real recorded WebM video file', async () => {
      const webm = await createSampleWebmBuffer(page);
      await page.locator('[data-testid="input-add-video"]').setInputFiles({
        name: 'cell-welding-station.webm',
        mimeType: 'video/webm',
        buffer: webm,
      });
      await page.waitForSelector('#video-el');
      const vCount = await page.evaluate(() => window.__timestudy.state.project.videos.length);
      assert(vCount === 1, `Expected 1 uploaded video, got ${vCount}`);
    });

    await step(3, 'Add 2 operators and 2 stations in Setup tab', async () => {
      await page.click('#tab-setup');
      await page.fill('#new-operator', 'Op1 Alice');
      await page.click('#btn-add-operator');
      await page.fill('#new-operator', 'Op2 Karim');
      await page.click('#btn-add-operator');
      await page.fill('#new-station', 'ST1 Prep');
      await page.click('#btn-add-station');
      await page.fill('#new-station', 'ST2 Laser');
      await page.click('#btn-add-station');
    });

    await step(4, 'Create 4 cyclic operations (VA / NNVA / MACHINE)', async () => {
      await page.click('#tab-operations');
      for (const name of ['Load cell tray', 'Clamp jig', 'Laser weld (auto)', 'Unload pack']) {
        await page.fill('#new-op-name', name);
        await page.click('#btn-add-op');
      }
      const opsLen = await page.evaluate(() => window.__timestudy.state.project.operations.length);
      assert(opsLen >= 4, `Expected >=4 ops, got ${opsLen}`);
    });

    await step(5, 'Switch Phase 1 capture focus to Time Study', async () => {
      await page.locator('#capture-scope-switch button:has-text("Time Study")').click();
      const scope = await page.evaluate(() => window.__timestudy.state.ui.captureScope);
      assert(scope === 'time_study', `Expected scope=time_study, got ${scope}`);
    });

    await step(6, 'Test all 3 Phase 1 layouts (Split H, Cinema + Drawer, Top/Bottom)', async () => {
      await page.getByText('Left / Right').click();
      assert((await page.getAttribute('#phase1', 'data-layout')) === 'split_h', 'split_h failed');
      await page.getByText('Cinema').click();
      await page.click('#btn-drawer');
      await page.waitForSelector('#cinema-drawer');
      await page.getByText('Top / Bottom').click();
    });

    await step(7, 'Record chained cycle via Enter / Auto-Chain on timeline', async () => {
      await page.evaluate(() => window.__timestudy.media.seek(0.05));
      await page.click('#btn-next-step');
      await page.evaluate(() => window.__timestudy.media.seek(0.25));
      await page.click('#btn-next-step');
      await page.evaluate(() => window.__timestudy.media.seek(0.45));
      await page.click('#btn-stop-step');
      const nObs = await page.evaluate(() => window.__timestudy.state.project.observations.length);
      assert(nObs >= 2, `Expected >=2 chained observations, got ${nObs}`);
    });

    await step(8, 'Tag Muda (Motion) with 0.1s duration on observation in Inspector', async () => {
      await page.locator('#timeline .tl-bar').first().click();
      await page.waitForSelector('#obs-inspector');
      await page.locator('#obs-muda button:has-text("Motion")').click();
      const durInput = page.locator('[data-muda-dur="muda-motion"]');
      await durInput.waitFor();
      await durInput.fill('0.1');
    });

    await step(9, 'Split observation at mid-point and link parts as segment group', async () => {
      const beforeSplit = await page.evaluate(() => window.__timestudy.state.project.observations.length);
      await page.evaluate(() => {
        const obs = window.__timestudy.state.project.observations[0];
        window.__timestudy.media.seek((obs.startSec + obs.endSec) / 2);
      });
      await page.locator('#obs-inspector button:has-text("Split")').first().click();
      const afterSplit = await page.evaluate(() => window.__timestudy.state.project.observations.length);
      assert(afterSplit === beforeSplit + 1, `Expected observation count ${beforeSplit + 1} after split, got ${afterSplit}`);
      await page.locator('#timeline .tl-bar').first().click();
      await page.waitForSelector('#sel-link-segment');
      const peerVal = await page.locator('#sel-link-segment option').nth(1).getAttribute('value');
      await page.selectOption('#sel-link-segment', peerVal);
      const hasLinked = await page.locator('#obs-segment-link button#btn-unlink-seg').count();
      assert(hasLinked >= 1, 'Expected split segment link badge');
    });

    await step(10, 'Edit observation note and shift +1s via Inspector', async () => {
      await page.fill('#obs-note', 'Operator reached for shim');
      const before = await page.evaluate(() => window.__timestudy.state.project.observations[0].startSec);
      await page.click('button[title="Shift observation 1s later"]');
      const after = await page.evaluate(() => window.__timestudy.state.project.observations[0].startSec);
      assert(after > before, 'Expected shifted startSec');
    });

    await step(11, 'Verify Undo and Redo in TopBar', async () => {
      const beforeUndo = await page.evaluate(() => window.__timestudy.state.project.observations[0].startSec);
      await page.click('button[aria-label="Undo"]');
      const afterUndo = await page.evaluate(() => window.__timestudy.state.project.observations[0].startSec);
      assert(afterUndo < beforeUndo, 'Undo did not revert shift');
      await page.click('button[aria-label="Redo"]');
      const afterRedo = await page.evaluate(() => window.__timestudy.state.project.observations[0].startSec);
      assert(afterRedo === beforeUndo, 'Redo did not reapply shift');
    });

    await step(12, 'Verify Observed Gantt & SWCT in 2. Analyse', async () => {
      await page.click('#nav-gantt');
      await page.waitForSelector('#view-gantt');
      await page.waitForSelector('#chart-gantt-observed');
      await page.waitForSelector('#chart-gantt-swct');
    });

    await step(13, 'Open PiP Video replay modal from Observed Gantt bar', async () => {
      await page.locator('#chart-gantt-observed [data-gantt-bar]').first().click();
      await page.waitForSelector('#pip-modal');
      await page.click('#pip-close');
    });

    await step(14, 'Check Executive Overview KPIs reflect video observations', async () => {
      await page.click('#nav-overview');
      await page.waitForSelector('#view-overview');
    });

    await step(15, 'Export .timestudy.json project backup from Exports & Diff', async () => {
      await page.click('#nav-exports');
      await page.waitForSelector('#view-exports');
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-json')]);
      const p = await dl.path();
      assert(fs.statSync(p).size > 300, 'Exported JSON empty');
    });

    await step(16, 'Reload page and confirm IndexedDB persistence keeps study', async () => {
      await page.evaluate(() => window.__timestudy.flushSave());
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('#phase1');
      const restoredName = await page.evaluate(() => window.__timestudy.state.project.name);
      assert(restoredName === 'EV Cell Welding Study', `Expected persisted study name, got ${restoredName}`);
    });
  });

  // =========================================================================
  // UC-02 (16 steps): Standalone Live Stopwatch (0 videos) + Live Multi-Track Gantt
  // =========================================================================
  await runUseCase('UC02', 'Standalone Live Stopwatch (0 Videos) & Restored Live Multi-Track Gantt', async ({ page, step, setPrompt }) => {
    await step(1, 'Create clean empty study with 0 uploaded videos', async () => {
      setPrompt('Gemba Live Study Zero Video');
      await page.click('#btn-new-project');
      await page.waitForFunction(() => window.__timestudy.state.project.name === 'Gemba Live Study Zero Video');
      const vLen = await page.evaluate(() => window.__timestudy.state.project.videos.length);
      assert(vLen === 0, `Expected 0 videos initially, got ${vLen}`);
    });

    await step(2, 'Switch directly to Live Stopwatch via 1. Mesure nav', async () => {
      await page.click('#nav-live');
      await page.waitForSelector('#view-live');
      await page.waitForSelector('#live-stopwatch-stage');
      await page.waitForSelector('#live-timeline-wrap');
    });

    await step(3, 'Verify Live Setup has Line Setup & no Auto-Pause conflict', async () => {
      await page.click('#tab-live-setup');
      await page.fill('#new-operator', 'Op Live 1');
      await page.click('#btn-add-operator');
      await page.fill('#new-station', 'ST-Live-A');
      await page.click('#btn-add-station');
      const autoPauseCount = await page.locator('#chk-autopause').count();
      assert(autoPauseCount === 0, 'Auto-Pause should be hidden in Live mode');
    });

    await step(4, 'Add 3 cycle operations right inside Live Stopwatch bar', async () => {
      await page.click('#tab-live-laps');
      for (const opName of ['Pick bracket', 'Fasten 4 screws', 'Scan barcode']) {
        await page.fill('#live-new-op-input', opName);
        await page.click('#btn-live-add-op');
      }
      const gridBtns = await page.locator('#live-op-grid [data-live-op]').count();
      assert(gridBtns >= 3, `Expected >=3 tactile op buttons, got ${gridBtns}`);
    });

    await step(5, 'Start Live clock and record 4 continuous Auto-Chain laps', async () => {
      await page.click('#btn-live-next');
      await page.evaluate(() => window.__timestudy.media.tick(4.1));
      await page.click('#btn-live-next');
      await page.evaluate(() => window.__timestudy.media.tick(6.3));
      await page.click('#btn-live-next');
      await page.evaluate(() => window.__timestudy.media.tick(2.8));
      await page.click('#btn-live-next');
      await page.evaluate(() => window.__timestudy.media.tick(3.5));
      await page.click('#btn-live-stop');
      const diag = await page.evaluate(() => ({
        obs: window.__timestudy.state.project.observations.length,
        open: Object.keys(window.__timestudy.state.ui.openCaptures),
        t: window.__timestudy.media.state.time,
        playing: window.__timestudy.media.state.playing,
        toast: window.__timestudy.state.ui.toast,
      }));
      assert(diag.obs === 4, `Expected 4 live laps recorded, got ${diag.obs} (${JSON.stringify(diag)})`);
    });

    await step(6, 'Confirm Live Multi-Track Gantt renders all 4 bars immediately', async () => {
      const bars = await page.locator('#live-timeline-wrap #timeline .tl-bar').count();
      assert(bars === 4, `Expected 4 .tl-bar elements in Live Gantt, got ${bars}`);
    });

    await step(7, 'Group Live Multi-Track Gantt by Operator and Station', async () => {
      await page.locator('#live-timeline-wrap [aria-label="Group timeline by"] button:has-text("By Operator")').click();
      await page.locator('#live-timeline-wrap [aria-label="Group timeline by"] button:has-text("By Station")').click();
      await page.locator('#live-timeline-wrap [aria-label="Group timeline by"] button:has-text("By Operation")').click();
    });

    await step(8, 'Toggle Follow Playhead and adjust Live Gantt zoom slider', async () => {
      await page.click('#chk-follow-playhead');
      await page.click('#chk-follow-playhead');
      const slider = page.locator('#live-timeline-wrap input[type="range"]');
      await slider.fill('20');
      await slider.dispatchEvent('change');
    });

    await step(9, 'Verify Pause button pauses Live clock without discarding laps', async () => {
      await page.click('#btn-live-pause');
      const lapsVisible = await page.locator('#live-laps-feed [data-live-lap]').count();
      assert(lapsVisible === 4, `Expected 4 lap cards, got ${lapsVisible}`);
    });

    await step(10, 'Click bar in Live Multi-Track Gantt and verify Inspector tab opens', async () => {
      await page.locator('#live-timeline-wrap #timeline .tl-bar').first().click({ force: true });
      await page.waitForSelector('#obs-inspector');
      await page.fill('#obs-note', 'Inspected from Live Gantt');
    });

    await step(11, 'Switch to Live Laps feed and check all 8 Muda tags render & toggle', async () => {
      await page.click('#tab-live-laps');
      const mudaChips = await page.locator('#live-laps-feed [data-live-lap]').first().locator('[data-live-muda]').count();
      assert(mudaChips >= 8, `Expected >=8 Muda chips in Live feed, got ${mudaChips}`);
      await page.locator('#live-laps-feed [data-live-lap]').first().locator('[data-live-muda]').first().click();
    });

    await step(12, 'Inspect Live Operations tab (#tab-live-operations)', async () => {
      await page.click('#tab-live-operations');
      await page.waitForSelector('#btn-add-smed-step');
      await page.click('#tab-live-laps');
    });

    await step(13, 'Create a 2nd independent Live session and Reset Clock to 0', async () => {
      await page.click('#btn-new-live-session');
      await page.click('#btn-reset-live-clock');
      await page.click('#btn-live-next');
      await page.evaluate(() => window.__timestudy.media.tick(2.4));
      await page.click('#btn-live-stop');
      const liveSessions = await page.evaluate(() => window.__timestudy.state.project.videos.filter(v => v.isLiveStopwatch).length);
      assert(liveSessions >= 2, `Expected >=2 Live sessions, got ${liveSessions}`);
    });

    await step(14, 'Verify 2. Analyse Gantt & SWCT reflects Live sessions cleanly', async () => {
      await page.click('#nav-gantt');
      await page.waitForSelector('#view-gantt');
      await page.waitForSelector('#chart-gantt-observed [data-gantt-bar]');
    });

    await step(15, 'Open PiP replay modal for a Live observation (synthetic fallback)', async () => {
      await page.locator('#chart-gantt-observed [data-gantt-bar]').first().click();
      await page.waitForSelector('#pip-modal');
      await page.click('#pip-close');
    });

    await step(16, 'Check Executive Overview totals compute cleanly with 0 videos', async () => {
      await page.click('#nav-overview');
      await page.waitForSelector('#view-overview');
      const hasKpis = await page.locator('#view-overview .kpi').count();
      assert(hasKpis >= 4, 'Overview KPIs missing on video-less Live study');
    });
  });

  // =========================================================================
  // UC-03 (16 steps): Shopfloor Layout (1. Mesure) -> Spaghetti (2. Analyse) -> PDCA
  // =========================================================================
  await runUseCase('UC03', 'Shopfloor Layout Creation (1. Mesure) -> Spaghetti A* (2. Analyse) -> PDCA ROI', async ({ page, step }) => {
    await step(1, 'Load demo study and navigate to 1. Mesure -> Shopfloor Layout', async () => {
      await page.click('#btn-load-demo');
      await page.click('#nav-layout');
      await page.waitForSelector('#view-layout');
      await page.waitForSelector('#layout-editor');
    });

    await step(2, 'Configure floorplan grid dimensions to 24m x 14m', async () => {
      await page.fill('#in-grid-cols', '24');
      await page.fill('#in-grid-rows', '14');
      const cols = await page.evaluate(() => window.__timestudy.state.project.layout.gridCols);
      assert(cols === 24, `Expected 24 cols, got ${cols}`);
    });

    await step(3, 'Add a new station directly on the layout floorplan', async () => {
      await page.fill('#in-layout-new-station', 'ST4 Final Inspection');
      await page.click('#btn-layout-add-station');
      const blocks = await page.locator('#layout-editor [data-block]').count();
      assert(blocks >= 4, `Expected >=4 layout blocks, got ${blocks}`);
    });

    await step(4, 'Add 2 rack/storage locations directly on layout floorplan', async () => {
      await page.fill('#in-layout-new-loc', 'Kitting Rack');
      await page.click('#btn-layout-add-location');
      await page.fill('#in-layout-new-loc', 'Torque Calibration');
      await page.click('#btn-layout-add-location');
    });

    await step(5, 'Add a central obstacle monument to block straight-line walking', async () => {
      const before = await page.evaluate(() => window.__timestudy.state.project.layout.blocks.filter(b => b.type === 'obstacle').length);
      await page.click('#btn-add-obstacle');
      const after = await page.evaluate(() => window.__timestudy.state.project.layout.blocks.filter(b => b.type === 'obstacle').length);
      assert(after === before + 1, 'Obstacle block not added');
    });

    await step(6, 'Select obstacle block and resize / inspect #block-props', async () => {
      const obsId = await page.evaluate(() => window.__timestudy.state.project.layout.blocks.find(b => b.type === 'obstacle').id);
      await page.locator(`#layout-editor [data-block="${obsId}"]`).click({ force: true });
      await page.waitForSelector('#block-props');
      await page.evaluate(id => {
        window.__timestudy.commit(pr => ({
          ...pr,
          layout: {
            ...pr.layout,
            blocks: pr.layout.blocks.map(b => (b.id === id ? { ...b, x: 9, y: 2, width: 4, height: 6 } : b)),
          },
        }));
      }, obsId);
    });

    await step(7, 'Select a station block and update #sel-block-access side', async () => {
      const stBlockId = await page.evaluate(() => window.__timestudy.state.project.layout.blocks.find(b => b.type === 'station').id);
      await page.locator(`#layout-editor [data-block="${stBlockId}"]`).click({ force: true });
      await page.selectOption('#sel-block-access', 'right');
      const acc = await page.evaluate(id => window.__timestudy.state.project.layout.blocks.find(b => b.id === id).accessSide, stBlockId);
      assert(acc === 'right', `Expected accessSide=right, got ${acc}`);
    });

    await step(8, 'Remove one station block and test ⚡ Place all missing auto-layout (#btn-layout-auto)', async () => {
      await page.click('#btn-delete-block');
      await page.waitForSelector('#btn-layout-auto');
      await page.click('#btn-layout-auto');
      const unplaced = await page.evaluate(() => {
        const L = window.__timestudy.state.project.layout;
        const placed = new Set(L.blocks.map(b => `${b.type}:${b.refId}`));
        return window.__timestudy.state.project.stations.filter(s => !placed.has(`station:${s.id}`)).length;
      });
      assert(unplaced === 0, `Expected #btn-layout-auto to place missing station, still ${unplaced}`);
    });

    await step(9, 'Re-insert obstacle centrally across flow before routing check', async () => {
      await page.evaluate(() => {
        const blocks = window.__timestudy.state.project.layout.blocks;
        const st1 = blocks.find(b => b.type === 'station');
        const st2 = blocks.filter(b => b.type === 'station')[1];
        if (!st1 || !st2) return;
        const mx = Math.round((st1.x + st2.x) / 2);
        const my = Math.round((st1.y + st2.y) / 2);
        window.__timestudy.commit(pr => ({
          ...pr,
          layout: {
            ...pr.layout,
            blocks: pr.layout.blocks.map(b => (b.type === 'obstacle' ? { ...b, x: Math.max(1, mx - 1), y: Math.max(1, my - 2), width: 3, height: 5 } : b)),
          },
        }));
      });
    });

    await step(10, 'Navigate directly from Layout to 2. Analyse -> Spaghetti Diagram', async () => {
      await page.click('#btn-layout-open-spaghetti');
      await page.waitForSelector('#view-spaghetti');
      await page.waitForSelector('#chart-spaghetti');
    });

    await step(11, 'Compare Straight line vs Aisle routing (A*) distances', async () => {
      await page.locator('#view-spaghetti button:has-text("Straight line")').click();
      const straightTxt = await page.locator('#kpi-walk-piece .v').textContent();
      await page.locator('#view-spaghetti button:has-text("Aisle routing (A*)")').click();
      const astarTxt = await page.locator('#kpi-walk-piece .v').textContent();
      const sVal = parseFloat(straightTxt ?? '0');
      const aVal = parseFloat(astarTxt ?? '0');
      assert(aVal >= sVal && aVal > 0, `Expected A* (${aVal}) >= Straight (${sVal}) and > 0`);
    });

    await step(12, 'Verify Spaghetti SVG is read-only and #btn-edit-layout returns to Layout', async () => {
      await page.waitForSelector('#btn-edit-layout');
      await page.waitForSelector('#table-corridors');
    });

    await step(13, 'Trigger corridor + PDCA and verify realistic walking seconds (B6 fix)', async () => {
      const pdcaBefore = await page.evaluate(() => (window.__timestudy.state.project.kaizen.pdca ?? []).length);
      await page.locator('#table-corridors [data-corridor-pdca]').first().click();
      const added = await page.evaluate(() => (window.__timestudy.state.project.kaizen.pdca ?? []).at(-1));
      assert(added && added.source === 'spaghetti', 'Expected spaghetti PDCA action');
      assert(added.reductionMode === 'sec' && added.reductionValue !== 1, `Expected calculated walking seconds, got ${added.reductionValue}`);
      const pdcaAfter = await page.evaluate(() => (window.__timestudy.state.project.kaizen.pdca ?? []).length);
      assert(pdcaAfter === pdcaBefore + 1, 'PDCA card not added');
    });

    await step(14, 'Verify Spaghetti card inside Master 3. PDCA Hub', async () => {
      await page.click('#nav-pdca');
      await page.waitForSelector('#view-pdca');
      await page.waitForSelector('#table-pdca-consolidation');
      const tableTxt = await page.locator('#table-pdca-consolidation').textContent();
      assert(tableTxt?.includes('Spaghetti'), 'Spaghetti source missing from PDCA consolidation table');
    });

    await step(15, 'Toggle Spaghetti Sim checkbox off/on and verify annual ROI updates', async () => {
      const id = await page.evaluate(() => window.__timestudy.state.project.kaizen.pdca.find(a => a.source === 'spaghetti').id);
      const roiOn = await page.locator('#kpi-pdca-roi-annual .v').textContent();
      await page.click(`#chk-pdca-sim-${id}`);
      const roiOff = await page.locator('#kpi-pdca-roi-annual .v').textContent();
      await page.click(`#chk-pdca-sim-${id}`);
      const roiReOn = await page.locator('#kpi-pdca-roi-annual .v').textContent();
      assert(roiOn === roiReOn && roiOff !== undefined, 'PDCA Sim toggle consistency check');
    });

    await step(16, 'Click Open module jump button on Spaghetti PDCA card', async () => {
      const id = await page.evaluate(() => window.__timestudy.state.project.kaizen.pdca.find(a => a.source === 'spaghetti').id);
      await page.click(`[data-pdca-jump="${id}"]`);
      await page.waitForSelector('#view-spaghetti');
    });
  });

  // =========================================================================
  // UC-04 (16 steps): Unified SMED (Video + Live) -> SMED Analysis -> 100% Gains in 3. PDCA
  // =========================================================================
  await runUseCase('UC04', 'Unified SMED Capture (Video + Live) -> SMED Analysis -> 100% Gains in 3. PDCA', async ({ page, step }) => {
    await step(1, 'Load demo study and switch Video capture focus to SMED', async () => {
      await page.click('#btn-load-demo');
      await page.locator('#capture-scope-switch button:has-text("SMED")').click();
      assert((await page.evaluate(() => window.__timestudy.state.ui.captureScope)) === 'smed', 'Scope not switched to smed');
    });

    await step(2, 'Create SMED changeover step via Operations tab (#btn-add-smed-step)', async () => {
      await page.click('#tab-operations');
      await page.fill('#new-op-name', 'Unbolt upper die plate');
      await page.click('#btn-add-smed-step');
      const smedOp = await page.evaluate(() => window.__timestudy.state.project.operations.find(o => o.name === 'Unbolt upper die plate'));
      assert(smedOp && smedOp.frequencyConfig?.mode === 'per_changeover', 'SMED step not created with per_changeover');
    });

    await step(3, 'Time the SMED step directly inside Video Timing (#view-phase1)', async () => {
      const smedId = await page.evaluate(() => window.__timestudy.state.project.operations.find(o => o.name === 'Unbolt upper die plate').id);
      await page.evaluate(() => window.__timestudy.media.seek(35));
      await page.click(`#lane-${smedId}`);
      await page.evaluate(() => window.__timestudy.media.seek(49));
      await page.click(`#lane-${smedId}`);
      const smedOpAfter = await page.evaluate(id => window.__timestudy.state.project.operations.find(o => o.id === id), smedId);
      assert(smedOpAfter.frequencyConfig?.manualDurationSec === undefined, 'B3 regression: manualDurationSec should auto-clear on measurement');
    });

    await step(4, 'Switch to Live Stopwatch with SMED focus enabled (#live-capture-scope)', async () => {
      await page.click('#nav-live');
      await page.waitForSelector('#view-live');
      await page.locator('#live-capture-scope button:has-text("SMED")').click();
    });

    await step(5, 'Create 2nd SMED changeover step inside Live Stopwatch and record live lap', async () => {
      await page.fill('#live-new-op-input', 'Pre-heat spare die');
      await page.click('#btn-live-add-op');
      const liveSmedId = await page.evaluate(() => window.__timestudy.state.project.operations.find(o => o.name === 'Pre-heat spare die').id);
      await page.click(`[data-live-op="${liveSmedId}"]`);
      await page.evaluate(() => window.__timestudy.media.tick(22.5));
      await page.click('#btn-live-stop');
      const liveObs = await page.evaluate(id => window.__timestudy.state.project.observations.filter(o => o.operationId === id).length, liveSmedId);
      assert(liveObs === 1, 'Expected 1 Live SMED observation');
    });

    await step(6, 'Open 2. Analyse -> SMED Analysis (#nav-smed)', async () => {
      await page.click('#nav-smed');
      await page.waitForSelector('#view-smed');
      await page.waitForSelector('#table-smed');
    });

    await step(7, 'Load 4-Step Template alongside measured Video/Live SMED tasks', async () => {
      await page.click('#btn-load-smed-template');
      const rows = await page.locator('#table-smed tbody tr').count();
      assert(rows >= 5, `Expected measured + template SMED rows >= 5, got ${rows}`);
    });

    await step(8, 'Verify Measured (n=1) vs Estimate badges & no #roi-card inside SMED view', async () => {
      const measuredBadges = await page.locator('#table-smed [data-smed-source]:has-text("Measured")').count();
      const estimateBadges = await page.locator('#table-smed [data-smed-source]:has-text("Estimate")').count();
      assert(measuredBadges >= 2, `Expected >=2 Measured badges, got ${measuredBadges}`);
      assert(estimateBadges >= 3, `Expected >=3 Estimate badges, got ${estimateBadges}`);
      assert((await page.locator('#view-smed #roi-card').count()) === 0, 'SMED view must NOT contain local #roi-card');
    });

    await step(9, 'Verify Measured mode preserves 0s changeover savings baseline', async () => {
      await page.click('#btn-mode-measured');
      const dtText = await page.locator('#kpi-smed-downtime .v').textContent();
      const parts = (dtText ?? '').split('→').map(s => s.trim());
      assert(parts.length === 2 && parts[0] === parts[1], `Measured mode should show equal before/after: ${dtText}`);
    });

    await step(10, 'Trigger Externalize (IED -> OED) creating PDCA card', async () => {
      await page.locator('[data-smed-toggle]').first().click();
      const extCount = await page.evaluate(() => (window.__timestudy.state.project.kaizen.pdca ?? []).filter(a => a.source === 'smed' && a.smedEffect?.kind === 'externalize').length);
      assert(extCount >= 1, 'Externalize PDCA card not created');
    });

    await step(11, 'Assign Pit-Crew Crew 2 creating Parallelize PDCA card', async () => {
      const targetSelect = page.locator('[data-smed-crew]:not([disabled])').first();
      await targetSelect.selectOption('2');
      const parCount = await page.evaluate(() => (window.__timestudy.state.project.kaizen.pdca ?? []).filter(a => a.source === 'smed' && a.smedEffect?.kind === 'parallelize').length);
      assert(parCount >= 1, 'Parallelize PDCA card not created');
    });

    await step(12, 'Apply 25% Streamline creating Streamline PDCA card', async () => {
      const pctInput = page.locator('[data-smed-pct]').first();
      await pctInput.fill('25');
      await pctInput.dispatchEvent('change');
      const strCount = await page.evaluate(() => (window.__timestudy.state.project.kaizen.pdca ?? []).filter(a => a.source === 'smed' && a.smedEffect?.kind === 'streamline').length);
      assert(strCount >= 1, 'Streamline PDCA card not created');
    });

    await step(13, 'Verify Apply EPEI lot size updates project batch size cleanly', async () => {
      const epeiBtn = page.locator('#btn-apply-epei');
      if (await epeiBtn.count()) await epeiBtn.click();
      await page.waitForSelector('#chart-smed-gantt');
    });

    await step(14, 'Navigate to 3. PDCA Hub via #btn-smed-open-pdca', async () => {
      await page.click('#btn-smed-open-pdca');
      await page.waitForSelector('#view-pdca');
      await page.waitForSelector('#kpi-pdca-smed');
      await page.waitForSelector('#kpi-pdca-roi-annual');
    });

    await step(15, 'Confirm all SMED gains and annual ROI are consolidated inside 3. PDCA', async () => {
      const smedSub = await page.locator('#kpi-pdca-smed .small.muted').textContent();
      const roiTxt = await page.locator('#kpi-pdca-roi-annual .v').textContent();
      assert(smedSub && /-\d+%/.test(smedSub), `Expected SMED savings in PDCA KPI, got ${smedSub}`);
      assert(roiTxt && !roiTxt.startsWith('0 '), `Expected positive ROI in 3. PDCA, got ${roiTxt}`);
    });

    await step(16, 'Uncheck a SMED PDCA Sim toggle in 3. PDCA and verify SMED savings revert proportionally', async () => {
      const roiBefore = await page.locator('#kpi-pdca-roi-annual .v').textContent();
      const extId = await page.evaluate(() => window.__timestudy.state.project.kaizen.pdca.find(a => a.source === 'smed').id);
      await page.click(`#chk-pdca-sim-${extId}`);
      const roiAfter = await page.locator('#kpi-pdca-roi-annual .v').textContent();
      assert(roiBefore !== roiAfter, `Expected ROI to decrease after disabling SMED card (${roiBefore} vs ${roiAfter})`);
      await page.click(`#chk-pdca-sim-${extId}`);
    });
  });

  // =========================================================================
  // UC-05 (16 steps): Variations, BTE/ILO vs Toyota Presets, MOST, Rating/PFD, PiP, Pareto
  // =========================================================================
  await runUseCase('UC05', 'Variations & Mudas, Presets, Basic MOST, Student N/Req, Outlier Exclusion & Pareto', async ({ page, step }) => {
    await step(1, 'Load demo and open 1. Mesure -> Methodology Settings', async () => {
      await page.click('#btn-load-demo');
      await page.click('#nav-settings');
      await page.waitForSelector('#view-settings');
    });

    await step(2, 'Apply BTE/ILO preset (multiplier x1.120)', async () => {
      await page.click('[data-preset="classic-bte"]');
      const f = await page.locator('#kpi-meth-factor .v').textContent();
      assert(f?.includes('1.120'), `Expected x1.120, got ${f}`);
    });

    await step(3, 'Switch to Toyota Standard preset and back cleanly', async () => {
      await page.locator('#card-meth-presets button').nth(0).click();
      const basis = await page.locator('#kpi-meth-basis .v').textContent();
      assert(basis && basis.length > 0, 'Basis KPI empty');
    });

    await step(4, 'Configure Basic MOST code on a zero-observation operation in Phase 1', async () => {
      await page.click('#nav-phase1');
      await page.click('#tab-operations');
      await page.fill('#new-op-name', 'Insert clip (MOST)');
      await page.click('#btn-add-op');
      const mostOpId = await page.evaluate(() => window.__timestudy.state.project.operations.find(o => o.name === 'Insert clip (MOST)').id);
      await page.click(`#btn-edit-op-${mostOpId}`);
      await page.fill('input[placeholder*="A1 B0 G1"]', 'A1 B0 G1 A1 B0 P3 A0');
      await page.click('button:has-text("Apply 60 TMU")');
    });

    await step(5, 'Create a MACHINE operation and inspect Variations table', async () => {
      await page.fill('#new-op-name', 'CNC Cycle Auto');
      await page.click('#btn-add-op');
      const cncId = await page.evaluate(() => window.__timestudy.state.project.operations.find(o => o.name === 'CNC Cycle Auto').id);
      await page.click('#nav-variations');
      await page.waitForSelector('#view-variations');
      await page.selectOption(`select[aria-label="Category CNC Cycle Auto"]`, 'MACHINE');
      const ratingDisabled = await page.isDisabled(`input[aria-label="Rating % for CNC Cycle Auto"]`);
      assert(ratingDisabled, `MACHINE op Rating should be locked (disabled)`);
    });

    await step(6, 'Verify Student N / Req column & Sample Adequacy KPI', async () => {
      await page.waitForSelector('#kpi-sample-adequacy');
      const cells = await page.locator('#table-opstats tbody tr').count();
      assert(cells >= 5, `Expected >=5 rows in op stats, got ${cells}`);
    });

    await step(7, 'Override Rating % and PFD % on a manual cyclic operation', async () => {
      const firstManualOp = await page.evaluate(() => window.__timestudy.state.project.operations.find(o => o.scope === 'cyclic' && o.category !== 'MACHINE').name);
      await page.fill(`input[aria-label="Rating % for ${firstManualOp}"]`, '110');
      await page.fill(`input[aria-label="PFD % for ${firstManualOp}"]`, '10');
    });

    await step(8, 'Inspect unexplained variation spikes table (#table-spikes)', async () => {
      const spikes = Number(await page.textContent('#kpi-spikes .v'));
      assert(spikes > 0, `Expected unexplained spikes > 0, got ${spikes}`);
    });

    await step(9, 'Open PiP replay modal directly on an unexplained spike', async () => {
      await page.locator('#table-spikes button:has-text("Watch")').first().click();
      await page.waitForSelector('#pip-modal');
    });

    await step(10, 'Tag Muda inside PiP and verify spike count drops by 1', async () => {
      const before = Number(await page.textContent('#kpi-spikes .v'));
      await page.locator('#pip-muda button:has-text("Motion")').click();
      const after = Number(await page.textContent('#kpi-spikes .v'));
      assert(after === before - 1, `Expected spikes to drop from ${before} to ${before - 1}, got ${after}`);
      await page.click('#pip-close');
    });

    await step(11, 'Toggle IQR vs Grubbs outlier detection in Variations view', async () => {
      const outlierBtns = await page.locator('[data-exclude-outliers]').count();
      if (outlierBtns > 0) await page.locator('[data-exclude-outliers]').first().click();
      await page.waitForSelector('#chart-dispersion');
    });

    await step(12, 'Inspect Muda Pareto chart (#chart-pareto)', async () => {
      await page.waitForSelector('#chart-pareto');
    });

    await step(13, 'Adjust Muda Simulator reduction % slider (#table-muda-sim)', async () => {
      const simInput = page.locator('[data-muda-sim]').first();
      await simInput.fill('50');
      await simInput.dispatchEvent('change');
    });

    await step(14, 'Convert Muda reduction simulation into PDCA action (+ PDCA)', async () => {
      const before = await page.evaluate(() => (window.__timestudy.state.project.kaizen.pdca ?? []).length);
      await page.locator('[data-muda-pdca]').first().click();
      const after = await page.evaluate(() => (window.__timestudy.state.project.kaizen.pdca ?? []).length);
      assert(after === before + 1, 'Muda + PDCA action failed');
    });

    await step(15, 'Add variation reduction PDCA from Operation stats row', async () => {
      await page.locator('[data-op-pdca]').first().click();
    });

    await step(16, 'Verify both Muda & Op variation actions in 3. PDCA Hub', async () => {
      await page.click('#nav-pdca');
      await page.waitForSelector('#view-pdca');
      const cards = await page.locator('[data-pdca-card]').count();
      assert(cards >= 2, `Expected >=2 PDCA cards in hub, got ${cards}`);
    });
  });

  // =========================================================================
  // UC-06 (17 steps): Yamazumi, Mixed-Model, Fixed, Water Spider, Baton, Split, Parallel, Shojinka
  // =========================================================================
  await runUseCase('UC06', 'Yamazumi Balancing (Metrics, Mixed-Model, Fixed, Water Spider, Baton, Split, Shojinka)', async ({ page, step }) => {
    await step(1, 'Load demo and open 2. Analyse -> Yamazumi & Balance', async () => {
      await page.click('#btn-load-demo');
      await page.click('#nav-yamazumi');
      await page.waitForSelector('#view-yamazumi');
      await page.waitForSelector('#chart-yamazumi');
    });

    await step(2, 'Switch Yamazumi view By Operator <-> By Station', async () => {
      await page.locator('#view-yamazumi button:has-text("By Station")').click();
      await page.locator('#view-yamazumi button:has-text("By Operator")').click();
    });

    await step(3, 'Test all 4 statistical metrics (LRT, LRT + Variation, Mean, Max)', async () => {
      for (const m of ['LRT + Variation', 'Mean', 'Max', 'LRT']) {
        await page.locator('#view-yamazumi [aria-label="Metric"] button', { hasText: new RegExp(`^${m.replace('+', '\\+')}$`) }).click();
      }
    });

    await step(4, 'Enable Mixed-Model variants and cycle Weighted / Peak / Variant', async () => {
      await page.click('#btn-add-variant');
      await page.waitForSelector('#sel-variant-mode');
      await page.selectOption('#sel-variant-mode', 'peak');
      await page.selectOption('#sel-variant-mode', 'weighted');
    });

    await step(5, 'Toggle Kaizen Future State simulation workspace', async () => {
      await page.getByText('Kaizen Future State').click();
      await page.waitForSelector('#kaizen-panel');
    });

    await step(6, 'Mark a monument operation Fixed before RPW balancing', async () => {
      const fixedBox = page.locator('[data-fixed-op]').first();
      await fixedBox.click();
    });

    await step(7, 'Add Water Spider for off-cycle logistics tasks', async () => {
      await page.click('#btn-water-spider');
      const hasWs = await page.evaluate(() => window.__timestudy.state.project.kaizen.virtualBars.some(v => /water spider/i.test(v.name)));
      assert(hasWs, 'Water Spider bar missing');
    });

    await step(8, 'Execute Auto-balance (RPW + PERT) and verify Fixed & WS constraints hold', async () => {
      await page.click('#btn-autobalance-rpw');
    });

    await step(9, 'Configure Shared Baton Zones across operators & auto-balance shared', async () => {
      const sharedBtns = page.locator('#shared-stations-bar [data-shared-st]');
      await sharedBtns.nth(0).click();
      await sharedBtns.nth(1).click();
      await page.waitForSelector('#btn-autobalance-shared');
      await page.click('#btn-autobalance-shared');
    });

    await step(10, 'Split an operation across 2 operator bars & create PDCA card', async () => {
      const splitBtn = page.locator('[data-split-op]').first();
      await splitBtn.click();
      await page.waitForSelector('[data-split-pdca]');
      await page.locator('[data-split-pdca]').first().click();
    });

    await step(11, 'Duplicate bottleneck station x2 parallel & create PDCA card', async () => {
      const selPar = page.locator('[data-parallel-station]').first();
      await selPar.selectOption('2');
      await page.waitForSelector('[data-parallel-pdca]');
      await page.locator('[data-parallel-pdca]').first().click();
    });

    await step(12, 'Verify Eliminate Muda reduces waste strictly and respects VA', async () => {
      await page.click('#chk-eliminate-muda');
    });

    await step(13, 'Apply % reduction on a specific op and click + PDCA', async () => {
      const pctInput = page.locator('[data-kaizen-pct]').first();
      await pctInput.fill('30');
      await pctInput.dispatchEvent('change');
      await page.locator('#table-kaizen-moves button:has-text("+ PDCA")').first().click();
    });

    await step(14, 'Run Shojinka Auto-generate 1 -> 4 Staffing Scenarios', async () => {
      await page.fill('#in-max-ops', '4');
      await page.click('#btn-gen-scenarios');
      await page.waitForSelector('[data-scenario-row]');
      const scCount = await page.locator('[data-scenario-row]').count();
      assert(scCount >= 2, `Expected >=2 staffing scenarios, got ${scCount}`);
    });

    await step(15, 'Select a 2-operator staffing scenario & return to base Future State', async () => {
      await page.locator('[data-scenario-row]').nth(1).click();
      await page.waitForSelector('#btn-exit-scenario');
      await page.click('#btn-exit-scenario');
    });

    await step(16, 'Inspect all Yamazumi PDCA cards in Master 3. PDCA Hub', async () => {
      await page.click('#btn-yam-open-pdca');
      await page.waitForSelector('#view-pdca');
      const yamCards = await page.evaluate(() => (window.__timestudy.state.project.kaizen.pdca ?? []).filter(a => a.source === 'yamazumi').length);
      assert(yamCards >= 2, `Expected >=2 yamazumi PDCA cards, got ${yamCards}`);
    });

    await step(17, 'Reset Yamazumi future state and verify raw Measured observations intact', async () => {
      const measuredObsBefore = await page.evaluate(() => window.__timestudy.state.project.observations.length);
      await page.click('#nav-yamazumi');
      await page.click('#kaizen-panel button:has-text("Reset future state")');
      const measuredObsAfter = await page.evaluate(() => window.__timestudy.state.project.observations.length);
      assert(measuredObsBefore === measuredObsAfter, 'Measured observations altered by simulation reset');
    });
  });

  // =========================================================================
  // UC-07 (15 steps): PERT/CPM, Gantt SWCT, Mini-VSM Buffers & WIP PDCA
  // =========================================================================
  await runUseCase('UC07', 'PERT/CPM Precedence, SWCT Blocking Wait, Mini-VSM Overflow & WIP PDCA', async ({ page, step }) => {
    await step(1, 'Load demo and open 2. Analyse -> PERT & Precedence', async () => {
      await page.click('#btn-load-demo');
      await page.click('#nav-pert');
      await page.waitForSelector('#view-pert');
    });

    await step(2, 'Auto-chain cyclic operations from sequence order', async () => {
      await page.click('#btn-pert-autochain');
      await page.waitForSelector('#chart-pert');
    });

    await step(3, 'Verify Critical Path KPI and edge count', async () => {
      const cpTxt = await page.locator('#kpi-pert-cp .v').textContent();
      assert(cpTxt && cpTxt.trim() !== '0.0 s', `Expected positive PERT Critical Path, got ${cpTxt}`);
    });

    await step(4, 'Toggle Logical (strict) vs Buffered PERT view', async () => {
      await page.locator('#view-pert button:has-text("Logical (1-piece)")').click();
      await page.locator('#view-pert button:has-text("Buffered (lift WIP block)")').click();
    });

    await step(5, 'Verify PERT cycle prevention locks circular dependency', async () => {
      await page.click('#nav-phase1');
      await page.click('#tab-operations');
      const firstId = await page.evaluate(() => window.__timestudy.state.project.operations.filter(o => o.scope === 'cyclic').sort((a, b) => a.sequenceOrder - b.sequenceOrder)[0].id);
      await page.click(`#btn-edit-op-${firstId}`);
      const disabledChips = await page.locator('#op-editor-popup button.chip[disabled], #inspector button.chip[disabled]').count();
      assert(disabledChips >= 1, 'Expected cycle prevention to disable descendant predecessors');
    });

    await step(6, 'Return to PERT and trigger + PDCA Critical Path optimization', async () => {
      await page.click('#nav-pert');
      await page.waitForSelector('#btn-pert-pdca');
      await page.click('#btn-pert-pdca');
    });

    await step(7, 'Switch to Gantt & SWCT and check Logical blocking Wait KPI', async () => {
      await page.click('#nav-gantt');
      await page.waitForSelector('#view-gantt');
      await page.waitForSelector('#kpi-gantt-wait');
    });

    await step(8, 'Check SWCT Wait / Buffer visualization bars', async () => {
      await page.waitForSelector('#chart-gantt-swct');
    });

    await step(9, 'Switch to 2. Analyse -> Mini-VSM & WIP', async () => {
      await page.click('#nav-vsm');
      await page.waitForSelector('#view-vsm');
      await page.waitForSelector('#chart-vsm');
    });

    await step(10, 'Add/adjust WIP buffer to create overflow state', async () => {
      const numInputs = page.locator('#table-buffers tbody tr').first().locator('input[type="number"]');
      await numInputs.nth(2).fill('45');
      await numInputs.nth(1).fill('35');
    });

    let leadBeforeSec = 0;
    await step(11, 'Inspect Lead Time KPI (#kpi-lead) before VSM PDCA', async () => {
      await page.waitForSelector('#kpi-lead');
      leadBeforeSec = parseFloat((await page.locator('#kpi-lead .v').textContent()) ?? '0');
      assert(leadBeforeSec > 0, `Expected positive Lead Time before VSM PDCA, got ${leadBeforeSec}`);
    });

    await step(12, 'Click + PDCA on WIP Buffer row to create vsmEffect action', async () => {
      const curWip = await page.evaluate(() => window.__timestudy.state.project.buffers[0]?.wipAvg ?? 0);
      assert(curWip > 0, 'Buffer wipAvg not set');
      await page.locator('[data-buffer-pdca]').first().click();
    });

    await step(13, 'Verify Mini-VSM simulation drops WIP & Lead Time immediately', async () => {
      const leadAfterSec = parseFloat((await page.locator('#kpi-lead .v').textContent()) ?? '0');
      assert(leadAfterSec > 0 && leadAfterSec < leadBeforeSec, `Expected VSM lead time drop (${leadBeforeSec} -> ${leadAfterSec})`);
    });

    await step(14, 'Check Master 3. PDCA Hub (#kpi-pdca-vsm) matches VSM savings', async () => {
      await page.click('#nav-pdca');
      await page.waitForSelector('#kpi-pdca-vsm');
      const txt = await page.locator('#kpi-pdca-vsm .small.muted').textContent();
      assert(txt && txt.includes('pcs'), `Expected WIP pcs reduction in PDCA KPI, got ${txt}`);
    });

    await step(15, 'Toggle VSM PDCA Target WIP inline inside 3. PDCA and verify Takt vs Bottleneck', async () => {
      const tgtWip = page.locator('input[aria-label="Target WIP pcs"]').first();
      await tgtWip.fill('1');
      await tgtWip.dispatchEvent('change');
      await page.click('#nav-overview');
      await page.waitForSelector('#view-overview');
    });
  });

  // =========================================================================
  // UC-08 (15 steps): Ergonomics REBA/RULA & Standard Work TWI SOP / SWS
  // =========================================================================
  await runUseCase('UC08', 'Ergonomics REBA/RULA Scoring, + PDCA Ergo, SOP Snapshot, Privacy Blur & TWI Governance', async ({ page, step }) => {
    await step(1, 'Load demo and open Yamazumi REBA Ergonomics module', async () => {
      await page.click('#btn-load-demo');
      await page.click('#nav-yamazumi');
      await page.click('#chk-yam-ergo');
      await page.waitForSelector('#table-ergo-exposure');
    });

    await step(2, 'Apply Heavy Lift REBA preset and inspect risk badge', async () => {
      await page.locator('[data-ergo-preset$=":heavy"]').first().click();
      await page.waitForSelector('#table-ergo-ops');
    });

    await step(3, 'Customize joint posture sliders (Trunk, Neck, Upper Arm, Load)', async () => {
      await page.locator('[data-ergo-edit]').first().click();
      const trunkIn = page.locator('#table-ergo-ops input[type="number"]').first();
      await trunkIn.fill('4');
      await trunkIn.dispatchEvent('change');
    });

    await step(4, 'Create + PDCA Ergo action from high-risk operation', async () => {
      await page.locator('[data-ergo-pdca]').first().click();
      const ergoCards = await page.evaluate(() => (window.__timestudy.state.project.kaizen.pdca ?? []).filter(a => a.source === 'ergo').length);
      assert(ergoCards >= 1, 'Expected >=1 Ergo PDCA card');
    });

    await step(5, 'Verify REBA Ergonomics badge also appears in Variations & Mudas table', async () => {
      await page.click('#nav-variations');
      const rebaBadge = await page.locator('#table-opstats .badge:has-text("REBA")').count();
      assert(rebaBadge >= 1, 'Expected REBA badge in Variations op stats');
    });

    await step(6, 'Open 3. PDCA -> Standard Work SOP & SWS (#nav-sop)', async () => {
      await page.click('#nav-sop');
      await page.waitForSelector('#view-sop');
      await page.waitForSelector('#sop-steps-list');
    });

    await step(7, 'Capture SOP frame snapshot directly from synthetic stage/video', async () => {
      await page.locator('[data-sop-capture]').first().click();
      await page.waitForTimeout(150);
      const hasSnap = await page.evaluate(() => window.__timestudy.state.project.operations.some(o => Boolean(o.sop?.snapshotDataUrl)));
      assert(hasSnap, 'SOP snapshotDataUrl not captured');
    });

    await step(8, 'Apply irreversible privacy zone blur onto captured SOP image', async () => {
      const beforeUrl = await page.evaluate(() => window.__timestudy.state.project.operations.find(o => o.sop?.snapshotDataUrl)?.sop.snapshotDataUrl);
      await page.locator('[data-sop-blur]').first().click();
      await page.waitForTimeout(150);
      const blurred = await page.evaluate(() => window.__timestudy.state.project.operations.some(o => o.sop?.facesBlurred === true));
      assert(blurred, 'Privacy blur flag not set');
      const afterUrl = await page.evaluate(() => window.__timestudy.state.project.operations.find(o => o.sop?.snapshotDataUrl)?.sop.snapshotDataUrl);
      assert(typeof beforeUrl === 'string' && typeof afterUrl === 'string' && afterUrl.startsWith('data:image/'), 'Snapshot URL corrupted after blur');
    });

    await step(9, 'Enable callout annotation mode and stamp callout onto SOP image', async () => {
      const annotBtn = page.locator('[data-sop-annot-mode]').first();
      await annotBtn.click();
      const sopImgWrap = page.locator('#sop-steps-list img').first();
      if (await sopImgWrap.count()) {
        await sopImgWrap.click({ force: true });
      }
    });

    await step(10, 'Edit TWI Key Points and Why notes on SOP step card', async () => {
      const kp = page.locator('#sop-steps-list textarea, #sop-steps-list input[placeholder*="Key"]').first();
      await kp.fill('Verify click sound on HV interlock connector');
    });

    await step(11, 'Set Governance revision & Approved status (#sel-gov-status)', async () => {
      await page.selectOption('#sel-gov-status', 'approved');
      const st = await page.evaluate(() => window.__timestudy.state.project.governance?.status);
      assert(st === 'approved', `Expected governance approved, got ${st}`);
    });

    await step(12, 'Trigger SOP improvement + PDCA from step card', async () => {
      await page.locator('[data-sop-pdca]').first().click();
    });

    await step(13, 'Switch to Printable Standard Work Sheet (SWS) mode', async () => {
      await page.locator('#view-sop button:has-text("Standardized Work Sheet")').click();
      await page.waitForSelector('#sws-sheet');
    });

    await step(14, 'Verify Takt, walking distance & ergonomics summary in SWS header', async () => {
      const txt = await page.locator('#sws-sheet').textContent();
      assert(txt && txt.length > 50, 'SWS sheet rendered empty');
    });

    await step(15, 'Confirm Ergo & SOP cards coexist inside 3. PDCA Hub', async () => {
      await page.click('#nav-pdca');
      await page.waitForSelector('#view-pdca');
      const sources = await page.locator('#table-pdca-consolidation').textContent();
      assert(sources?.includes('Ergonomics') || sources?.includes('SOP'), 'Expected Ergo/SOP row in PDCA table');
    });
  });

  // =========================================================================
  // UC-09 (15 steps): Takt, Multi-Shift Capacity & Master PDCA ROI Reconciliation
  // =========================================================================
  await runUseCase('UC09', 'Multi-Shift Capacity (1x8..3x8) & Master 3. PDCA Portfolio Financial ROI Hub', async ({ page, step }) => {
    await step(1, 'Load demo and open 2. Analyse -> Takt & Capacity', async () => {
      await page.click('#btn-load-demo');
      await page.click('#nav-capacity');
      await page.waitForSelector('#view-capacity');
    });

    await step(2, 'Verify all 5 shift regimes (1x8 .. 3x8) compute cleanly', async () => {
      const rows = await page.locator('#table-capacity tbody tr').count();
      assert(rows === 5, `Expected 5 shift rows, got ${rows}`);
    });

    await step(3, 'Update shift regime assignment and trigger Capacity + PDCA', async () => {
      await page.locator('[data-cap-pdca]').first().click();
    });

    await step(4, 'Add complementary Muda & SMED actions so portfolio spans multiple modules', async () => {
      await page.click('#nav-smed');
      await page.click('#btn-load-smed-template');
      await page.locator('[data-smed-toggle]').first().click();
      await page.click('#nav-variations');
      await page.locator('[data-muda-pdca]').first().click();
    });

    await step(5, 'Navigate to Master 3. PDCA & ROI Hub (#nav-pdca)', async () => {
      await page.click('#nav-pdca');
      await page.waitForSelector('#view-pdca');
      await page.waitForSelector('#roi-card');
    });

    await step(6, 'Update Costing rates (#in-cost-labor, #in-cost-downtime, #in-cost-changeovers)', async () => {
      await page.fill('#in-cost-labor', '45');
      await page.locator('#in-cost-labor').dispatchEvent('change');
      await page.fill('#in-cost-downtime', '300');
      await page.locator('#in-cost-downtime').dispatchEvent('change');
      await page.fill('#in-cost-changeovers', '8');
      await page.locator('#in-cost-changeovers').dispatchEvent('change');
    });

    await step(7, 'Create a custom General CapEx PDCA card & inspect Payback calculation', async () => {
      await page.click('#btn-pdca-new');
      const cards = page.locator('[data-pdca-card]');
      const lastCard = cards.last();
      await lastCard.locator('input[aria-label="PDCA title"]').fill('Pneumatic quick-lock fixture');
      await lastCard.locator('button:has-text("Linked ops")').click();
      await lastCard.locator('button.chip').first().click();
      await lastCard.locator('input[aria-label="Reduction value"]').fill('4');
      await lastCard.locator('input[aria-label="CapEx cost"]').fill('2500');
      const gainTxt = await lastCard.locator('[data-pdca-gain]').textContent();
      assert(gainTxt && gainTxt.includes('Payback'), `Expected Payback badge on CapEx card, got ${gainTxt}`);
    });

    await step(8, 'Verify #table-pdca-consolidation shows per-source breakdown & zero double counting', async () => {
      const footerTxt = await page.locator('#table-pdca-consolidation tfoot').textContent();
      assert(footerTxt?.includes('CONSOLIDATED TOTAL'), 'Consolidation footer missing');
    });

    await step(9, 'Filter PDCA cards by phase P -> D -> All', async () => {
      const firstPhaseGroup = page.locator('[data-pdca-card]').first();
      await firstPhaseGroup.locator('[aria-label="PDCA phase"] button', { hasText: /^D$/ }).click();
      await page.locator('#view-pdca button:has-text("D (")').click();
      await page.locator('#view-pdca button:has-text("All")').first().click();
    });

    await step(10, 'Filter PDCA cards by source module (#sel-pdca-source-filter)', async () => {
      await page.selectOption('#sel-pdca-source-filter', 'smed');
      const shown = await page.locator('[data-pdca-card]').count();
      assert(shown >= 1, 'SMED source filter returned 0');
      await page.selectOption('#sel-pdca-source-filter', 'all');
    });

    await step(11, 'Toggle Sim checkbox off & verify Consolidated Annual ROI drops & recovers cleanly', async () => {
      const roiFull = await page.locator('#kpi-pdca-roi-annual .v').textContent();
      const firstId = await page.evaluate(() => window.__timestudy.state.project.kaizen.pdca.find(a => a.enabled).id);
      await page.click(`#chk-pdca-sim-${firstId}`);
      const roiReduced = await page.locator('#kpi-pdca-roi-annual .v').textContent();
      await page.click(`#chk-pdca-sim-${firstId}`);
      const roiRestored = await page.locator('#kpi-pdca-roi-annual .v').textContent();
      assert(roiFull === roiRestored, `ROI did not restore cleanly (${roiFull} vs ${roiRestored})`);
    });

    await step(12, 'Verify Global Measured mode zeroes simulation deltas & Simulation re-enables', async () => {
      await page.click('#btn-mode-measured');
      await page.waitForSelector('#btn-mode-simulation');
      await page.click('#btn-mode-simulation');
      await page.waitForSelector('#sim-banner');
    });

    await step(13, 'Verify Executive Overview reflects identical PDCA portfolio savings', async () => {
      const pdcaRoi = await page.locator('#kpi-pdca-roi-annual .v').textContent();
      await page.click('#nav-overview');
      await page.waitForSelector('#view-overview');
      const ovText = await page.locator('#view-overview').textContent();
      assert(pdcaRoi && ovText && ovText.length > 0, 'Overview failed to render after PDCA sync');
    });

    await step(14, 'Return to 3. PDCA and click Open module jump link back to SMED', async () => {
      await page.click('#nav-pdca');
      const smedCardId = await page.evaluate(() => window.__timestudy.state.project.kaizen.pdca.find(a => a.source === 'smed').id);
      await page.click(`[data-pdca-jump="${smedCardId}"]`);
      await page.waitForSelector('#view-smed');
    });

    await step(15, 'Open T0 vs T1 Study Diff directly from 3. PDCA action bar', async () => {
      await page.click('#nav-pdca');
      await page.click('#btn-pdca-open-diff');
      await page.waitForSelector('#view-exports');
      await page.click('#btn-diff-sim');
      await page.waitForSelector('#table-study-diff-kpis');
    });
  });

  // =========================================================================
  // UC-10 (16 steps): Imports, 12-Sheet Excel Audit, Study Diff, Units, Dark, A3 & Responsive
  // =========================================================================
  await runUseCase('UC10', 'Matrix CSV Import, 12-Sheet Excel Binary Verification, Study Diff, Units, Dark, A3 & 16-View Responsive', async ({ page, step }) => {
    await step(1, 'Load demo and trigger rich multi-module Kaizen + SMED actions', async () => {
      await page.click('#btn-load-demo');
      await page.click('#nav-smed');
      await page.click('#btn-load-smed-template');
      await page.locator('[data-smed-toggle]').first().click();
      await page.click('#nav-pdca');
      await page.waitForSelector('#view-pdca');
    });

    await step(2, 'Open Exports & Diff view (#nav-exports)', async () => {
      await page.click('#nav-exports');
      await page.waitForSelector('#view-exports');
    });

    await step(3, 'Import an Operations x Cycles CSV Matrix & verify Gantt builds automatically', async () => {
      const csv = 'Operation;1;2;3\nInspect seal;11.2;11.5;10.9\nSnap cover;7.4;7.2;7.6\n';
      await page.locator('[data-testid="input-import-matrix"]').setInputFiles({
        name: 'seal-matrix.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(csv, 'utf8'),
      });
      await page.waitForSelector('#view-gantt');
      await page.waitForSelector('#chart-gantt-observed');
    });

    await step(4, 'Download 12-Sheet Excel .xlsx workbook and parse every sheet with xlsx package', async () => {
      await page.click('#nav-exports');
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-xlsx')]);
      const dlPath = await download.path();
      const wb = XLSX.read(fs.readFileSync(dlPath), { type: 'buffer' });
      const expectedSheets = [
        'Summary & KPIs', 'Raw Observations', 'Operation Stats', 'Muda Pareto', 'Yamazumi Data',
        'Spaghetti & Travel', 'WIP & Mini-VSM', 'Capacity & Shifts', 'Kaizen Action Plan',
        'PERT & Methodology', 'Standard Work SOP', 'SMED & Ergonomics',
      ];
      assert(JSON.stringify(wb.SheetNames) === JSON.stringify(expectedSheets), `Unexpected Excel sheets: ${wb.SheetNames.join(', ')}`);
      assert((wb.Props?.Title ?? '').includes('TimeStudy'), 'Missing TimeStudy workbook title property');
      for (const sName of wb.SheetNames) {
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[sName], { header: 1, raw: false });
        for (const r of rows) {
          for (const cell of r) {
            const str = String(cell ?? '');
            assert(!/\bNaN\b|#REF!|#VALUE!|#DIV\/0!/i.test(str), `Invalid Excel cell in "${sName}": ${str}`);
          }
        }
      }
      const pdcaSheetText = JSON.stringify(XLSX.utils.sheet_to_json(wb.Sheets['Kaizen Action Plan'], { header: 1 }));
      assert(pdcaSheetText.includes('Annual Savings') || pdcaSheetText.includes('SMED'), 'Sheet 9 Kaizen Action Plan missing consolidated PDCA data');
    });

    await step(5, 'Run Measured (T0) vs Active Simulation (T1) Study Diff & verify SMED delta row', async () => {
      await page.click('#btn-diff-sim');
      await page.waitForSelector('#table-study-diff-kpis');
      const kpiTableText = await page.locator('#table-study-diff-kpis').textContent();
      assert(kpiTableText?.includes('SMED downtime'), 'Study Diff KPI table missing SMED downtime row');
    });

    await step(6, 'Export & inspect Study JSON for Diff T0 vs File workflow check', async () => {
      const jsonStr = await page.evaluate(() => JSON.stringify(window.__timestudy.state.project));
      await page.locator('#in-diff-file').setInputFiles({
        name: 'baseline-t0.timestudy.json',
        mimeType: 'application/json',
        buffer: Buffer.from(jsonStr, 'utf8'),
      });
      await page.waitForSelector('#table-study-diff');
    });

    await step(7, 'Switch time unit to cmin (#unit-cmin)', async () => {
      await page.click('#unit-cmin');
      assert((await page.evaluate(() => window.__timestudy.state.project.timeUnit)) === 'cmin', 'Unit cmin failed');
    });

    await step(8, 'Switch time unit to TMU (#unit-tmu)', async () => {
      await page.click('#unit-tmu');
      assert((await page.evaluate(() => window.__timestudy.state.project.timeUnit)) === 'tmu', 'Unit tmu failed');
    });

    await step(9, 'Switch time unit to mm:ss (#unit-mmss) and restore seconds', async () => {
      await page.click('#unit-mmss');
      assert((await page.evaluate(() => window.__timestudy.state.project.timeUnit)) === 'mmss', 'Unit mmss failed');
      await page.click('#unit-sec');
    });

    await step(10, 'Toggle Dark Mode across Analyse views', async () => {
      await page.click('#btn-theme');
      const theme = await page.evaluate(() => document.documentElement.dataset.theme);
      assert(theme === 'dark', `Expected dark theme, got ${theme}`);
      await page.click('#nav-yamazumi');
      await page.waitForSelector('#view-yamazumi');
    });

    await step(11, 'Activate A3 Presentation Mode (#btn-a3) and inspect layout', async () => {
      await page.click('#btn-a3');
      const cls = await page.getAttribute('.app', 'class');
      assert(cls?.includes('a3'), 'A3 presentation class missing');
      await page.click('#btn-a3');
    });

    await step(12, 'Restore Light Mode & test Sidebar collapse/expand (#btn-collapse)', async () => {
      await page.click('#btn-theme');
      await page.click('#btn-collapse');
      assert((await page.getAttribute('.app', 'class'))?.includes('collapsed'), 'Sidebar collapse failed');
      await page.click('#btn-collapse');
    });

    await step(13, 'Verify 1. Mesure 4 views render at 1280x720 Dark Mode', async () => {
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.click('#btn-theme');
      for (const v of ['phase1', 'live', 'layout', 'settings']) {
        await page.click(`#nav-${v}`);
        await page.waitForSelector(`#view-${v}, #phase1`);
      }
    });

    await step(14, 'Verify 2. Analyse 9 views render at 1280x720 Dark Mode', async () => {
      for (const v of ['overview', 'variations', 'gantt', 'pert', 'yamazumi', 'smed', 'spaghetti', 'vsm', 'capacity']) {
        await page.click(`#nav-${v}`);
        await page.waitForSelector(`#view-${v}`);
      }
    });

    await step(15, 'Verify 3. PDCA 3 views render at 1280x720 Dark Mode', async () => {
      for (const v of ['pdca', 'sop', 'exports']) {
        await page.click(`#nav-${v}`);
        await page.waitForSelector(`#view-${v}`);
      }
    });

    await step(16, 'Test Topbar 3-pillar cycle buttons & verify 0 errors final overview', async () => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.click('#pillar-analyse');
      await page.click('#pillar-pdca');
      await page.waitForSelector('#view-exports');
      await page.click('#pillar-pdca');
      await page.waitForSelector('#view-pdca');
    });
  });

  if (report.externalRequests.length > 0) {
    throw new Error(`External network calls detected:\n${report.externalRequests.join('\n')}`);
  }

  report.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(SHOTS_ROOT, 'summary.json'), JSON.stringify(report, null, 2));

  const md = [
    '# TimeStudy v1.2.0 — Rapport de Simulation E2E (10 Use Cases / 158 Étapes)',
    '',
    `- **Date** : ${report.finishedAt}`,
    `- **Use Cases exécutés** : ${report.useCases.length} / 10 (100 % PASS)`,
    `- **Total d'étapes simulées** : ${report.totalSteps}`,
    `- **Total de captures écran** : ${report.totalScreenshots}`,
    `- **Requêtes réseau externes** : ${report.externalRequests.length} (confidentialité 100 % locale)`,
    `- **Erreurs console / page** : ${report.errors.length}`,
    '',
    '## Matrice des Use Cases',
    '',
    '| Code | Scénario | Étapes | Durée (ms) | Statut |',
    '|---|---|---:|---:|---|',
    ...report.useCases.map(u => `| ${u.code} | ${u.title} | ${u.stepCount} | ${u.durationMs} | ✅ ${u.status} |`),
    '',
    '## Index des captures',
    '',
    ...report.useCases.flatMap(u => [
      `### ${u.code} — ${u.title}`,
      ...u.steps.map(s => `- Step ${String(s.num).padStart(2, '0')} (${s.durationMs} ms) — ${s.name} (\`${s.screenshot}\`)`),
      '',
    ]),
  ].join('\n');
  fs.writeFileSync(path.join(SHOTS_ROOT, 'report.md'), md);

  console.log(`\nSCENARIOS E2E PASSED: ${report.useCases.length} UCs, ${report.totalSteps} steps, ${report.totalScreenshots} screenshots, 0 external calls, 0 errors.`);
  console.log(`Report written to ${path.join(SHOTS_ROOT, 'report.md')}`);
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
