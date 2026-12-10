import React, { useEffect, useState } from 'react';

interface TipState {
  text: string;
  x: number;
  y: number;
}

function resolveTooltipText(target: EventTarget | null): { text: string; el: HTMLElement } | null {
  let node = target instanceof Element ? (target as HTMLElement) : null;
  while (node && node !== document.body) {
    if (node.id === 'tooltip-overlay') return null;
    const dataTip = node.getAttribute('data-tip');
    if (dataTip && dataTip.trim()) return { text: dataTip.trim(), el: node };
    const titleAttr = node.getAttribute('title');
    if (titleAttr && titleAttr.trim()) return { text: titleAttr.trim(), el: node };
    // Auto-show full text whenever a label/cell/badge is visually truncated with ellipsis
    if (
      node.clientWidth > 0 &&
      node.scrollWidth > node.clientWidth + 2 &&
      node.children.length <= 2 &&
      !node.matches('input, select, textarea, .tl-viewport, .chart-wrap, svg')
    ) {
      const txt = node.textContent?.replace(/\s+/g, ' ').trim();
      if (txt && txt.length > 2 && txt.length <= 300) return { text: txt, el: node };
    }
    node = node.parentElement;
  }
  return null;
}

/** Instant rich hover tooltip reading `data-tip`, native `title`, and truncated-text overflow non-destructively. */
export const TooltipOverlay: React.FC = () => {
  const [tip, setTip] = useState<TipState | null>(null);

  useEffect(() => {
    const clear = () => setTip(null);

    const updatePos = (clientX: number, clientY: number, text: string) => {
      const maxX = Math.max(8, (window.innerWidth || 1280) - 340);
      const maxY = Math.max(8, (window.innerHeight || 720) - 96);
      const x = Math.min(maxX, Math.max(8, clientX + 14));
      const y = clientY > maxY - 24 ? Math.max(8, clientY - 48) : Math.max(8, clientY + 16);
      setTip({ text, x, y });
    };

    const onMove = (e: MouseEvent) => {
      const res = resolveTooltipText(e.target);
      if (!res) {
        setTip(null);
        return;
      }
      updatePos(e.clientX, e.clientY, res.text);
    };

    const onLeaveDoc = (e: MouseEvent) => {
      if (!e.relatedTarget) clear();
    };

    document.addEventListener('mouseover', onMove, true);
    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('mouseout', onLeaveDoc, true);
    document.addEventListener('pointerdown', clear, true);
    document.addEventListener('keydown', clear, true);
    window.addEventListener('scroll', clear, true);
    window.addEventListener('blur', clear);
    return () => {
      document.removeEventListener('mouseover', onMove, true);
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('mouseout', onLeaveDoc, true);
      document.removeEventListener('pointerdown', clear, true);
      document.removeEventListener('keydown', clear, true);
      window.removeEventListener('scroll', clear, true);
      window.removeEventListener('blur', clear);
    };
  }, []);

  if (!tip) return null;
  const lines = tip.text.split('\n');
  return (
    <div id="tooltip-overlay" role="tooltip" style={{ left: tip.x, top: tip.y }}>
      {lines.map((line, i) => (
        <div key={i} className={i === 0 ? 'tip-title' : 'tip-line'}>{line}</div>
      ))}
    </div>
  );
};
