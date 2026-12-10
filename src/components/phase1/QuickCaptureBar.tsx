import { useEffect, useMemo, useRef, useState } from 'react';
import { useMedia, useStudy } from '../../state/StudyContext';
import { captureOps, isSmedOp, sortedOps } from '../../state/actions';
import { CAT_COLOR, Check } from '../common';
import { Icon } from '../Icons';

/**
 * Rapid capture strip for 20-30+ operations:
 * - Single-key Enter advances across ALL operations in scope 1..N..1 by default (optional loopOperatorOnly mode)
 * - Next-step dropdown allows overriding the next step cleanly
 * - S stops without chaining
 * - / opens the instant-search Quick-Jump palette for out-of-sequence ops
 */
export function QuickCaptureBar() {
  const { project, ui, store } = useStudy();
  const m = useMedia();
  const cur = store.getActiveOperatorCapture();
  const nextOp = store.getNextOpForActiveOperator();
  const curOp = cur ? project.operations.find(o => o.id === cur.operationId) : undefined;
  const activeOperator = project.operators.find(o => o.id === ui.activeOperatorId);
  const elapsed = cur ? Math.max(0, m.time - cur.startSec) : 0;

  const loopPool = useMemo(() => {
    const list = captureOps(project, ui.captureScope, ui.activeOperatorId, ui.loopOperatorOnly);
    const pool = ui.captureScope === 'smed' ? list : list.filter(o => o.scope === 'cyclic');
    return pool.length ? pool : list;
  }, [project, ui.captureScope, ui.activeOperatorId, ui.loopOperatorOnly]);
  const curIdx = curOp ? loopPool.findIndex(o => o.id === curOp.id) : -1;
  const nextIdx = nextOp ? loopPool.findIndex(o => o.id === nextOp.id) : -1;

  return (
    <div className="quick-bar" id="quick-capture-bar">
      <div className="row" style={{ gap: 6 }}>
        {cur && curOp ? (
          <span className="row small" id="active-step-pill" style={{ background: 'var(--muda-soft)', color: 'var(--muda-ink)', padding: '3px 9px', borderRadius: 'var(--radius-sm)' }}
            data-tip={`Recording: ${curOp.name} (${elapsed.toFixed(1)}s)`}>
            <span className="rec-dot" />
            {curIdx >= 0 ? <span className="badge mono">{curIdx + 1}/{loopPool.length}</span> : null}
            {isSmedOp(curOp) ? <span className="badge nnva">SMED</span> : null}
            <b className="qbar-step-name">{curOp.name}</b>
            <span className="mono">{elapsed.toFixed(1)}s</span>
          </span>
        ) : (
          <span className="small muted" id="active-step-pill" data-tip="Press Enter to start the stopwatch sequence">
            {activeOperator ? `${activeOperator.name}: ready` : 'Ready'}
          </span>
        )}
      </div>
      <button className="btn primary sm" id="btn-next-step" onClick={() => store.advanceOperatorStep()}
        data-tip={`Stop current step & start next: ${nextOp?.name ?? '—'} (Enter)`}>
        {cur ? '→ Next: ' : '▶ Start: '}
        <span className="qbar-step-name">{nextOp ? `${nextIdx >= 0 ? `${nextIdx + 1}. ` : ''}${nextOp.name}` : '—'}</span>
        <span className="kbd">Enter</span>
      </button>
      <select id="sel-next-step" aria-label="Next step override" value={ui.nextStepOverrideOpId ?? ''}
        style={{ maxWidth: 170 }}
        data-tip="Pick which step starts on next Enter (otherwise loops 1 → N → 1 automatically)"
        onChange={e => store.setUiFlag({ nextStepOverrideOpId: e.target.value || undefined })}>
        <option value="">Auto ({nextOp ? `${nextIdx >= 0 ? `${nextIdx + 1}. ` : ''}${nextOp.name}` : '—'})</option>
        {loopPool.map((op, i) => (
          <option key={op.id} value={op.id}>{i + 1}. {op.name}</option>
        ))}
      </select>
      <button className="btn sm" id="btn-stop-step" disabled={!cur} onClick={() => store.stopActiveOperatorCapture()} data-tip="Stop current step without chaining (S)">
        ■ Stop <span className="kbd">S</span>
      </button>
      <button className="btn sm" id="btn-jump-op" onClick={() => store.setUiFlag({ jumpOpen: true })} data-tip="Jump to any operation by name or code (/)">
        <Icon name="search" size={13} /> Jump to Op… <span className="kbd">/</span>
      </button>
      {ui.captureScope === 'smed' ? <span className="badge nnva">⚡ SMED Focus</span> : null}
      <span className="spacer" />
      <Check id="chk-loop-op-only" checked={ui.loopOperatorOnly} onChange={b => store.setUiFlag({ loopOperatorOnly: b })}
        label={`Loop ${activeOperator?.code ?? 'op'} only`} />
      <Check id="chk-filter-op" checked={ui.filterByOperator} onChange={b => store.setUiFlag({ filterByOperator: b })} label={`Filter timeline (${activeOperator?.code ?? 'op'})`} />
      {ui.jumpOpen ? <QuickJumpPalette /> : null}
    </div>
  );
}

