export interface BlurRegion {
  /** Normalized coordinates [0..1] relative to image dimensions */
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Irreversibly pixelates (destroys original pixels via block averaging) rectangular regions on a canvas.
 * Optionally leverages Chromium's local FaceDetector API when available, plus explicit manual regions.
 * 100% client-side (zero network upload).
 */
export async function applyPrivacyBlurToCanvas(
  canvas: HTMLCanvasElement,
  opts: { autoDetectFaces?: boolean; regions?: BlurRegion[]; blockSize?: number } = {},
): Promise<{ blurredCount: number }> {
  const ctx = canvas.getContext('2d');
  if (!ctx || canvas.width <= 0 || canvas.height <= 0) return { blurredCount: 0 };

  const boxes: { x: number; y: number; w: number; h: number }[] = [];

  if (opts.autoDetectFaces && typeof globalThis !== 'undefined' && 'FaceDetector' in globalThis) {
    try {
      const Detector = (globalThis as unknown as { FaceDetector: new (cfg?: unknown) => { detect: (img: HTMLCanvasElement) => Promise<{ boundingBox: DOMRectReadOnly }[]> } }).FaceDetector;
      const detector = new Detector({ fastMode: true, maxDetectedFaces: 12 });
      const faces = await detector.detect(canvas);
      for (const f of faces) {
        const b = f.boundingBox;
        if (b.width > 0 && b.height > 0) boxes.push({ x: b.x, y: b.y, w: b.width, h: b.height });
      }
    } catch {
      // FaceDetector unavailable or disabled in this browser context
    }
  }

  for (const r of opts.regions ?? []) {
    const x = Math.max(0, Math.round(r.x * canvas.width));
    const y = Math.max(0, Math.round(r.y * canvas.height));
    const w = Math.max(4, Math.round(r.w * canvas.width));
    const h = Math.max(4, Math.round(r.h * canvas.height));
    boxes.push({ x, y, w, h });
  }

  if (!boxes.length) return { blurredCount: 0 };

  const block = Math.max(6, Math.round(opts.blockSize ?? 14));
  for (const box of boxes) {
    const bx = Math.max(0, Math.min(canvas.width - 1, Math.floor(box.x)));
    const by = Math.max(0, Math.min(canvas.height - 1, Math.floor(box.y)));
    const bw = Math.min(canvas.width - bx, Math.max(1, Math.ceil(box.w)));
    const bh = Math.min(canvas.height - by, Math.max(1, Math.ceil(box.h)));
    if (bw <= 0 || bh <= 0) continue;

    try {
      const img = ctx.getImageData(bx, by, bw, bh);
      const data = img.data;
      for (let yy = 0; yy < bh; yy += block) {
        for (let xx = 0; xx < bw; xx += block) {
          let rSum = 0; let gSum = 0; let bSum = 0; let aSum = 0; let cnt = 0;
          const yEnd = Math.min(bh, yy + block);
          const xEnd = Math.min(bw, xx + block);
          for (let py = yy; py < yEnd; py++) {
            for (let px = xx; px < xEnd; px++) {
              const idx = (py * bw + px) * 4;
              rSum += data[idx]!;
              gSum += data[idx + 1]!;
              bSum += data[idx + 2]!;
              aSum += data[idx + 3]!;
              cnt++;
            }
          }
          const rAvg = Math.round(rSum / cnt);
          const gAvg = Math.round(gSum / cnt);
          const bAvg = Math.round(bSum / cnt);
          const aAvg = Math.round(aSum / cnt);
          for (let py = yy; py < yEnd; py++) {
            for (let px = xx; px < xEnd; px++) {
              const idx = (py * bw + px) * 4;
              data[idx] = rAvg;
              data[idx + 1] = gAvg;
              data[idx + 2] = bAvg;
              data[idx + 3] = aAvg;
            }
          }
        }
      }
      ctx.putImageData(img, bx, by);
    } catch {
      // Fallback opaque mosaic fill if getImageData throws
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(bx, by, bw, bh);
    }
  }

  return { blurredCount: boxes.length };
}

/** Apply irreversible privacy mosaic blur to an existing snapshot DataURL. */
export async function blurSnapshotDataUrl(
  dataUrl: string,
  opts: { autoDetectFaces?: boolean; regions?: BlurRegion[] } = {},
): Promise<{ dataUrl: string; blurredCount: number }> {
  if (typeof document === 'undefined' || !dataUrl) return { dataUrl, blurredCount: 0 };
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = dataUrl;
  }).catch(() => {});
  if (!img.width || !img.height) return { dataUrl, blurredCount: 0 };

  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dataUrl, blurredCount: 0 };
  ctx.drawImage(img, 0, 0);
  const { blurredCount } = await applyPrivacyBlurToCanvas(canvas, opts);
  if (!blurredCount) return { dataUrl, blurredCount: 0 };
  const webp = canvas.toDataURL('image/webp', 0.78);
  return {
    dataUrl: webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png'),
    blurredCount,
  };
}
