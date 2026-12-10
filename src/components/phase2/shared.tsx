import { useEffect, useMemo, useRef, useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import { analyze, getDeclaredMudaPresets, type Analysis } from '../../engine/statistics';
import type { Project } from '../../types/domain';
import { formatTime, timecode } from '../../engine/timeFormat';
import { SyntheticStage } from '../phase1/SyntheticStage';
import { Icon } from '../Icons';

const cache = new WeakMap<Project, Analysis>();
export function getAnalysis(p: Project): Analysis {
  let a = cache.get(p); if (!a) { a = analyze(p); cache.set(p, a); } return a;
}
export function useAnalysis(): Analysis {
  const { project } = useStudy();
  return useMemo(() => getAnalysis(project), [project]);
}
export function useFmt() {
  const { project } = useStudy();
  return (s: number, d = 1) => formatTime(s, project.timeUnit, d);
}
export const unitLabel = (u: Project['timeUnit']) => (u === 'cmin' ? 'cmin' : u === 'tmu' ? 'TMU' : u === 'mmss' ? 'mm:ss' : 's');

/** Floating Picture-in-Picture clip player with quick Muda tagging. */
export function PipVideoModal() {
  const { project, ui, store } = useStudy();
  const pip = ui.pip;
  const [t, setT] = useState(0);
  const vref = useRef<HTMLVideoElement>(null);
  const video = pip ? project.videos.find(v => v.id === pip.videoId) : undefined;
  const url = video ? ui.videoUrls[video.id] : undefined;
  const start = pip ? Math.max(0, pip.startSec - 1) : 0; const end = pip ? pip.endSec + 1 : 0;

  useEffect(() => {
    if (!pip) return;
    setT(start);
    if (video?.isSyntheticDemo || !url) {
      const id = setInterval(() => setT(x => (x + 0.1 > end ? start : x + 0.1)), 100);
      return () => clearInterval(id);
    }
    const v = vref.current; if (!v) return;
    const onTime = () => { if (v.currentTime >= end) v.currentTime = start; setT(v.currentTime); };
    const onMeta = () => { v.currentTime = start; void v.play().catch(() => {}); };
    v.addEventListener('timeupdate', onTime); v.addEventListener('loadedmetadata', onMeta);
    if (v.readyState >= 1) onMeta();
    return () => { v.removeEventListener('timeupdate', onTime); v.removeEventListener('loadedmetadata', onMeta); };
  }, [pip, url, video?.isSyntheticDemo, start, end]);

  const declaredMudas = useMemo(() => getDeclaredMudaPresets(project), [project]);
  if (!pip) return null;
  const obs = pip.obsId ? project.observations.find(o => o.id === pip.obsId) : undefined;
  const op = obs ? project.operations.find(o => o.id === obs.operationId) : undefined;
  return (
    <div className="pip" id="pip-modal" role="dialog" aria-label="Video clip">
      <header>
        <b className="grow small">{op?.name ?? 'Clip'} · {timecode(pip.startSec)} → {timecode(pip.endSec)}</b>
        <button className="btn sm" title={video?.isLiveStopwatch ? 'Open in Live Stopwatch' : 'Open in Video Timing'} onClick={() => {
          store.setActive({ activeVideoId: pip.videoId });
          store.setView(video?.isLiveStopwatch ? 'live' : 'phase1');
          if (!video?.isLiveStopwatch) store.media.seek(pip.startSec);
          if (pip.obsId) store.setUiFlag({ selectedObsId: pip.obsId });
          store.setPip(null);
        }}>{video?.isLiveStopwatch ? 'Open in Live' : 'Open in timeline'}</button>
        <button className="btn sm" id="pip-close" aria-label="Close clip" onClick={() => store.setPip(null)}>✕</button>
      </header>
      <div style={{ background: 'var(--stage-bg)', aspectRatio: '16/9', display: 'grid', placeItems: 'center' }}>
        {!video ? <span style={{ color: 'var(--transport-muted)' }}>Video removed</span>
          : video.isLiveStopwatch ? (
            <div style={{ color: 'var(--transport-text)', padding: 16, textAlign: 'center', display: 'grid', gap: 6 }}>
              <span className="badge" style={{ justifySelf: 'center', background: 'var(--transport-surface)', color: 'var(--transport-text)', borderColor: 'var(--transport-border)' }}><Icon name="stopwatch" size={12} /> Live Stopwatch Observation</span>
              <b style={{ fontSize: 14 }}>{video.name}</b>
              <span className="small" style={{ color: 'var(--transport-muted)' }}>
                {op?.name ?? 'Operation'} · {(pip.endSec - pip.startSec).toFixed(1)} s ({timecode(pip.startSec)} → {timecode(pip.endSec)})
              </span>
              <span className="small" style={{ color: 'var(--transport-text)', opacity: .8 }}>Captured in standalone Live Mode (no video file required).</span>
            </div>
          )
          : video.isSyntheticDemo ? <SyntheticStage project={project} time={t} videoId={video.id} />
            : url ? <video ref={vref} src={url} muted playsInline style={{ width: '100%', height: '100%' }} />
              : <span style={{ color: '#ccc', padding: 12, textAlign: 'center' }}>Video file not linked — relink it in Video Timing to watch the clip.</span>}
      </div>
      {obs ? (
        <div style={{ padding: 8 }} className="col">
          <span className="small muted">Quick Muda tag ({(obs.endSec - obs.startSec).toFixed(1)} s)</span>
          <div className="row wrap" id="pip-muda">
            {project.mudaTags.map(m => <button key={m.id} className={`chip ${obs.mudaTagIds.includes(m.id) ? 'on' : ''}`} onClick={() => store.toggleMuda(obs.id, m.id)}><span className="dot" style={{ background: m.color }} />{m.name}</button>)}
          </div>
          {declaredMudas.length ? (
            <div className="col" style={{ gap: 4 }}>
              <span className="small faint">♻ Reuse declared Muda (this study):</span>
              <div className="row wrap" style={{ gap: 4 }}>
                {declaredMudas.slice(0, 6).map(pr => (
                  <button key={pr.key} type="button" className="muda-chip" style={{ minHeight: 24 }}
                    data-tip={pr.note ? `${pr.tagName}: ${pr.note}` : pr.tagName}
                    onClick={() => store.applyDeclaredMuda([obs.id], pr)}>
                    <span className="dot" style={{ background: pr.color }} />
                    <span>{pr.tagName}{pr.note ? ` · ${pr.note.slice(0, 20)}` : ''}</span>
                    {pr.durationSec ? <span className="mono">{pr.durationSec}s</span> : null}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {obs.mudaTagIds.length ? (
            <div className="col" style={{ gap: 4 }}>
              {obs.mudaTagIds.map(mid => {
                const tag = project.mudaTags.find(x => x.id === mid);
                const dur = Math.max(0, obs.endSec - obs.startSec);
                return (
                  <div key={mid} className="row small">
                    <span className="dot" style={{ background: tag?.color ?? 'var(--muda)' }} />
                    <span className="grow">{tag?.name ?? mid}</span>
                    <input type="number" min={0} max={+dur.toFixed(2)} step="0.1" style={{ width: 68 }} placeholder="auto"
                      aria-label={`PiP Muda duration ${tag?.name ?? mid}`}
                      value={obs.mudaDurations?.[mid] ?? ''}
                      onChange={e => store.setMudaDuration(obs.id, mid, e.target.value === '' ? undefined : Number(e.target.value))} />
                    <span className="muted">s</span>
                  </div>
                );
              })}
            </div>
          ) : null}
          <input type="text" placeholder="Kaizen note" value={obs.kaizenNote} onChange={e => store.editObs(obs.id, { kaizenNote: e.target.value })} />
        </div>
      ) : null}
    </div>
  );
}
