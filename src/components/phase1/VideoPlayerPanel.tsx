import { useEffect, useRef } from 'react';
import { useMedia, useStudy } from '../../state/StudyContext';
import { RATES } from '../../utils/mediaController';
import { timecode } from '../../engine/timeFormat';
import { SyntheticStage } from './SyntheticStage';

export function VideoPlayerPanel() {
  const { project, ui, store } = useStudy();
  const m = useMedia();
  const video = project.videos.find(v => v.id === ui.activeVideoId);
  const url = video ? ui.videoUrls[video.id] : undefined;
  const vref = useRef<HTMLVideoElement>(null);
  const addRef = useRef<HTMLInputElement>(null);
  const relinkRef = useRef<HTMLInputElement>(null);
  const synthetic = !!video?.isSyntheticDemo;

  useEffect(() => {
    if (url && !synthetic) store.media.attach(vref.current);
    else { store.media.attach(null); if (video) store.media.setDuration(video.durationSec); }
  }, [url, synthetic, video?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const onAdd = (f: File | undefined) => {
    if (!f) return;
    store.media.attach(null);
    store.addVideo(f, 0);
  };
  const onRelink = (f: File | undefined) => { if (f && video) store.attachVideoFile(video.id, f); };

  return (
    <div className="p1-video" id="video-panel">
      <div className="stage">
        {!video ? (
          <div className="empty" style={{ color: '#cbd5e1' }}>
            <p>No video in this study yet.</p>
            <button className="btn primary" id="btn-add-video-empty" onClick={() => addRef.current?.click()}>＋ Add a video file</button>
            <p className="small">Videos stay on your computer — they are never uploaded.</p>
          </div>
        ) : synthetic ? (
          <SyntheticStage project={project} time={m.time} videoId={video.id} />
        ) : url ? (
          <video ref={vref} src={url} id="video-el" playsInline preload="auto" onClick={() => store.media.toggle()}
            onLoadedMetadata={e => store.setVideoDuration(video.id, e.currentTarget.duration)} />
        ) : (
          <div className="empty" style={{ color: '#cbd5e1' }} id="relink-prompt">
            <p>Video file <b>{video.fileName}</b> is not linked in this browser session.</p>
            <button className="btn primary" id="btn-relink" onClick={() => relinkRef.current?.click()}>🔗 Relink Video</button>
            <p className="small">All observations remain available without the video.</p>
          </div>
        )}
      </div>
      <div className="transport">
        <select aria-label="Active video" id="sel-video" value={ui.activeVideoId} onChange={e => store.setActive({ activeVideoId: e.target.value })}>
          {project.videos.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          {project.videos.length === 0 ? <option value="">(no video)</option> : null}
        </select>
        <button className="btn sm" id="btn-add-video" onClick={() => addRef.current?.click()} title="Add a video file">＋ Video</button>
        <span className="spacer" />
        <button className="btn sm" title="Back 5 s (Shift+←)" onClick={() => store.media.skip(-5)}>⏪</button>
        <button className="btn sm" title="Previous frame (←)" onClick={() => store.media.step(-1)}>◀|</button>
        <button className="btn" id="btn-play" title="Play / Pause (Space)" onClick={() => store.media.toggle()} disabled={!video}>{m.playing ? '❚❚ Pause' : '▶ Play'}</button>
        <button className="btn sm" title="Next frame (→)" onClick={() => store.media.step(1)}>|▶</button>
        <button className="btn sm" title="Forward 5 s (Shift+→)" onClick={() => store.media.skip(5)}>⏩</button>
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
