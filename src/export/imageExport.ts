import { safeFileName } from './excelExport';

/** Serialize an SVG element to a standalone string (with explicit size + white background). */
export function svgToString(svg: SVGSVGElement, background = '#ffffff'): { text: string; width: number; height: number } {
  const vb = svg.viewBox?.baseVal;
  const width = vb && vb.width ? vb.width : svg.clientWidth || 800;
  const height = vb && vb.height ? vb.height : svg.clientHeight || 400;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.setAttribute('viewBox', `0 0 ${width} ${height}`);
  // Resolve CSS variables into literal colors so the exported PNG is theme independent.
  const cs = getComputedStyle(svg);
  const walk = (src: Element, dst: Element) => {
    if (src instanceof SVGElement && dst instanceof SVGElement) {
      const c = getComputedStyle(src);
      for (const p of ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'font-size', 'font-family', 'font-weight']) {
        const v = c.getPropertyValue(p);
        if (v) dst.style.setProperty(p, v);
      }
    }
    const s = Array.from(src.children); const d = Array.from(dst.children);
    s.forEach((el, i) => { const t = d[i]; if (t) walk(el, t); });
  };
  try { walk(svg, clone); } catch { /* jsdom fallback */ }
  void cs;
  const rect = `<rect x="0" y="0" width="${width}" height="${height}" fill="${background}"/>`;
  clone.insertAdjacentHTML('afterbegin', rect);
  return { text: new XMLSerializer().serializeToString(clone), width, height };
}

export async function svgToPngBlob(svg: SVGSVGElement, scale = 2): Promise<Blob> {
  const { text, width, height } = svgToString(svg);
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('SVG render failed')); img.src = url; });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('PNG encoding failed'))), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}

export async function downloadSvgAsPng(svg: SVGSVGElement, name: string): Promise<void> {
  const blob = await svgToPngBlob(svg);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = `${safeFileName(name)}.png`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const printReport = () => window.print();
