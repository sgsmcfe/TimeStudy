import type { Category, Observation, Operation, Project } from '../types/domain';
import { applyPrivacyBlurToCanvas } from './privacyBlur';

export interface CaptureSnapshotOptions {
  maxWidth?: number;
  fallbackLabel?: string;
  autoBlurFaces?: boolean;
}

export interface CaptureSnapshotResult {
  dataUrl: string;
  blurredCount: number;
  source: 'video' | 'synthetic' | 'diagram' | 'upload';
}

const CAT_HEX: Record<Category, string> = {
  VA: '#16a34a',
  NNVA: '#d97706',
  MUDA: '#dc2626',
  MACHINE: '#2563eb',
};

function encodeCanvas(canvas: HTMLCanvasElement): string {
  const webp = canvas.toDataURL('image/webp', 0.78);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png');
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function drawSvgFallbackDiagram(label: string, subtitle: string, w: number, h: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f172a"/><stop offset="100%" stop-color="#1e293b"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#bg)"/>
    <rect x="24" y="24" width="${w - 48}" height="${h - 48}" rx="12" fill="none" stroke="#334155" stroke-width="2" stroke-dasharray="6 4"/>
    <text x="50%" y="44%" dominant-baseline="middle" text-anchor="middle" fill="#f8fafc" font-family="system-ui,sans-serif" font-size="22" font-weight="700">${escapeXml(label)}</text>
    <text x="50%" y="56%" dominant-baseline="middle" text-anchor="middle" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="14">${escapeXml(subtitle)}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

async function renderFallbackDiagram(
  opts: CaptureSnapshotOptions,
  ctxData?: { project?: Project; op?: Operation; obs?: Observation },
): Promise<CaptureSnapshotResult> {
  const maxW = opts.maxWidth ?? 720;
  const h = Math.round((maxW * 9) / 16);
  const op = ctxData?.op;
  const project = ctxData?.project;
  const obs = ctxData?.obs;
  const label = opts.fallbackLabel || (op ? `${op.code ? `${op.code} · ` : ''}${op.name}` : 'SOP Workstation Snapshot');
  const subtitle = obs
    ? `Observation ${(obs.endSec - obs.startSec).toFixed(1)} s (${obs.startSec.toFixed(1)} → ${obs.endSec.toFixed(1)} s)`
    : op?.category
      ? `Standard Work Diagram · ${op.category}`
      : 'Workstation Visual Standard';

  if (typeof document === 'undefined') {
    return { dataUrl: drawSvgFallbackDiagram(label, subtitle, maxW, h), blurredCount: 0, source: 'diagram' };
  }

  const canvas = document.createElement('canvas');
  canvas.width = maxW;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: drawSvgFallbackDiagram(label, subtitle, maxW, h), blurredCount: 0, source: 'diagram' };
  }

  // Dark workstation blueprint backdrop
  const grad = ctx.createLinearGradient(0, 0, maxW, h);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(1, '#1e293b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, maxW, h);

  // Blueprint grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
  ctx.lineWidth = 1;
  for (let x = 36; x < maxW; x += 36) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  for (let y = 36; y < h; y += 36) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(maxW, y); ctx.stroke();
  }

  // Header strip
  const catColor = op ? CAT_HEX[op.category] : '#38bdf8';
  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.fillRect(0, 0, maxW, 56);
  ctx.fillStyle = catColor;
  ctx.fillRect(0, 0, 8, 56);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText(label.slice(0, 58), 22, 34);

  if (op) {
    ctx.fillStyle = catColor;
    ctx.fillRect(maxW - 106, 14, 88, 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(op.category, maxW - 62, 32);
    ctx.textAlign = 'left';
  }

  // Mini shop-floor station strip
  const stations = project?.stations?.slice().sort((a, b) => a.order - b.order) ?? [];
  if (stations.length > 0) {
    const padX = 36;
    const areaW = maxW - padX * 2;
    const boxW = Math.min(130, Math.max(74, Math.floor((areaW - (stations.length - 1) * 14) / stations.length)));
    const totalW = stations.length * boxW + (stations.length - 1) * 14;
    const startX = Math.max(padX, (maxW - totalW) / 2);
    const boxY = Math.round(h * 0.32);
    const boxH = 88;
    const activeStId = obs?.stationId ?? op?.defaultStationId;

    stations.forEach((st, idx) => {
      const bx = startX + idx * (boxW + 14);
      const active = st.id === activeStId;
      ctx.fillStyle = active ? 'rgba(56, 189, 248, 0.20)' : 'rgba(30, 41, 59, 0.85)';
      ctx.strokeStyle = active ? catColor : '#475569';
      ctx.lineWidth = active ? 3 : 1.5;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(bx, boxY, boxW, boxH, 10);
      else ctx.rect(bx, boxY, boxW, boxH);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = active ? '#ffffff' : '#cbd5e1';
      ctx.font = active ? 'bold 13px system-ui, sans-serif' : '12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText((st.code || st.name).slice(0, 14), bx + boxW / 2, boxY + 34);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillText(st.name.slice(0, 16), bx + boxW / 2, boxY + 56);

      if (active) {
        const opObj = project?.operators.find(o => o.id === (obs?.operatorId ?? op?.defaultOperatorId));
        if (opObj) {
          ctx.fillStyle = opObj.color || '#38bdf8';
          ctx.beginPath();
          ctx.arc(bx + boxW / 2, boxY + boxH + 18, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 10px system-ui, sans-serif';
          ctx.fillText(opObj.code.slice(0, 3), bx + boxW / 2, boxY + boxH + 21);
        }
      }
      ctx.textAlign = 'left';
    });
  } else {
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.strokeRect(36, 86, maxW - 72, h - 150);
  }

  // Footer info strip
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillRect(0, h - 54, maxW, 54);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillText(subtitle, 22, h - 30);
  if (op?.sop?.keyPoints) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(`Key points: ${op.sop.keyPoints.slice(0, 72)}`, 22, h - 12);
  }

  let blurredCount = 0;
  if (opts.autoBlurFaces) {
    const res = await applyPrivacyBlurToCanvas(canvas, { autoDetectFaces: true });
    blurredCount = res.blurredCount;
  }
  return { dataUrl: encodeCanvas(canvas), blurredCount, source: 'diagram' };
}

function captureElementToCanvas(
  sourceEl: HTMLVideoElement | HTMLCanvasElement,
  srcW: number,
  srcH: number,
  maxW: number,
): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || !srcW || !srcH) return null;
  const scale = Math.min(1, maxW / srcW);
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(sourceEl, 0, 0, w, h);
  return canvas;
}

