import { useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import { Card, Kpi, NumField, Seg, pageTitle } from '../common';
import { LayoutCanvas } from '../shared/LayoutCanvas';
import { cellMeters } from '../../engine/spaghetti';
import { addLocation, addStation, deleteBlock, touch, upsertBlock } from '../../state/actions';
import { uid } from '../../data/defaults';
import type { AccessSide, LayoutBlock } from '../../types/domain';

export function LayoutEditorView() {
  const { project, store } = useStudy();
  const L = project.layout;
  const [sel, setSel] = useState<string | null>(null);
  const [newStationName, setNewStationName] = useState('');
  const [newLocName, setNewLocName] = useState('');

  const cm = cellMeters(L);
  const unit = L.unitSystem === 'metric_25cm' ? 'm' : 'ft';
  const conv = (m: number) => (L.unitSystem === 'metric_25cm' ? m : m / 0.3048);
  const roomW = conv(L.gridCols * cm);
  const roomH = conv(L.gridRows * cm);

  const placed = new Set(L.blocks.map(b => `${b.type}:${b.refId}`));
  const unplacedStations = project.stations.filter(s => !placed.has(`station:${s.id}`));
  const unplacedLocations = project.locations.filter(l => !placed.has(`location:${l.id}`));
  const obstacleCount = L.blocks.filter(b => b.type === 'obstacle').length;
  const selected = L.blocks.find(b => b.id === sel);

  const addBlock = (type: LayoutBlock['type'], refId?: string, label = 'Obstacle', color = '#64748b') => {
    const idx = L.blocks.length;
    const x = 2 + (idx * 5) % Math.max(1, L.gridCols - 8);
    const y = 2 + Math.floor((idx * 5) / Math.max(1, L.gridCols - 8)) * 5 % Math.max(1, L.gridRows - 6);
    const b: LayoutBlock = {
      id: uid('blk'),
      type,
      refId,
      label,
      x,
      y,
      width: type === 'obstacle' ? 8 : 6,
      height: type === 'obstacle' ? 2 : 4,
      accessSide: 'bottom',
      color,
    };
    store.commit(p => upsertBlock(p, b));
    setSel(b.id);
  };

  const quickStation = () => {
    const nm = newStationName.trim();
    if (!nm) return;
    let stId = '';
    let stColor = '#0ea5e9';
    store.commit(p => {
      const r = addStation(p, nm);
      stId = r.item.id;
      stColor = r.item.color;
      return r.project;
    });
    setNewStationName('');
    if (stId) addBlock('station', stId, nm, stColor);
  };

  const quickLocation = () => {
    const nm = newLocName.trim();
    if (!nm) return;
    let locId = '';
    let locColor = '#7c3aed';
    store.commit(p => {
      const r = addLocation(p, nm, 'rack', false);
      locId = r.item.id;
      locColor = r.item.color;
      return r.project;
    });
    setNewLocName('');
    if (locId) addBlock('location', locId, nm, locColor);
  };

  const autoArrangeMissing = () => {
    const toPlace: LayoutBlock[] = [];
    let offset = L.blocks.length;
    for (const s of unplacedStations) {
      const col = offset % 3;
      const row = Math.floor(offset / 3);
      toPlace.push({
        id: uid('blk'), type: 'station', refId: s.id, label: s.name,
        x: 2 + col * 8, y: 2 + row * 6, width: 6, height: 4, accessSide: 'bottom', color: s.color,
      });
      offset++;
    }
    for (const l of unplacedLocations) {
      const col = offset % 3;
      const row = Math.floor(offset / 3);
      toPlace.push({
        id: uid('blk'), type: 'location', refId: l.id, label: l.name,
        x: 2 + col * 8, y: 2 + row * 6, width: 5, height: 3, accessSide: 'bottom', color: l.color,
      });
      offset++;
    }
    if (!toPlace.length) { store.toast('All stations and locations are already placed'); return; }
    store.commit(p => toPlace.reduce((acc, b) => upsertBlock(acc, b), p));
    store.toast(`Placed ${toPlace.length} missing block(s) on the floorplan`);
  };

  return (
    <div id="view-layout">
      {pageTitle(
        'Shopfloor Layout & Physical Grid',
        'Define stations, material racks, access sides, obstacles, and floorplan scale in Measure before running timing & Spaghetti analysis',
      )}
      <div className="kpis">
        <Kpi label="Floor dimensions" value={`${roomW.toFixed(1)} × ${roomH.toFixed(1)} ${unit}`} sub={`${L.gridCols} × ${L.gridRows} cells (${cm} m/cell)`} />
        <Kpi label="Stations placed" value={`${project.stations.length - unplacedStations.length} / ${project.stations.length}`} tone={unplacedStations.length ? 'warn' : 'good'} sub={unplacedStations.length ? `${unplacedStations.length} unplaced` : 'All mapped'} />
        <Kpi label="Locations placed" value={`${project.locations.length - unplacedLocations.length} / ${project.locations.length}`} tone={unplacedLocations.length ? 'warn' : 'good'} sub={unplacedLocations.length ? `${unplacedLocations.length} unplaced` : 'All mapped'} />
        <Kpi label="Obstacles / aisles" value={obstacleCount} sub="Walls, conveyors, monuments" />
      </div>

      <Card
        title="Floorplan Palette & Grid Calibration"
        id="layout-editor"
        actions={
          <div className="row wrap">
            {unplacedStations.length + unplacedLocations.length > 0 ? (
              <button type="button" className="btn sm" id="btn-layout-auto" onClick={autoArrangeMissing}>
                ⚡ Place all missing ({unplacedStations.length + unplacedLocations.length})
              </button>
            ) : null}
            <button type="button" className="btn sm primary" id="btn-layout-open-spaghetti" onClick={() => store.setView('spaghetti')}>
              🍝 Analyze Flows in Spaghetti Diagram →
            </button>
          </div>
        }
      >
        <div className="col" style={{ gap: 10 }}>
          <div className="row wrap">
            <span className="small muted"><b>Place existing:</b></span>
            {unplacedStations.map(s => (
              <button key={s.id} type="button" className="btn sm" data-place-station={s.id} onClick={() => addBlock('station', s.id, s.name, s.color)}>
                ＋ Station {s.code || s.name}
              </button>
            ))}
            {unplacedLocations.map(l => (
              <button key={l.id} type="button" className="btn sm" data-place-location={l.id} onClick={() => addBlock('location', l.id, l.name, l.color)}>
                ＋ Loc {l.code || l.name}
              </button>
            ))}
            <button type="button" className="btn sm" id="btn-add-obstacle" onClick={() => addBlock('obstacle')}>＋ Obstacle / wall</button>
          </div>

          <div className="row wrap" style={{ background: 'var(--panel-2)', padding: 8, borderRadius: 6 }}>
            <input type="text" id="in-layout-new-station" placeholder="New station name…" value={newStationName}
              onChange={e => setNewStationName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') quickStation(); }} style={{ width: 150 }} />
            <button type="button" className="btn sm" id="btn-layout-add-station" onClick={quickStation}>＋ Create &amp; Place Station</button>
            <input type="text" id="in-layout-new-loc" placeholder="New rack / bin…" value={newLocName}
              onChange={e => setNewLocName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') quickLocation(); }} style={{ width: 145 }} />
            <button type="button" className="btn sm" id="btn-layout-add-location" onClick={quickLocation}>＋ Create &amp; Place Rack</button>
            <span className="spacer" />
            <Seg label="Grid unit" value={L.unitSystem}
              onChange={v => store.commit(p => touch({ ...p, layout: { ...p.layout, unitSystem: v } }))}
              options={[{ v: 'metric_25cm', l: '25 cm cells' }, { v: 'imperial_1ft', l: '1 ft cells' }]} />
            <NumField id="in-grid-cols" label="Cols" int min={10} max={300} value={L.gridCols}
              onChange={v => store.commit(p => touch({ ...p, layout: { ...p.layout, gridCols: v } }), 'cols')} width={68} />
            <NumField id="in-grid-rows" label="Rows" int min={10} max={300} value={L.gridRows}
              onChange={v => store.commit(p => touch({ ...p, layout: { ...p.layout, gridRows: v } }), 'rows')} width={68} />
            <label className="btn sm">🖼 Floor plan image
              <input type="file" accept="image/*" hidden onChange={e => {
                const f = e.target.files?.[0]; if (!f) return;
                const r = new FileReader();
                r.onload = () => store.commit(p => touch({ ...p, layout: { ...p.layout, backgroundImage: { dataUrl: String(r.result), opacity: 0.4, scale: 1, offsetX: 0, offsetY: 0 } } }));
                r.readAsDataURL(f);
              }} />
            </label>
            {L.backgroundImage ? (
              <>
                <label className="field">Opacity
                  <input type="range" min={0.05} max={1} step={0.05} value={L.backgroundImage.opacity}
                    onChange={e => store.commit(p => touch({ ...p, layout: { ...p.layout, backgroundImage: { ...p.layout.backgroundImage!, opacity: Number(e.target.value) } } }), 'bgop')} />
                </label>
                <button type="button" className="btn sm ghost" onClick={() => store.commit(p => touch({ ...p, layout: { ...p.layout, backgroundImage: undefined } }))}>Remove image</button>
              </>
            ) : null}
          </div>

          {selected ? (
            <div className="row wrap" id="block-props" style={{ background: 'var(--accent-soft)', padding: 8, borderRadius: 6, border: '1px solid var(--accent)' }}>
              <b className="small">Selected block:</b>
              <input type="text" value={selected.label} aria-label="Block label"
                onChange={e => store.commit(p => upsertBlock(p, { ...selected, label: e.target.value }), `bl:${selected.id}`)} />
              <NumField label="X" int min={0} max={L.gridCols - 1} width={58} value={selected.x}
                onChange={v => store.commit(p => upsertBlock(p, { ...selected, x: v }), `bx:${selected.id}`)} />
              <NumField label="Y" int min={0} max={L.gridRows - 1} width={58} value={selected.y}
                onChange={v => store.commit(p => upsertBlock(p, { ...selected, y: v }), `by:${selected.id}`)} />
              <NumField label="W" int min={1} max={100} width={58} value={selected.width}
                onChange={v => store.commit(p => upsertBlock(p, { ...selected, width: v }), `bw:${selected.id}`)} />
              <NumField label="H" int min={1} max={100} width={58} value={selected.height}
                onChange={v => store.commit(p => upsertBlock(p, { ...selected, height: v }), `bh:${selected.id}`)} />
              <label className="field">Access side
                <select id="sel-block-access" aria-label="Access side" value={selected.accessSide}
                  onChange={e => store.commit(p => upsertBlock(p, { ...selected, accessSide: e.target.value as AccessSide }))}>
                  {(['top', 'bottom', 'left', 'right', 'center'] as const).map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <button type="button" className="btn sm danger" id="btn-delete-block"
                onClick={() => { store.commit(p => deleteBlock(p, selected.id)); setSel(null); }}>Delete block</button>
            </div>
          ) : (
            <div className="small muted">Tip: Drag any block to move it, drag the bottom-right corner handle to resize, or click to set its operator access side (blue dot).</div>
          )}

          <LayoutCanvas editable={true} selectedId={sel} onSelect={setSel} svgId="chart-layout" frameName="shopfloor-layout" />
        </div>
      </Card>
    </div>
  );
}
