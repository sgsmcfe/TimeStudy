import { applyPrivacyBlurToCanvas, type BlurRegion } from './privacyBlur';

/**
 * Capture a compressed WebP/PNG snapshot from the active <video> element or #synthetic-stage SVG.
 * Runs 100% locally in the browser; optionally applies irreversible privacy blur.
 */
export async function captureStageSnapshot(opts: {
  maxWidth?: number;
  autoBlurFaces?: boolean;
  blurRegions?: BlurRegion[];
  fallbackLabel?: string;
} = {}): Promise<{ dataUrl: string; blurredCount: number } | undefined> {
  if (typeof document === 'undefined') return undefined;
  const maxW = Math.max(160, Math.min(1280, opts.maxWidth ?? 720));

  const videoEl = document.getElementById('video-el') as HTMLVideoElement | null;
  const svgEl = document.getElementById('synthetic-stage') as SVGSVGElement | null;

  const canvas = document.createElement('canvas');
  let ctx: CanvasRenderingContext2D | null = null;
  try { ctx = canvas.getContext('2d'); } catch { ctx = null; }

  if (videoEl && videoEl.videoWidth > 0 && videoEl.videoHeight > 0 && ctx) {
    const scale = Math.min(1, maxW / videoEl.videoWidth);
    canvas.width = Math.max(1, Math.round(videoEl.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(videoEl.videoHeight * scale));
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
  } else if (svgEl && ctx) {
    const vb = svgEl.viewBox?.baseVal;
    const sw = vb && vb.width > 0 ? vb.width : 640;
    const sh = vb && vb.height > 0 ? vb.height : 360;
    const scale = Math.min(1, maxW / sw);
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));

    try {
      const xml = new XMLSerializer().serializeToString(svgEl);
      const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
      const img = new Image();
      const loaded = await new Promise<boolean>(resolve => {
        const timer = setTimeout(() => resolve(false), 600);
        img.onload = () => { clearTimeout(timer); resolve(true); };
        img.onerror = () => { clearTimeout(timer); resolve(false); };
        img.src = svgUrl;
      });
      if (loaded && img.width > 0) {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      } else {
        drawSyntheticFallbackCard(ctx, canvas.width, canvas.height, opts.fallbackLabel ?? 'SOP Frame');
      }
    } catch {
      drawSyntheticFallbackCard(ctx, canvas.width, canvas.height, opts.fallbackLabel ?? 'SOP Frame');
    }
  } else {
    // Headless / jsdom fallback when no raster canvas context is installed
    const label = (opts.fallbackLabel ?? 'SOP Snapshot').replace(/[<>&"]/g, '');
    const svgFallback = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270" viewBox="0 0 480 270"><rect width="480" height="270" fill="#0f172a"/><rect x="18" y="18" width="444" height="234" rx="10" fill="#1e293b" stroke="#38bdf8" stroke-width="2"/><text x="240" y="130" fill="#f8fafc" font-family="sans-serif" font-size="18" font-weight="bold" text-anchor="middle">${label}</text><text x="240" y="160" fill="#94a3b8" font-family="sans-serif" font-size="12" text-anchor="middle">Captured locally in TimeStudy</text></svg>`;
    return { dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgFallback)}`, blurredCount: 0 };
  }

  let blurredCount = 0;
  if (opts.autoBlurFaces || (opts.blurRegions && opts.blurRegions.length > 0)) {
    const res = await applyPrivacyBlurToCanvas(canvas, {
      autoDetectFaces: opts.autoBlurFaces,
      regions: opts.blurRegions,
    });
    blurredCount = res.blurredCount;
  }

  try {
    const webp = canvas.toDataURL('image/webp', 0.78);
    if (webp && webp.startsWith('data:image/webp')) return { dataUrl: webp, blurredCount };
    const png = canvas.toDataURL('image/png');
    if (png && png.startsWith('data:image/')) return { dataUrl: png, blurredCount };
  } catch {
    // ignore
  }
  return undefined;
}

function drawSyntheticFallbackCard(ctx: CanvasRenderingContext2D, w: number, h: number, label: string) {
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.strokeRect(12, 12, w - 24, h - 24);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, w / 2, h / 2);
}