export function QuickJumpPalette() {
  const { project, ui, store } = useStudy();
  const [query, setQuery] = useState('');
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const ops = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = sortedOps(project);
    if (!q) return all;
    return all.filter(o => {
      const st = project.stations.find(s => s.id === o.defaultStationId);
      const opr = project.operators.find(x => x.id === o.defaultOperatorId);
      return o.name.toLowerCase().includes(q) || o.code.toLowerCase().includes(q)
        || (st?.name.toLowerCase().includes(q) ?? false) || (st?.code.toLowerCase().includes(q) ?? false)
        || (opr?.name.toLowerCase().includes(q) ?? false);
    });
  }, [project, query]);

  const safeIdx = ops.length ? Math.min(idx, ops.length - 1) : 0;
  const pick = (opId: string) => {
    store.toggleCapture(opId);
    store.setUiFlag({ jumpOpen: false });
  };
  const createFromQuery = (startNow: boolean) => {
    if (!query.trim()) return;
    store.quickAddOperation(query.trim(), { startNow });
    store.setUiFlag({ jumpOpen: false });
  };

  return (
    <div className="jump-backdrop" id="jump-palette" role="dialog" aria-label="Jump to operation" onClick={() => store.setUiFlag({ jumpOpen: false })}>
      <div className="jump-box card" onClick={e => e.stopPropagation()}>
        <div className="row" style={{ padding: 10, borderBottom: '1px solid var(--border)' }}>
          <input ref={inputRef} id="jump-search" type="text" className="grow" placeholder={ui.captureScope === 'smed' ? 'Search or type a new SMED step…' : 'Search or type a new operation name…'}
            value={query} onChange={e => { setQuery(e.target.value); setIdx(0); }}
            onKeyDown={e => {
              if (e.key === 'Escape') { e.preventDefault(); store.setUiFlag({ jumpOpen: false }); }
              else if (e.key === 'ArrowDown') { e.preventDefault(); setIdx(i => Math.min(ops.length - 1, i + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx(i => Math.max(0, i - 1)); }
              else if (e.key === 'Enter') {
                e.preventDefault();
                if (ops[safeIdx]) pick(ops[safeIdx]!.id);
                else if (query.trim()) createFromQuery(true);
              }
            }} />
          <button className="btn sm ghost" onClick={() => store.setUiFlag({ jumpOpen: false })}>Esc</button>
        </div>
        <div className="jump-list">
          {ops.map((op, i) => {
            const st = project.stations.find(s => s.id === op.defaultStationId);
            const opr = project.operators.find(x => x.id === op.defaultOperatorId);
            const rec = !!ui.openCaptures[op.id];
            const isSmed = op.scope === 'off_cycle' && (op.frequencyConfig?.mode === 'per_changeover' || op.smedType !== undefined);
            return (
              <button key={op.id} type="button" className={`jump-item ${i === safeIdx ? 'sel' : ''}`} data-jump-op={op.id}
                onMouseEnter={() => setIdx(i)} onClick={() => pick(op.id)}>
                <span className="dot" style={{ background: CAT_COLOR[op.scope === 'off_cycle' ? 'OFFCYCLE' : op.category] }} />
                <span className="mono small faint">{op.code}</span>
                <span className="grow" style={{ textAlign: 'left' }}>{op.name}</span>
                {rec ? <span className="badge bad">REC</span> : null}
                {isSmed ? <span className="badge nnva">SMED</span> : op.scope === 'off_cycle' ? <span className="badge">OFF</span> : null}
                {st ? <span className="badge">{st.code}</span> : null}
                {opr ? <span className="small muted">{opr.code}</span> : null}
              </button>
            );
          })}
          {query.trim() ? (
            <div className="row wrap" style={{ padding: '6px 10px', borderTop: ops.length ? '1px solid var(--border)' : undefined, marginTop: ops.length ? 4 : 0 }}>
              <button type="button" className="btn sm primary" id="btn-jump-create-start" onClick={() => createFromQuery(true)}>▶ Create &amp; start "{query.trim()}"</button>
              <button type="button" className="btn sm" id="btn-jump-create-only" onClick={() => createFromQuery(false)}>＋ Add only</button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