/** Capture a frame from the currently mounted video or synthetic canvas stage. */
export async function captureStageSnapshot(opts: CaptureSnapshotOptions = {}): Promise<CaptureSnapshotResult | null> {
  if (typeof document === 'undefined') return null;
  const maxW = opts.maxWidth ?? 720;
  const autoBlurFaces = opts.autoBlurFaces ?? true;

  const videoEl = document.getElementById('video-el') as HTMLVideoElement | null;
  const synthEl = document.getElementById('synthetic-stage') as HTMLCanvasElement | null;

  let canvas: HTMLCanvasElement | null = null;
  let source: CaptureSnapshotResult['source'] = 'diagram';

  if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
    canvas = captureElementToCanvas(videoEl, videoEl.videoWidth, videoEl.videoHeight, maxW);
    source = 'video';
  } else if (synthEl && synthEl.width > 0 && synthEl.height > 0) {
    canvas = captureElementToCanvas(synthEl, synthEl.width, synthEl.height, maxW);
    source = 'synthetic';
  }

  if (!canvas) {
    return renderFallbackDiagram(opts);
  }

  let blurredCount = 0;
  if (autoBlurFaces) {
    const res = await applyPrivacyBlurToCanvas(canvas, { autoDetectFaces: true });
    blurredCount = res.blurredCount;
  }
  return { dataUrl: encodeCanvas(canvas), blurredCount, source };
}

