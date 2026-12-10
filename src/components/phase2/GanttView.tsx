import { useEffect, useMemo, useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import { useAnalysis, useFmt } from './shared';
import { Card, ChartFrame, Check, Kpi, Legend, Seg, pageTitle, CAT_COLOR, NumField } from '../common';
import { Icon } from '../Icons';
import { GanttChart, type GLane } from './charts';
import { observedGantt, standardGantt, type GanttGroup } from '../../engine/gantt';

export function GanttView() {
  const { project, ui, store } = useStudy();
  const a = useAnalysis(); const fmt = useFmt();
  const [group, setGroup] = useState<GanttGroup>('operator');
  const [swGroup, setSwGroup] = useState<'operator' | 'station'>('operator');
  const [selectedVideoId, setVideoId] = useState(ui.activeVideoId || project.videos[0]?.id || '');
  const [showEmpty, setShowEmpty] = useState(true);
  useEffect(() => {
    if (selectedVideoId !== '__all' && ui.activeVideoId && project.videos.some(v => v.id === ui.activeVideoId)) {
      setVideoId(ui.activeVideoId);
    }
  }, [ui.activeVideoId, project.videos, selectedVideoId]);
  const videoId = selectedVideoId === '__all' || project.videos.some(v => v.id === selectedVideoId)
    ? selectedVideoId
    : (ui.activeVideoId || project.videos[0]?.id || '');
  const [win, setWin] = useState<{ from: number; len: number }>({ from: 0, len: 120 });
  const opName = (id: string) => project.operations.find(o => o.id === id)?.name ?? id;
  const opColor = (id: string) => project.operators.find(o => o.id === id)?.color ?? '#64748b';

  const sim = project.kaizen.active;
  const obsLanes = useMemo(() => observedGantt(project, { videoId, group, includeEmpty: showEmpty }), [project, videoId, group, showEmpty]);
  const sw = useMemo(() => standardGantt(project, swGroup, a, { future: sim }), [project, swGroup, a, sim]);
  const maxT = Math.max(10, ...obsLanes.map(l => l.spanEnd));
  const from = Math.min(win.from, Math.max(0, maxT - 5)); const to = Math.min(maxT, from + Math.max(5, win.len));
  const lanesA: GLane[] = obsLanes.map(l => {
    const util = l.spanEnd > l.spanStart ? (l.busySec / (l.spanEnd - l.spanStart)) * 100 : 0;
    return {
      key: l.key, label: l.label, rows: l.rows, suffix: l.untimed ? '0 obs (untimed)' : `${util.toFixed(0)}% busy`,
      bars: l.items.map(i => ({
        id: i.id, start: i.start, end: i.end, row: i.row,
        label: `${opName(i.operationId)}${i.masked ? ' (masked once)' : ''}`,
        dashed: i.machine || i.masked,
        color: group === 'station' ? opColor(i.operatorId) : CAT_COLOR[i.scope === 'off_cycle' ? 'OFFCYCLE' : i.category] ?? '#888',
        onClick: () => {
          const obs = project.observations.find(o => o.id === i.id);
          const vId = obs?.videoId ?? (videoId === '__all' ? project.videos[0]?.id ?? '' : videoId);
          store.setPip({ videoId: vId, startSec: obs?.startSec ?? i.start, endSec: obs?.endSec ?? i.end, obsId: i.id });
        },
      })),
    };
  });
  const lanesB: GLane[] = sw.lanes.map(l => ({
    key: l.key, label: l.label, suffix: fmt(l.totalSec + l.offCycleSec),
    bars: [
      ...l.items.flatMap(i => {
        const list: GLane['bars'] = [];
        if (i.waitSec && i.waitSec > 0) {
          list.push({
            start: i.start - i.waitSec, end: i.start,
            label: `Wait for ${i.waitForOpId ? opName(i.waitForOpId) : 'predecessor'} (${fmt(i.waitSec)})`,
            color: 'var(--nnva)', dashed: true,
          });
        }
        list.push({
          start: i.start, end: i.end,
          label: `${opName(i.operationId)}${i.labelSuffix ? ` (${i.labelSuffix})` : i.masked ? ' (masked)' : ''}${i.shared ? ' ⇄' : ''}${i.decoupledByBuffer ? ` [WIP: ${i.decoupledByBuffer}]` : ''}`,
          color: CAT_COLOR[i.category] ?? '#888', dashed: i.machine || i.masked,
        });
        return list;
      }),
      ...(l.offCycleSec > 0 ? [{ start: l.totalSec, end: l.totalSec + l.offCycleSec, label: 'Off-cycle (amortized)', color: CAT_COLOR.OFFCYCLE! }] : []),
    ],
  }));
  const swMax = Math.max(sw.taktSec, ...sw.lanes.map(l => l.totalSec + l.offCycleSec), 1) * 1.08;
  const over = sw.lanes.filter(l => sw.taktSec > 0 && l.totalSec + l.offCycleSec > sw.taktSec).length;
  return (
    <div id="view-gantt">
      {pageTitle('Gantt & Standard Work Combination Table', 'Observed real-time sequence (A) and standard cycle built from LRT with PERT precedence blocking (B)')}
      <div className="kpis">
        <Kpi label="Takt" value={fmt(sw.taktSec)} />
        <Kpi label={sim ? 'Longest cycle (Simulation)' : 'Longest standard cycle'} value={fmt(sw.maxSec)} tone={sw.maxSec > sw.taktSec && sw.taktSec > 0 ? 'bad' : 'good'} />
        <Kpi label="Lanes over takt" value={over} tone={over ? 'bad' : 'good'} />
        <Kpi id="kpi-gantt-wait" label="PERT blocking wait" value={fmt(sw.totalWaitSec)} tone={sw.totalWaitSec > 0 ? 'warn' : 'good'} sub={sw.decoupledEdges.length ? `${sw.decoupledEdges.length} link(s) decoupled by buffer` : 'No wait'} />
      </div>
      <Card title="A · Observed Gantt (Video / Live timestamp)" actions={<div className="row wrap">
        <select id="sel-gantt-video" aria-label="Video or Live session" value={videoId} onChange={e => { setVideoId(e.target.value); if (e.target.value !== '__all') store.setActive({ activeVideoId: e.target.value }); }}>
          <option value="__all">📚 All videos &amp; sessions ({project.videos.length})</option>
          {project.videos.map(v => <option key={v.id} value={v.id}>{v.isLiveStopwatch ? `⏱ ${v.name}` : `🎬 ${v.name}`}</option>)}
        </select>
        <Seg label="Gantt grouping" value={group} onChange={setGroup} options={[{ v: 'operator', l: 'Operator' }, { v: 'station', l: 'Station' }, { v: 'operation', l: 'All Operations' }, { v: 'combined', l: 'Operator@Station' }]} />
        <Check id="chk-gantt-empty" checked={showEmpty} onChange={setShowEmpty} label="Show untimed" />
        <NumField label="From (s)" min={0} value={win.from} onChange={v => setWin({ ...win, from: v })} width={70} />
        <NumField label="Window (s)" min={5} value={win.len} onChange={v => setWin({ ...win, len: v })} width={70} />
        <button className="btn sm" onClick={() => setWin({ from: 0, len: maxT })}>Full</button>
      </div>}>
        <ChartFrame name="observed-gantt"><GanttChart id="chart-gantt-observed" lanes={lanesA} from={from} to={to} fmt={fmt} onMoveBar={(id, ns) => store.moveObs(id, ns)} /></ChartFrame>
        <Legend items={[{ label: 'VA', color: CAT_COLOR.VA! }, { label: 'NNVA', color: CAT_COLOR.NNVA! }, { label: 'Muda', color: CAT_COLOR.MUDA! }, { label: 'Machine / Masked (dashed)', color: CAT_COLOR.MACHINE! }, { label: 'Off-cycle', color: CAT_COLOR.OFFCYCLE! }]} />
        <p className="small faint">Tip: drag any bar horizontally to reposition it in time (Ctrl+Z to undo), or click a bar to replay its clip and tag a Muda.</p>
      </Card>
      <div style={{ height: 14 }} />
      <Card title={sim ? 'B · Standard cycle (SWCT — Simulation) vs takt' : 'B · Standard cycle (SWCT) vs takt'} actions={<div className="row wrap">
        <Seg label="SWCT grouping" value={swGroup} onChange={setSwGroup} options={[{ v: 'operator', l: 'Operator' }, { v: 'station', l: 'Station' }]} />
        <button className="btn sm" onClick={() => store.setView('pert')}><Icon name="pert" size={13} /> Edit PERT links</button>
        {over > 0 || sw.totalWaitSec > 0 ? <button className="btn sm" onClick={() => {
          const val = Math.max(0.5, +Math.max(sw.maxSec - sw.taktSec, sw.totalWaitSec).toFixed(1));
          store.addPdcaAction({
            title: over > 0 ? `Balance ${over} SWCT lane(s) over takt` : `Eliminate PERT blocking wait (${fmt(sw.totalWaitSec)})`,
            source: 'gantt',
            reductionMode: 'sec',
            reductionValue: val,
            simLink: { kind: 'op_reduction', meta: `SWCT -${val}s` },
          });
        }}>+ PDCA</button> : null}
      </div>}>
        <ChartFrame name="standard-work-gantt"><GanttChart id="chart-gantt-swct" lanes={lanesB} from={0} to={swMax} fmt={fmt} refLine={sw.taktSec} refLabel={`Takt ${fmt(sw.taktSec)}`} /></ChartFrame>
        <p className="small faint">Machine time &amp; masked manual ops run in parallel (dashed). PERT predecessors block downstream ops (ochre Wait) unless decoupled by a WIP buffer.</p>
      </Card>
    </div>
  );
}
