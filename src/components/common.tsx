import { useEffect, useRef, useState, type ReactNode } from 'react';
import { downloadSvgAsPng } from '../export/imageExport';
import { Icon } from './Icons';

export const CAT_COLOR: Record<string, string> = { VA: 'var(--va)', NNVA: 'var(--nnva)', MUDA: 'var(--muda)', MACHINE: 'var(--machine)', OFFCYCLE: 'var(--offcycle)' };
export const CAT_BAR_FG: Record<string, string> = { VA: 'var(--bar-fg-va)', NNVA: 'var(--bar-fg-nnva)', MUDA: 'var(--bar-fg-muda)', MACHINE: 'var(--bar-fg-machine)', OFFCYCLE: 'var(--bar-fg-offcycle)' };
export const CAT_LABEL: Record<string, string> = { VA: 'Value-Added', NNVA: 'Necessary NVA', MUDA: 'Muda (waste)', MACHINE: 'Machine', OFFCYCLE: 'Off-cycle' };

export function Kpi({ label, value, tone, sub, id }: { label: string; value: ReactNode; tone?: 'good' | 'warn' | 'bad'; sub?: ReactNode; id?: string }) {
  return (
    <div className={`kpi ${tone ?? ''}`} id={id}>
      <div className="l">{label}</div><div className="v">{value}</div>{sub ? <div className="small muted">{sub}</div> : null}
    </div>
  );
}

export function Card({ title, actions, children, id, flush }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; id?: string; flush?: boolean }) {
  return (
    <section className="card" id={id}>
      {title || actions ? <header><h3>{title}</h3><span className="spacer" />{actions}</header> : null}
      <div className={flush ? '' : 'body'}>{children}</div>
    </section>
  );
}

/** Wraps an SVG chart with a PNG export button. The SVG must be passed as children. */
export function ChartFrame({ name, children }: { name: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div className="chart-frame" ref={ref}>
      <div className="tools no-print">
        <button className="btn sm" title="Download PNG" aria-label={`Download ${name} as PNG`} onClick={() => {
          const svg = ref.current?.querySelector('svg'); if (svg) void downloadSvgAsPng(svg as SVGSVGElement, name);
        }}><Icon name="download" size={12} /> PNG</button>
      </div>
      {children}
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return <div className="legend">{items.map(i => <span key={i.label}><i style={{ background: i.color }} />{i.label}</span>)}</div>;
}

/** Number input that tolerates intermediate states (empty, "1.") while typing and only commits finite numbers. */
export function NumField({ value, onChange, min, max, step, label, id, width, int }: {
  value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number; label?: string; id?: string; width?: number; int?: boolean;
}) {
  const [txt, setTxt] = useState(String(Number.isFinite(value) ? value : 0));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setTxt(String(Number.isFinite(value) ? value : 0)); }, [value]);
  const input = (
    <input id={id} type="number" value={txt} min={min} max={max} step={step ?? (int ? 1 : 'any')} style={width ? { width } : undefined}
      onFocus={() => { focused.current = true; }}
      onBlur={() => { focused.current = false; setTxt(String(Number.isFinite(value) ? value : 0)); }}
      onChange={e => {
        setTxt(e.target.value);
        let n = Number(e.target.value);
        if (e.target.value.trim() === '' || !Number.isFinite(n)) return;
        if (int) n = Math.round(n);
        if (min !== undefined) n = Math.max(min, n);
        if (max !== undefined) n = Math.min(max, n);
        onChange(n);
      }} />
  );
  return label ? <label className="field">{label}{input}</label> : input;
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { v: T; l: ReactNode }[]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(o => <button key={o.v} type="button" className={o.v === value ? 'on' : ''} aria-pressed={o.v === value} onClick={() => onChange(o.v)}>{o.l}</button>)}
    </div>
  );
}

export function Check({ checked, onChange, label, id }: { checked: boolean; onChange: (b: boolean) => void; label: ReactNode; id?: string }) {
  return <label className="check"><input id={id} type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />{label}</label>;
}

export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;

export function pageTitle(title: string, sub?: string) {
  return <div className="page-head"><h2>{title}</h2>{sub ? <span className="muted small">{sub}</span> : null}</div>;
}
