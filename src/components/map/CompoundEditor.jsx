import { useEffect, useRef, useState } from 'react';
import { Check, Image as ImageIcon, Pencil, Plus, Trash2, Undo2, Redo2 } from 'lucide-react';
import CompoundMap from './CompoundMap';
import { snapToWalkway, featureTypes, isWalkway } from '../../lib/compound';
import { DEFAULT_PREVIEW_LABEL_CATEGORIES } from '../../lib/buildingFootprint';
import { CATEGORY_LABELS } from '../../lib/theme';
import { supabase } from '../../lib/supabase';

const PREVIEW_LABEL_KEYS = [
  'entrance', 'exit', 'reception', 'lift', 'stairs',
  'hall', 'room', 'office', 'washroom', 'clinic',
  'shop', 'cafeteria', 'library', 'lab', 'classroom',
  'meeting', 'storage', 'other',
];

export default function CompoundEditor({ compound, bundle, onBuilding, refresh, run, busy }) {
  const features = bundle.features.filter((f) => f.compound_id === compound.id);
  const [selected, setSelected] = useState(null);
  const [edit, setEdit] = useState(null);
  const [undo, setUndo] = useState([]);
  const [redo, setRedo] = useState([]);
  const [access, setAccess] = useState(false);
  const [snap, setSnap] = useState(true);
  const [labels, setLabels] = useState(true);
  const [previewLabels, setPreviewLabels] = useState(
    () => compound.preview_label_categories || DEFAULT_PREVIEW_LABEL_CATEGORIES,
  );
  const [bgImg, setBgImg] = useState(null); // { url, natW, natH }
  const [bgOpacity, setBgOpacity] = useState(0.45);
  const [bgScale, setBgScale] = useState(100);
  const [bgOffsetX, setBgOffsetX] = useState(0);
  const [bgOffsetY, setBgOffsetY] = useState(0);
  const [bgVisible, setBgVisible] = useState(true);
  const bgInputRef = useRef(null);
  const [message, setMessage] = useState('');

  useEffect(() => () => {
    if (bgImg?.url) URL.revokeObjectURL(bgImg.url);
  }, [bgImg]);

  function handleBgUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (bgImg?.url) URL.revokeObjectURL(bgImg.url);
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      setBgImg({ url, natW: img.naturalWidth || compound.width_m, natH: img.naturalHeight || compound.height_m });
      setBgScale(100);
      setBgOffsetX(0);
      setBgOffsetY(0);
      setBgVisible(true);
    };
    img.src = url;
  }

  const backgroundOverlay = (() => {
    if (!bgImg || !bgVisible) return null;
    const baseScale = Math.min(compound.width_m / bgImg.natW, compound.height_m / bgImg.natH);
    const s = baseScale * (bgScale / 100);
    const width = bgImg.natW * s;
    const height = bgImg.natH * s;
    const x = (compound.width_m - width) / 2 + bgOffsetX;
    const y = (compound.height_m - height) / 2 + bgOffsetY;
    return { url: bgImg.url, opacity: bgOpacity, x, y, width, height };
  })();

  async function togglePreviewLabel(cat) {
    const next = previewLabels.includes(cat)
      ? previewLabels.filter((c) => c !== cat)
      : [...previewLabels, cat];
    setPreviewLabels(next);
    try {
      await supabase
        .from('compounds')
        .update({ preview_label_categories: next })
        .eq('id', compound.id)
        .throwOnError();
    } catch (err) {
      setMessage(err.message);
    }
  }
  const focus = features.find((f) => f.id === selected);
  const paths = features.filter((f) => isWalkway(f.kind) && f.id !== edit?.id);
  const available = bundle.buildings.filter(
    (b) =>
      !bundle.features.some((f) => f.kind === 'building' && f.building_id === b.id) ||
      b.id === edit?.building_id,
  );
  const siteBuildings = bundle.buildings.filter((b) =>
    features.some((f) => f.kind === 'building' && f.building_id === b.id),
  );
  function begin(f) {
    setMessage('');
    setUndo([]);
    setRedo([]);
    setAccess(false);
    setEdit(
      f
        ? { ...f }
        : {
            id: crypto.randomUUID(),
            kind: 'building',
            name: '',
            points: [],
            building_id: null,
            entrance_node_id: null,
            access_point: null,
          },
    );
  }
  function points(next) {
    setUndo((list) => [...list, edit.points]);
    setRedo([]);
    setEdit({ ...edit, points: next });
  }
  function locate(p, radius, index = null) {
    const bounded = [
      Math.max(0, Math.min(compound.width_m, p[0])),
      Math.max(0, Math.min(compound.height_m, p[1])),
    ].map((n) => Math.round(n * 10) / 10);

    const nearest = snapToWalkway(bounded, paths, radius);
    if (access) {
      if (!nearest) {
        setMessage('Tap a point on a footpath or crossing.');
        return;
      }
      setEdit({ ...edit, access_point: nearest });
      setAccess(false);
      setMessage('Walking access linked.');
      return;
    }
    const pt = snap && nearest ? nearest : bounded;
    if (index !== null) points(edit.points.map((v, i) => (i === index ? pt : v)));
    else if (featureTypes[edit.kind].shape === 'point') points([pt]);
    else if (!edit.points.some((v) => v[0] === pt[0] && v[1] === pt[1]))
      points([...edit.points, pt]);
    setMessage('');
  }
  async function save() {
    const shape = featureTypes[edit.kind].shape;
    if (!edit.name.trim()) {
      setMessage('Give this place a name.');
      return;
    }
    if (edit.points.length < { area: 3, line: 2, point: 1 }[shape]) {
      setMessage(
        'Add ' +
          { area: 'at least three corners', line: 'at least two points', point: 'a point' }[shape] +
          ' on the map.',
      );
      return;
    }
    if (
      shape === 'area' &&
      Math.abs(
        edit.points.reduce((sum, [x, y], i, a) => {
          const [nx, ny] = a[(i + 1) % a.length];
          return sum + x * ny - y * nx;
        }, 0),
      ) < 0.01
    ) {
      setMessage('Draw a footprint with an enclosed area.');
      return;
    }
    await run(async () => {
      const row = {
        compound_id: compound.id,
        kind: edit.kind,
        name: edit.name.trim(),
        points: edit.points,
        access_point: edit.access_point,
        building_id: edit.building_id || null,
        entrance_node_id: edit.entrance_node_id || null,
      };
      if (edit.revision) {
        await supabase
          .from('compound_features')
          .update(row)
          .eq('id', edit.id)
          .eq('revision', edit.revision)
          .select()
          .single()
          .throwOnError();
      } else if (edit.kind === 'building' && !row.building_id) {
        await supabase
          .rpc('create_mapped_building', {
            p_compound: compound.id,
            p_name: row.name,
            p_points: edit.points,
            p_id: edit.id,
          })
          .throwOnError();
      } else {
        await supabase
          .from('compound_features')
          .insert({ ...row, id: edit.id })
          .throwOnError();
      }
      await refresh();
      setSelected(edit.id);
      setEdit(null);
      setMessage('Place saved.');
    });
  }
  async function remove() {
    if (
      !window.confirm(
        'Remove ' +
          focus.name +
          ' from the site map? Its building and floor plans will remain available.',
      )
    )
      return;
    await run(async () => {
      await supabase
        .from('compound_features')
        .delete()
        .eq('id', focus.id)
        .eq('revision', focus.revision)
        .select()
        .single()
        .throwOnError();
      await refresh();
      setSelected(null);
      setMessage('Place removed.');
    });
  }
  const entrances = bundle.nodes.filter(
    (n) =>
      n.type === 'entrance' &&
      bundle.floors.some((f) => f.id === n.floor_id && f.building_id === edit?.building_id),
  );
  return (
    <div className="atlas-workspace">
      <aside className="atlas-panel">
        <h2>{edit ? (edit.revision ? 'Edit place' : 'Draw a place') : 'Map places'}</h2>
        {!edit && (
          <>
            <button className="atlas-primary" onClick={() => begin(null)}>
              <Plus size={16} /> Draw a place
            </button>
            <div className="atlas-list">
              {features.map((f) => (
                <button
                  key={f.id}
                  aria-pressed={f.id === selected}
                  onClick={() => {
                    setSelected(f.id);
                    setMessage('');
                  }}
                >
                  <i style={{ background: featureTypes[f.kind]?.color }} />
                  {f.name}
                  <small>{featureTypes[f.kind]?.label}</small>
                </button>
              ))}
            </div>
            {!features.length && (
              <p>Draw the first building footprint or mark a path on the grounds.</p>
            )}
            {focus && (
              <div className="atlas-detail">
                <strong>{focus.name}</strong>
                {focus.building_id && (
                  <button onClick={() => onBuilding(focus.building_id)}>
                    Open building floors →
                  </button>
                )}
                <button onClick={() => begin(focus)}>
                  <Pencil size={14} /> Edit place
                </button>
                <button className="atlas-danger" disabled={busy} onClick={remove}>
                  Remove from map
                </button>
              </div>
            )}
          </>
        )}
        {edit && (
          <fieldset disabled={busy} className="atlas-form">
            <label>
              Place type
              <select
                value={edit.kind}
                disabled={!!edit.revision}
                onChange={(e) => {
                  setEdit({
                    ...edit,
                    kind: e.target.value,
                    points: [],
                    building_id: null,
                    entrance_node_id: null,
                    access_point: null,
                  });
                  setAccess(false);
                  setUndo([]);
                  setRedo([]);
                }}
              >
                {Object.entries(featureTypes).map(([key, t]) => (
                  <option key={key} value={key}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            {edit.kind === 'building' && !edit.revision && (
              <label>
                Building
                <select
                  value={edit.building_id || ''}
                  onChange={(e) => {
                    const b = available.find((v) => v.id === e.target.value);
                    setEdit({ ...edit, building_id: b?.id || null, name: b?.name || '' });
                  }}
                >
                  <option value="">Create a new building</option>
                  {available.map((b) => (
                    <option value={b.id} key={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Map label
              <input
                value={edit.name}
                maxLength={120}
                placeholder={featureTypes[edit.kind].label}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
              />
            </label>
            {edit.kind === 'entrance' && (
              <>
                <label>
                  Building
                  <select
                    value={edit.building_id || ''}
                    onChange={(e) =>
                      setEdit({ ...edit, building_id: e.target.value, entrance_node_id: null })
                    }
                  >
                    <option value="">Choose building</option>
                    {siteBuildings.map((b) => (
                      <option value={b.id} key={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Indoor entrance
                  <select
                    value={edit.entrance_node_id || ''}
                    onChange={(e) => setEdit({ ...edit, entrance_node_id: e.target.value })}
                  >
                    <option value="">Unlinked</option>
                    {entrances.map((n) => (
                      <option value={n.id} key={n.id}>
                        {bundle.floors.find((f) => f.id === n.floor_id)?.name} ·{' '}
                        {n.label || 'Entrance at ' + Math.round(n.x) + ', ' + Math.round(n.y)}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            <p>
              {access
                ? 'Tap a footpath to connect this place.'
                : featureTypes[edit.kind].shape === 'point'
                  ? 'Tap the map to place the marker.'
                  : 'Tap each corner in order. Drag a white handle to adjust it.'}
            </p>
            <div className="atlas-row">
              <button
                disabled={!undo.length}
                aria-label="Undo vertex change"
                onClick={() => {
                  setRedo([...redo, edit.points]);
                  setEdit({ ...edit, points: undo.at(-1) });
                  setUndo(undo.slice(0, -1));
                }}
              >
                <Undo2 size={15} />
              </button>
              <button
                disabled={!redo.length}
                aria-label="Redo vertex change"
                onClick={() => {
                  setUndo([...undo, edit.points]);
                  setEdit({ ...edit, points: redo.at(-1) });
                  setRedo(redo.slice(0, -1));
                }}
              >
                <Redo2 size={15} />
              </button>
              <small>{edit.points.length} points</small>
            </div>
            {!isWalkway(edit.kind) && (
              <button
                disabled={
                  !paths.length || (edit.kind === 'building' && !edit.building_id && !edit.revision)
                }
                aria-pressed={access}
                onClick={() => setAccess(!access)}
              >
                {access
                  ? 'Cancel access selection'
                  : edit.access_point
                    ? 'Change walking access'
                    : 'Link walking access'}
              </button>
            )}
            <button className="atlas-primary" onClick={save}>
              <Check size={16} /> Save place
            </button>
            <button
              onClick={() => {
                setEdit(null);
                setMessage('');
              }}
            >
              Cancel
            </button>
          </fieldset>
        )}
        {message && <p role="status">{message}</p>}
        <label className="atlas-check">
          <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Snap
          to walking paths
        </label>
        <label className="atlas-check">
          <input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} />{' '}
          Show place names
        </label>
        <details style={{ marginTop: '6px' }}>
          <summary style={{ cursor: 'pointer', fontSize: '0.84rem', fontWeight: 600 }}>
            Building preview labels ({previewLabels.length})
          </summary>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 8px', marginTop: '8px' }}>
            {PREVIEW_LABEL_KEYS.map((cat) => (
              <label key={cat} className="atlas-check" style={{ fontSize: '0.78rem' }}>
                <input
                  type="checkbox"
                  checked={previewLabels.includes(cat)}
                  onChange={() => togglePreviewLabel(cat)}
                />{' '}
                {CATEGORY_LABELS[cat] || cat}
              </label>
            ))}
          </div>
        </details>
        <details style={{ marginTop: '6px' }}>
          <summary style={{ cursor: 'pointer', fontSize: '0.84rem', fontWeight: 600 }}>
            Background image
          </summary>
          <div style={{ display: 'grid', gap: '8px', marginTop: '8px' }}>
            <input
              ref={bgInputRef}
              type="file"
              accept="image/*"
              onChange={handleBgUpload}
              style={{ fontSize: '0.78rem' }}
            />
            {bgImg && (
              <>
                <label className="atlas-check" style={{ fontSize: '0.78rem' }}>
                  <input type="checkbox" checked={bgVisible} onChange={(e) => setBgVisible(e.target.checked)} />{' '}
                  Show background
                </label>
                <label style={{ fontSize: '0.78rem' }}>
                  Opacity ({Math.round(bgOpacity * 100)}%)
                  <input
                    type="range"
                    min="0.1"
                    max="0.9"
                    step="0.05"
                    value={bgOpacity}
                    onChange={(e) => setBgOpacity(Number(e.target.value))}
                    style={{ width: '100%' }}
                  />
                </label>
                <label style={{ fontSize: '0.78rem' }}>
                  Scale ({bgScale}%)
                  <input
                    type="range"
                    min="40"
                    max="250"
                    step="2"
                    value={bgScale}
                    onChange={(e) => setBgScale(Number(e.target.value))}
                    style={{ width: '100%' }}
                  />
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                  <label style={{ fontSize: '0.75rem' }}>
                    Move X (m)
                    <input
                      type="number"
                      step="1"
                      value={bgOffsetX}
                      onChange={(e) => setBgOffsetX(Number(e.target.value) || 0)}
                    />
                  </label>
                  <label style={{ fontSize: '0.75rem' }}>
                    Move Y (m)
                    <input
                      type="number"
                      step="1"
                      value={bgOffsetY}
                      onChange={(e) => setBgOffsetY(Number(e.target.value) || 0)}
                    />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (bgImg?.url) URL.revokeObjectURL(bgImg.url);
                    setBgImg(null);
                    if (bgInputRef.current) bgInputRef.current.value = '';
                  }}
                >
                  <Trash2 size={14} /> Remove image
                </button>
              </>
            )}
          </div>
        </details>
      </aside>
      <CompoundMap
        compound={compound}
        features={features}
        bundle={bundle}
        previewLabelCategories={previewLabels}
        backgroundOverlay={backgroundOverlay}
        selected={selected}
        onSelect={(f) => {
          setSelected(f.id);
          setMessage('');
          if (f.kind === 'building') onBuilding(f.building_id);
        }}
        onPoint={edit && !busy ? (p, radius) => locate(p, radius) : null}
        draft={edit?.points}
        draftKind={edit?.kind}
        onVertex={edit && !busy ? (i, p, radius) => locate(p, radius, i) : null}
        showGrid
        showNames={labels}
        destination={edit?.access_point && { x: edit.access_point[0], y: edit.access_point[1] }}
      />
    </div>
  );
}
