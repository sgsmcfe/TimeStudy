import { useEffect, useRef, useState } from 'react';
import { useMedia, useStudy } from '../../state/StudyContext';
import { RATES } from '../../utils/mediaController';
import { timecode } from '../../engine/timeFormat';
import { SyntheticStage } from './SyntheticStage';
import { Icon } from '../Icons';

export function VideoPlayerPanel() {
  const { project, ui, store } = useStudy();
  const m = useMedia();
  const realVideos = project.videos.filter(v => !v.isLiveStopwatch);
  const video = realVideos.find(v => v.id === ui.activeVideoId) ?? realVideos[0];
  const url = video ? ui.videoUrls[video.id] : undefined;
  const vref = useRef<HTMLVideoElement>(null);
  const cmpRef = useRef<HTMLVideoElement>(null);
  const addRef = useRef<HTMLInputElement>(null);
  const relinkRef = useRef<HTMLInputElement>(null);
  const synthetic = !!video?.isSyntheticDemo;

  const [comparing, setComparing] = useState(false);
  const [compareVideoId, setCompareVideoId] = useState('');
  const [compareOffsetSec, setCompareOffsetSec] = useState(0);

  const otherVideos = realVideos.filter(v => v.id !== video?.id);
  const cmpVideo = comparing ? (otherVideos.find(v => v.id === compareVideoId) ?? otherVideos[0]) : undefined;
  const cmpUrl = cmpVideo ? ui.videoUrls[cmpVideo.id] : undefined;
  const cmpTime = Math.max(0, m.time + compareOffsetSec);

  useEffect(() => {
    if (url && !synthetic) store.media.attach(vref.current);
    else { store.media.attach(null); if (video) { store.media.setLive(false); store.media.setDuration(video.durationSec); } }
  }, [url, synthetic, video?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = cmpRef.current;
    if (!comparing || !el || !cmpUrl || cmpVideo?.isSyntheticDemo) return;
    if (Math.abs((el.currentTime || 0) - cmpTime) > 0.25) {
      try { el.currentTime = cmpTime; } catch { /* ignore */ }
    }
    el.playbackRate = m.rate;
    if (m.playing && el.paused) void el.play()?.catch(() => {});
    else if (!m.playing && !el.paused) el.pause();
  }, [comparing, cmpUrl, cmpVideo?.isSyntheticDemo, cmpTime, m.playing, m.rate]);

  const onAdd = (f: File | undefined) => {
    if (!f) return;
    store.media.attach(null);
    store.addVideo(f, 0);
  };
  const onRelink = (f: File | undefined) => { if (f && video) store.attachVideoFile(video.id, f); };

  return (
    <div className="p1-video" id="video-panel">
      <div className="stage" style={comparing && cmpVideo ? { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, padding: 6 } : undefined}>
        {!video ? (
          <div className="empty" style={{ color: 'var(--transport-text)' }}>
            <p>No video in this study yet.</p>
            <div className="row wrap" style={{ justifyContent: 'center' }}>
              <button className="btn primary" id="btn-add-video-empty" onClick={() => addRef.current?.click()}>＋ Add a video file</button>
              <button className="btn" id="btn-live-stopwatch-empty" onClick={() => store.startLiveStopwatch()}><Icon name="stopwatch" size={14} /> Open Live Stopwatch (No Video)</button>
            </div>
            <p className="small" style={{ color: 'var(--transport-muted)' }}>Videos stay on your computer — they are never uploaded.</p>
          </div>
        ) : synthetic ? (
          <SyntheticStage project={project} time={m.time} videoId={video.id} />
        ) : url ? (
          <video ref={vref} src={url} id="video-el" playsInline preload="auto" onClick={() => store.media.toggle()}
            onLoadedMetadata={e => store.setVideoDuration(video.id, e.currentTarget.duration)} />
        ) : (
          <div className="empty" style={{ color: 'var(--transport-text)' }} id="relink-prompt">
            <p>Video file <b>{video.fileName}</b> is not linked in this browser session.</p>
            <button className="btn primary" id="btn-relink" onClick={() => relinkRef.current?.click()}><Icon name="link" size={14} /> Relink Video</button>
            <p className="small" style={{ color: 'var(--transport-muted)' }}>All observations remain available without the video.</p>
          </div>
        )}

        {comparing && cmpVideo ? (
          <div id="compare-stage" style={{ position: 'relative', width: '100%', height: '100%', display: 'grid', placeItems: 'center', border: '1px solid var(--transport-border)', borderRadius: 4, overflow: 'hidden', background: 'var(--stage-bg)' }}>
            <span className="badge" style={{ position: 'absolute', top: 6, left: 6, zIndex: 2, background: 'rgba(22,21,18,.88)', color: 'var(--transport-text)', borderColor: 'var(--transport-border)' }}>
              Compare: {cmpVideo.name} ({timecode(cmpTime)})
            </span>
            {cmpVideo.isSyntheticDemo ? (
              <SyntheticStage project={project} time={cmpTime} videoId={cmpVideo.id} />
            ) : cmpUrl ? (
              <video ref={cmpRef} src={cmpUrl} muted playsInline style={{ maxWidth: '100%', maxHeight: '100%' }} />
            ) : (
              <span className="small" style={{ color: 'var(--transport-muted)', padding: 12, textAlign: 'center' }}>
                Relink "{cmpVideo.fileName}" to preview side-by-side.
              </span>
            )}
          </div>
        ) : null}
      </div>
      <div className="transport">
        <select aria-label="Active video" id="sel-video" value={video?.id ?? ''} onChange={e => store.setActive({ activeVideoId: e.target.value })}>
          {realVideos.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          {realVideos.length === 0 ? <option value="">(no video)</option> : null}
        </select>
        <button className="btn sm" id="btn-add-video" onClick={() => addRef.current?.click()} title="Add a video file">＋ Video</button>
        <button className="btn sm" id="btn-live-stopwatch" onClick={() => store.startLiveStopwatch()} title="Switch to Live Stopwatch mode (no video needed)"><Icon name="stopwatch" size={13} /> Live</button>
        {otherVideos.length > 0 ? (
          <button className={`btn sm ${comparing ? 'on' : ''}`} id="btn-compare-video" onClick={() => setComparing(c => !c)} title="Side-by-side synchronized comparison">
            ⧉ Compare
          </button>
        ) : null}
        {comparing && otherVideos.length > 0 ? (
          <>
            <select aria-label="Comparison video" value={cmpVideo?.id ?? ''} onChange={e => setCompareVideoId(e.target.value)}>
              {otherVideos.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
            <label className="row small" style={{ gap: 4 }}>Δt
              <input type="number" step="0.5" style={{ width: 58 }} aria-label="Comparison offset seconds" value={compareOffsetSec} onChange={e => setCompareOffsetSec(Number(e.target.value) || 0)} />s
            </label>
          </>
        ) : null}
        <span className="spacer" />
        <button className="btn sm mono" title="Back 5 s (Shift+←)" onClick={() => store.media.skip(-5)}>« 5s</button>
        <button className="btn sm" title="Previous frame (←)" onClick={() => store.media.step(-1)}>◀|</button>
        <button className="btn" id="btn-play" title="Play / Pause (Space)" onClick={() => store.media.toggle()} disabled={!video}>{m.playing ? '❚❚ Pause' : '▶ Play'}</button>
        <button className="btn sm" title="Next frame (→)" onClick={() => store.media.step(1)}>|▶</button>
        <button className="btn sm mono" title="Forward 5 s (Shift+→)" onClick={() => store.media.skip(5)}>5s »</button>
        <span className="mono" id="timecode">{timecode(m.time)} / {timecode(m.duration)}</span>
        <select aria-label="Playback speed" id="sel-rate" value={m.rate} onChange={e => store.media.setRate(Number(e.target.value))}>
          {RATES.map(r => <option key={r} value={r}>{r}×</option>)}
        </select>
        <span className="spacer" />
      </div>
      <input ref={addRef} type="file" accept="video/*" hidden data-testid="input-add-video" onChange={e => { onAdd(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={relinkRef} type="file" accept="video/*" hidden data-testid="input-relink" onChange={e => { onRelink(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}