async function seekOffscreenVideoFrame(url: string, targetSec: number, maxW: number): Promise<HTMLCanvasElement | null> {
  if (typeof document === 'undefined' || !url) return null;
  const vid = document.createElement('video');
  vid.muted = true;
  vid.playsInline = true;
  vid.preload = 'auto';
  vid.crossOrigin = 'anonymous';
  vid.src = url;

  const loaded = await new Promise<boolean>((resolve) => {
    let settled = false;
    const done = (ok: boolean) => { if (!settled) { settled = true; resolve(ok); } };
    const timer = setTimeout(() => done(false), 2500);
    vid.onloadeddata = () => { clearTimeout(timer); done(vid.videoWidth > 0); };
    vid.onerror = () => { clearTimeout(timer); done(false); };
  });
  if (!loaded || !vid.videoWidth || !vid.videoHeight) return null;

  const seekSec = Math.max(0, Math.min(vid.duration || targetSec, targetSec));
  if (Math.abs(vid.currentTime - seekSec) > 0.05) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => { if (!settled) { settled = true; resolve(); } };
      const timer = setTimeout(done, 1500);
      vid.onseeked = () => { clearTimeout(timer); done(); };
      try { vid.currentTime = seekSec; } catch { clearTimeout(timer); done(); }
    });
  }

  const canvas = captureElementToCanvas(vid, vid.videoWidth, vid.videoHeight, maxW);
  vid.removeAttribute('src');
  vid.load();
  return canvas;
}

/**
 * Capture a visual snapshot for a specific operation even when viewed from the SOP tab:
 * 1) offscreen seek of linked local video,
 * 2) currently mounted stage (`#video-el` / `#synthetic-stage`),
 * 3) shop-floor diagram card showing station, operator, and operation metadata.
 */
export async function captureOperationSnapshot(
  project: Project,
  videoUrls: Record<string, string>,
  op: Operation,
  obs?: Observation,
  opts: CaptureSnapshotOptions = {},
): Promise<CaptureSnapshotResult> {
  const maxW = opts.maxWidth ?? 720;
  const autoBlurFaces = opts.autoBlurFaces ?? true;

  const videoId = obs?.videoId ?? project.videos.find(v => !v.isLiveStopwatch && Boolean(videoUrls[v.id]))?.id;
  const url = videoId ? videoUrls[videoId] : undefined;
  const targetSec = obs ? (obs.startSec + obs.endSec) / 2 : (op.sop?.snapshotTimeSec ?? 1.5);

  if (url) {
    const offscreen = await seekOffscreenVideoFrame(url, targetSec, maxW).catch(() => null);
    if (offscreen) {
      let blurredCount = 0;
      if (autoBlurFaces) {
        const res = await applyPrivacyBlurToCanvas(offscreen, { autoDetectFaces: true });
        blurredCount = res.blurredCount;
      }
      return { dataUrl: encodeCanvas(offscreen), blurredCount, source: 'video' };
    }
  }

  const mountedVideo = typeof document !== 'undefined' ? (document.getElementById('video-el') as HTMLVideoElement | null) : null;
  const mountedSynth = typeof document !== 'undefined' ? (document.getElementById('synthetic-stage') as HTMLCanvasElement | null) : null;
  if ((mountedVideo && mountedVideo.readyState >= 2 && mountedVideo.videoWidth > 0) || (mountedSynth && mountedSynth.width > 0)) {
    const mounted = await captureStageSnapshot({ ...opts, maxWidth: maxW, autoBlurFaces });
    if (mounted && mounted.source !== 'diagram') return mounted;
  }

  return renderFallbackDiagram(
    { ...opts, maxWidth: maxW, autoBlurFaces, fallbackLabel: opts.fallbackLabel || `${op.code ? `${op.code} · ` : ''}${op.name}` },
    { project, op, obs },
  );
}

/** Load an uploaded photo file (camera / phone / workstation snapshot), scale and privacy-blur it client-side. */
export async function readImageFileSnapshot(
  file: File,
  opts: { maxWidth?: number; autoBlurFaces?: boolean } = {},
): Promise<CaptureSnapshotResult | null> {
  if (typeof document === 'undefined' || !file) return null;
  const maxW = opts.maxWidth ?? 720;
  const autoBlurFaces = opts.autoBlurFaces ?? true;
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    const ok = await new Promise<boolean>((resolve) => {
      img.onload = () => resolve(img.width > 0 && img.height > 0);
      img.onerror = () => resolve(false);
      img.src = objectUrl;
    });
    if (!ok) return null;
    const scale = Math.min(1, maxW / img.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let blurredCount = 0;
    if (autoBlurFaces) {
      const res = await applyPrivacyBlurToCanvas(canvas, { autoDetectFaces: true });
      blurredCount = res.blurredCount;
    }
    return { dataUrl: encodeCanvas(canvas), blurredCount, source: 'upload' };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
