import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FloatingPopup } from '../FloatingPopup';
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

  const popWinRef = useRef<Window | null>(null);
  const [popoutHost, setPopoutHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (ui.videoPopout !== 'window') {
      if (popWinRef.current && !popWinRef.current.closed) {
        try { popWinRef.current.close(); } catch { /* noop */ }
      }
      popWinRef.current = null;
      setPopoutHost(null);
      return;
    }

    let cancelled = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const mountIntoWindow = (win: Window) => {
      if (cancelled) { try { win.close(); } catch { /* noop */ } return; }
      popWinRef.current = win;
      win.document.title = `Video · ${video?.name ?? project.name}`;
      win.document.documentElement.dataset.theme = ui.prefs.theme;

      const head = win.document.head;
      document.querySelectorAll('style, link[rel="stylesheet"]').forEach(node => {
        head.appendChild(node.cloneNode(true));
      });
      win.document.body.style.margin = '0';
      win.document.body.style.height = '100vh';
      win.document.body.style.display = 'flex';
      win.document.body.style.flexDirection = 'column';
      win.document.body.style.overflow = 'hidden';

      const container = win.document.createElement('div');
      container.id = 'video-popout-root';
      container.style.flex = '1';
      container.style.display = 'flex';
      container.style.flexDirection = 'column';
      container.style.minHeight = '0';
      win.document.body.innerHTML = '';
      win.document.body.appendChild(container);
      setPopoutHost(container);

      const handleBeforeUnload = () => {
        popWinRef.current = null;
        setPopoutHost(null);
        store.setUiFlag({ videoPopout: 'docked' });
      };
      win.addEventListener('beforeunload', handleBeforeUnload);
      pollTimer = setInterval(() => {
        if (win.closed) {
          if (pollTimer) clearInterval(pollTimer);
          handleBeforeUnload();
        }
      }, 450);
    };

    const openWindow = async () => {
      try {
        const dpi = (window as unknown as { documentPictureInPicture?: { requestWindow: (o?: { width?: number; height?: number }) => Promise<Window> } }).documentPictureInPicture;
        if (dpi?.requestWindow) {
          const w = await dpi.requestWindow({ width: 780, height: 480 });
          mountIntoWindow(w);
          return;
        }
      } catch { /* fallback to window.open */ }

      const w = typeof window.open === 'function'
        ? window.open('', 'TimeStudyVideoWindow', 'popup=yes,width=780,height=480,resizable=yes')
        : null;
      if (w) {
        mountIntoWindow(w);
      } else {
        store.toast('Popup window blocked by browser — opened floating popup instead');
        store.setUiFlag({ videoPopout: 'floating' });
      }
    };

    void openWindow();
    return () => {
      cancelled = true;
      if (pollTimer) clearInterval(pollTimer);
      if (popWinRef.current && !popWinRef.current.closed) {
        try { popWinRef.current.close(); } catch { /* noop */ }
      }
      popWinRef.current = null;
      setPopoutHost(null);
    };
  }, [ui.videoPopout]); // eslint-disable-line react-hooks/exhaustive-deps

  const curCap = store.getActiveOperatorCapture();
  const curCapOp = curCap ? project.operations.find(o => o.id === curCap.operationId) : undefined;
  const detached = ui.videoPopout !== 'docked';

  const stageAndTransport = (inPopout: boolean) => (
    <div className="p1-video" id={inPopout ? 'video-panel-detached' : 'video-panel'} style={inPopout ? { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } : undefined}>
      <div className="stage" style={comparing && cmpVideo ? { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, padding: 6, ...(inPopout ? { flex: 1, minHeight: 220 } : {}) } : (inPopout ? { flex: 1, minHeight: 220 } : undefined)}>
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
      <div className="transport" style={{ flexWrap: 'wrap' }}>
        <select aria-label="Active video" id="sel-video" value={video?.id ?? ''} onChange={e => store.setActive({ activeVideoId: e.target.value })} data-tip="Switch active video">
          {realVideos.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          {realVideos.length === 0 ? <option value="">(no video)</option> : null}
        </select>
        <button className="btn sm" id="btn-add-video" onClick={() => addRef.current?.click()} data-tip="Add a video file">＋ Video</button>
        <button className="btn sm" id="btn-live-stopwatch" onClick={() => store.startLiveStopwatch()} data-tip="Switch to Live Stopwatch mode (no video needed)"><Icon name="stopwatch" size={13} /> Live</button>
        {otherVideos.length > 0 ? (
          <button className={`btn sm ${comparing ? 'on' : ''}`} id="btn-compare-video" onClick={() => setComparing(c => !c)} data-tip="Side-by-side synchronized comparison">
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
        <button className="btn sm mono" data-tip="Back 5 s (Shift+←)" onClick={() => store.media.skip(-5)}>« 5s</button>
        <button className="btn sm" data-tip="Previous frame (←)" onClick={() => store.media.step(-1)}>◀|</button>
        <button className="btn" id="btn-play" data-tip="Play / Pause (Space)" onClick={() => store.media.toggle()} disabled={!video}>{m.playing ? '❚❚ Pause' : '▶ Play'}</button>
        <button className="btn sm" data-tip="Next frame (→)" onClick={() => store.media.step(1)}>|▶</button>
        <button className="btn sm mono" data-tip="Forward 5 s (Shift+→)" onClick={() => store.media.skip(5)}>5s »</button>
        <span className="mono" id="timecode">{timecode(m.time)} / {timecode(m.duration)}</span>
        <select aria-label="Playback speed" id="sel-rate" value={m.rate} onChange={e => store.media.setRate(Number(e.target.value))} data-tip="Playback speed">
          {RATES.map(r => <option key={r} value={r}>{r}×</option>)}
        </select>
        {inPopout ? (
          <>
            <button type="button" className="btn sm primary" onClick={() => store.advanceOperatorStep()} data-tip="Record next step (Enter)">
              {curCapOp ? `⏭ ${curCapOp.code || curCapOp.name.slice(0, 12)}` : '▶ Start (Enter)'}
            </button>
            <button type="button" className="btn sm" disabled={!curCap} onClick={() => store.stopActiveOperatorCapture()} data-tip="Stop current step (S)">■ Stop</button>
            <button type="button" className="btn sm" id="btn-dock-video" onClick={() => store.setUiFlag({ videoPopout: 'docked' })} data-tip="Return video back into the main study layout">↙ Dock</button>
          </>
        ) : (
          <>
            <button type="button" className="btn sm" id="btn-float-video" onClick={() => store.setUiFlag({ videoPopout: 'floating' })} data-tip="Move video into a floating draggable popup inside the workspace">▣ Float</button>
            <button type="button" className="btn sm" id="btn-detach-video" onClick={() => store.setUiFlag({ videoPopout: 'window' })} data-tip="Open video in a separate 2nd window (great for dual monitors)">🗗 Detach</button>
          </>
        )}
      </div>
    </div>
  );

  return (
    <>
      {!detached ? stageAndTransport(false) : (
        <div className="p1-detached-bar" id="video-panel">
          <span className="row" style={{ gap: 6 }}>
            <span className="badge good">{ui.videoPopout === 'window' ? '🗗 2nd Window' : '▣ Floating Video'}</span>
            <b>{video?.name ?? 'Video'}</b>
            <span className="mono faint">{timecode(m.time)} / {timecode(m.duration)}</span>
          </span>
          <span className="row" style={{ gap: 6 }}>
            <button type="button" className="btn sm" onClick={() => store.media.toggle()} disabled={!video}>{m.playing ? '❚❚ Pause' : '▶ Play'}</button>
            {ui.videoPopout !== 'floating' ? (
              <button type="button" className="btn sm" id="btn-float-video" onClick={() => store.setUiFlag({ videoPopout: 'floating' })} data-tip="Switch to in-page floating popup">▣ Float</button>
            ) : (
              <button type="button" className="btn sm" id="btn-detach-video" onClick={() => store.setUiFlag({ videoPopout: 'window' })} data-tip="Move into separate browser window">🗗 2nd Window</button>
            )}
            <button type="button" className="btn sm primary" id="btn-dock-video" onClick={() => store.setUiFlag({ videoPopout: 'docked' })} data-tip="Dock video back into main layout">↙ Dock Video</button>
          </span>
        </div>
      )}

      {ui.videoPopout === 'floating' && createPortal(
        <FloatingPopup
          id="video-float-popup"
          title={`🎬 ${video?.name ?? 'Video Player'}`}
          onClose={() => store.setUiFlag({ videoPopout: 'docked' })}
          defaultPos={{ x: 48, y: 84 }}
          defaultSize={{ w: 620, h: 420 }}
          minSize={{ w: 380, h: 280 }}
        >
          {stageAndTransport(true)}
        </FloatingPopup>,
        document.body,
      )}

      {ui.videoPopout === 'window' && popoutHost ? createPortal(stageAndTransport(true), popoutHost) : null}

      <input ref={addRef} type="file" accept="video/*" hidden data-testid="input-add-video" onChange={e => { onAdd(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={relinkRef} type="file" accept="video/*" hidden data-testid="input-relink" onChange={e => { onRelink(e.target.files?.[0]); e.target.value = ''; }} />
    </>
  );
}
