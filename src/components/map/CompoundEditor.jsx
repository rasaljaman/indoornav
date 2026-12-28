import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Check,
  Image as ImageIcon,
  Layers,
  MapPin,
  Pencil,
  Plus,
  QrCode,
  Redo2,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import CompoundMap from './CompoundMap';
import { snapToWalkway, featureTypes, isWalkway, outsideId } from '../../lib/compound';
import { projectPointToSegment } from '../../lib/positioning';
import { DEFAULT_PREVIEW_LABEL_CATEGORIES } from '../../lib/buildingFootprint';
import { CATEGORY_LABELS } from '../../lib/theme';
import { supabase } from '../../lib/supabase';

const PREVIEW_LABEL_KEYS = [
  'entrance', 'exit', 'reception', 'lift', 'stairs',
  'hall', 'room', 'office', 'washroom', 'clinic',
  'shop', 'cafeteria', 'library', 'lab', 'classroom',
  'meeting', 'storage', 'other',
];

export default function CompoundEditor({
  compound,
  bundle,
  onBuilding,
  refresh,
  run,
  busy,
}) {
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
  const [bgImg, setBgImg] = useState(null);
  const [bgOpacity, setBgOpacity] = useState(0.45);
  const [bgScale, setBgScale] = useState(100);
  const [bgOffsetX, setBgOffsetX] = useState(0);
  const [bgOffsetY, setBgOffsetY] = useState(0);
  const [bgVisible, setBgVisible] = useState(true);
  const bgInputRef = useRef(null);
  const [message, setMessage] = useState('');

  // Mobile floating sheet controller: null | 'buildings' | 'overlay' | 'places'
  const [mobileSheet, setMobileSheet] = useState(null);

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
      setBgImg({
        url,
        natW: img.naturalWidth || compound.width_m,
        natH: img.naturalHeight || compound.height_m,
      });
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
  const unplacedBuildings = bundle.buildings.filter(
    (b) => !bundle.features.some((f) => f.kind === 'building' && f.building_id === b.id),
  );

  function begin(f, initialKind = 'building') {
    setMessage('');
    setUndo([]);
    setRedo([]);
    setAccess(false);
    setEdit(
      f
        ? { ...f }
        : {
            id: crypto.randomUUID(),
            kind: initialKind,
            name: '',
            points: [],
            building_id: null,
            entrance_node_id: null,
            access_point: null,
          },
    );
    setMobileSheet('places');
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
    else if (!edit.points.some((v) => v[0] === pt[0] && v[1] === pt[1])) {
      points([...edit.points, pt]);
    }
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
    ) {
      return;
    }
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

  const buildingNodes = bundle.nodes.filter((n) =>
    bundle.floors.some((f) => f.id === n.floor_id && f.building_id === edit?.building_id),
  );
  const [showFocusQr, setShowFocusQr] = useState(false);
  const [qrCopied, setQrCopied] = useState(false);
  const [pathPointSelection, setPathPointSelection] = useState(null);

  useEffect(() => {
    setShowFocusQr(false);
    setQrCopied(false);
    setPathPointSelection((prev) => (prev && prev.featureId === selected ? prev : null));
  }, [selected]);

  const focusAccessPt = focus
    ? pathPointSelection?.point ||
      focus.access_point ||
      (featureTypes[focus.kind]?.shape === 'point' && focus.points?.[0])
    : null;
  const focusQrNodeId = focus && focusAccessPt ? outsideId(compound.id, focusAccessPt) : null;
  const orgSlug = bundle?.org?.slug || '';
  const focusQrUrl =
    focusQrNodeId && orgSlug && typeof window !== 'undefined'
      ? `${window.location.origin}/${encodeURIComponent(orgSlug)}?loc=${encodeURIComponent(focusQrNodeId)}`
      : '';

  async function addPointToSelectedPath() {
    if (!focus || !isWalkway(focus.kind) || !pathPointSelection?.point) return;
    const [px, py] = pathPointSelection.point;
    const pts = [...(focus.points || [])];
    let bestIdx = pts.length;
    let bestDist = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const proj = projectPointToSegment(px, py, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
      if (proj.dist < bestDist) {
        bestDist = proj.dist;
        bestIdx = i;
      }
    }
    const rounded = [Math.round(px * 100) / 100, Math.round(py * 100) / 100];
    pts.splice(bestIdx, 0, rounded);
    await run(async () => {
      await supabase
        .from('compound_features')
        .update({ points: pts, revision: focus.revision + 1 })
        .eq('id', focus.id)
        .eq('revision', focus.revision)
        .select()
        .single()
        .throwOnError();
      await refresh();
      setPathPointSelection({ featureId: focus.id, point: rounded, isVertex: true });
      setShowFocusQr(true);
      setMessage('Path point added. You can now copy or print its QR code.');
    });
  }

  const entrances = buildingNodes.filter((n) => n.type === 'entrance');
  const otherBuildingNodes = buildingNodes.filter((n) => n.type !== 'entrance');

  function renderPlacesPanel() {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="font-headline text-sm font-bold text-light-on-surface">
            {edit ? (edit.revision ? 'Edit place' : 'Draw a place') : `Site places (${features.length})`}
          </h2>
          {!edit && (
            <button
              type="button"
              onClick={() => begin(null)}
              className="inline-flex items-center gap-1 min-h-[34px] px-3 rounded-full bg-light-primary text-white text-xs font-semibold hover:bg-light-primary-container cursor-pointer"
            >
              <Plus size={14} /> Draw
            </button>
          )}
        </div>

        {!edit ? (
          <>
            {focus && (
              <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <strong className="text-sm font-semibold text-light-on-surface">{focus.name}</strong>
                  <span className="font-mono text-[11px] text-light-on-surface-variant">
                    {featureTypes[focus.kind]?.label}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {focus.building_id && (
                    <button
                      type="button"
                      onClick={() => onBuilding(focus.building_id)}
                      className="flex-1 inline-flex items-center justify-center gap-1 min-h-[36px] px-3 rounded-lg bg-light-primary text-white text-xs font-semibold cursor-pointer"
                    >
                      Open floors <ArrowRight size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => begin(focus)}
                    className="inline-flex items-center justify-center gap-1 min-h-[36px] px-3 rounded-lg bg-white border border-light-outline-variant text-xs font-semibold text-light-on-surface cursor-pointer"
                  >
                    <Pencil size={13} /> Edit
                  </button>
                  {pathPointSelection && !pathPointSelection.isVertex && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={addPointToSelectedPath}
                      className="inline-flex items-center justify-center gap-1 min-h-[36px] px-3 rounded-lg bg-light-primary text-white text-xs font-semibold cursor-pointer"
                    >
                      <Plus size={13} /> Save point on path
                    </button>
                  )}
                  {focusQrUrl && (!pathPointSelection || pathPointSelection.isVertex) && (
                    <button
                      type="button"
                      onClick={() => setShowFocusQr((v) => !v)}
                      className="inline-flex items-center justify-center gap-1 min-h-[36px] px-3 rounded-lg bg-white border border-light-outline-variant text-xs font-semibold text-light-primary cursor-pointer"
                    >
                      <QrCode size={13} /> QR Code
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={remove}
                    className="inline-flex items-center justify-center gap-1 min-h-[36px] px-3 rounded-lg bg-light-error-container text-light-on-error-container text-xs font-semibold cursor-pointer"
                  >
                    <Trash2 size={13} /> Remove
                  </button>
                </div>
                {showFocusQr && focusQrUrl && (!pathPointSelection || pathPointSelection.isVertex) && (
                  <div className="mt-1 pt-2 border-t border-light-outline-variant flex flex-col items-center gap-2">
                    <div className="p-2 rounded-xl bg-white border border-light-outline-variant">
                      <QRCodeSVG value={focusQrUrl} size={132} />
                    </div>
                    <p className="text-[11px] text-light-on-surface-variant text-center">
                      Print and place this QR at <strong>{focus.name}</strong> so visitors can scan outdoors.
                    </p>
                    <div className="flex gap-2 w-full">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(focusQrUrl);
                            setQrCopied(true);
                          } catch {
                            setMessage(focusQrUrl);
                          }
                        }}
                        className="flex-1 min-h-[32px] px-2.5 rounded-lg bg-white border border-light-outline-variant text-[11px] font-semibold text-light-on-surface cursor-pointer"
                      >
                        {qrCopied ? 'Copied link' : 'Copy QR link'}
                      </button>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="min-h-[32px] px-3 rounded-lg bg-light-primary text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Print
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-col gap-1.5 max-h-64 lg:max-h-72 overflow-y-auto">
              {features.length ? (
                features.map((f) => {
                  const isActive = f.id === selected;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => {
                        setSelected(f.id);
                        setMessage('');
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-light-on-primary-container/60 border-light-primary text-light-on-surface'
                          : 'bg-light-surface-container-low border-light-outline-variant hover:border-light-outline'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/10"
                          style={{ background: featureTypes[f.kind]?.color }}
                        />
                        <span className="text-xs font-semibold text-light-on-surface truncate">{f.name}</span>
                      </span>
                      <span className="font-mono text-[11px] text-light-on-surface-variant shrink-0">
                        {f.kind === 'entrance' && !f.entrance_node_id ? (
                          <span className="text-light-secondary font-semibold">Unlinked · </span>
                        ) : null}
                        {featureTypes[f.kind]?.label}
                      </span>
                    </button>
                  );
                })
              ) : (
                <p className="text-xs text-light-on-surface-variant">
                  Tap any tool in the bottom dock or click Draw to place a building footprint, path, or gate.
                </p>
              )}
            </div>

            <details className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-2.5 text-xs">
              <summary className="cursor-pointer font-semibold text-light-on-surface">
                How to connect Gate → Building → Room
              </summary>
              <ol className="mt-2 space-y-1.5 pl-4 list-decimal text-[11px] text-light-on-surface-variant leading-relaxed">
                <li>
                  <strong>Inside Building:</strong> Open the building’s Ground floor, place an <em>Entrance</em> waypoint, connect it to indoor corridors &amp; room doors, and Save.
                </li>
                <li>
                  <strong>On Site Map:</strong> Draw a <em>Footpath</em> from the Gate up to the building.
                </li>
                <li>
                  <strong>Link Entrance:</strong> Draw a <em>Building entrance</em> on the site map, choose the <em>Building</em> &amp; <em>Indoor entrance</em>, tap the <em>Footpath</em> to connect, and Save.
                </li>
              </ol>
            </details>
          </>
        ) : (
          <fieldset disabled={busy} className="flex flex-col gap-2.5 border-0 p-0 m-0">
            <label className="flex flex-col gap-1">
              <span className="font-label text-xs font-semibold text-light-on-surface">Place type</span>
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
                className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-light-outline-variant text-xs font-medium"
              >
                {Object.entries(featureTypes).map(([key, t]) => (
                  <option key={key} value={key}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>

            {edit.kind === 'building' && !edit.revision && (
              <label className="flex flex-col gap-1">
                <span className="font-label text-xs font-semibold text-light-on-surface">Link building</span>
                <select
                  value={edit.building_id || ''}
                  onChange={(e) => {
                    const b = available.find((v) => v.id === e.target.value);
                    setEdit({ ...edit, building_id: b?.id || null, name: b?.name || edit.name });
                  }}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-light-outline-variant text-xs font-medium"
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

            <label className="flex flex-col gap-1">
              <span className="font-label text-xs font-semibold text-light-on-surface">Map label</span>
              <input
                value={edit.name}
                maxLength={120}
                placeholder={featureTypes[edit.kind].label}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-light-outline-variant text-xs"
              />
            </label>

            {edit.kind === 'entrance' && (
              <>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-xs font-semibold text-light-on-surface">Building</span>
                  <select
                    value={edit.building_id || ''}
                    onChange={(e) =>
                      setEdit({ ...edit, building_id: e.target.value, entrance_node_id: null })
                    }
                    className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-light-outline-variant text-xs"
                  >
                    <option value="">Choose building</option>
                    {siteBuildings.map((b) => (
                      <option value={b.id} key={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-xs font-semibold text-light-on-surface">Indoor entrance</span>
                  <select
                    value={edit.entrance_node_id || ''}
                    onChange={(e) => setEdit({ ...edit, entrance_node_id: e.target.value })}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-light-outline-variant text-xs"
                  >
                    <option value="">Unlinked</option>
                    {entrances.length > 0 && (
                      <optgroup label="Entrance waypoints">
                        {entrances.map((n) => (
                          <option value={n.id} key={n.id}>
                            {bundle.floors.find((f) => f.id === n.floor_id)?.name} ·{' '}
                            {n.label || 'Entrance at ' + Math.round(n.x) + ', ' + Math.round(n.y)}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {otherBuildingNodes.length > 0 && (
                      <optgroup label="Other floor waypoints">
                        {otherBuildingNodes.map((n) => (
                          <option value={n.id} key={n.id}>
                            {bundle.floors.find((f) => f.id === n.floor_id)?.name} ·{' '}
                            {n.label || n.type || 'Waypoint'} ({Math.round(n.x)}, {Math.round(n.y)})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>
                <p className="text-[11px] text-light-on-surface-variant rounded-lg bg-light-surface-container-low px-2.5 py-1.5">
                  {access && edit.entrance_node_id
                    ? 'Outdoor footpath ↔ Indoor corridor connected.'
                    : !edit.building_id || !edit.entrance_node_id
                      ? 'Choose the building and indoor waypoint to bridge outdoor paths inside.'
                      : 'Tap a footpath on the site map to connect this entrance.'}
                </p>
              </>
            )}

            <p className="text-xs text-light-on-surface-variant rounded-lg bg-light-surface-container-low px-2.5 py-2">
              {access
                ? 'Tap a footpath on the map to connect this place.'
                : featureTypes[edit.kind].shape === 'point'
                  ? 'Tap the map to drop this marker.'
                  : 'Tap corners on the map in order. Drag vertices to refine.'}
            </p>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!undo.length}
                  aria-label="Undo vertex change"
                  onClick={() => {
                    setRedo([...redo, edit.points]);
                    setEdit({ ...edit, points: undo.at(-1) });
                    setUndo(undo.slice(0, -1));
                  }}
                  className="w-9 h-9 rounded-lg bg-white border border-light-outline-variant flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <Undo2 size={15} />
                </button>
                <button
                  type="button"
                  disabled={!redo.length}
                  aria-label="Redo vertex change"
                  onClick={() => {
                    setUndo([...undo, edit.points]);
                    setEdit({ ...edit, points: redo.at(-1) });
                    setRedo(redo.slice(0, -1));
                  }}
                  className="w-9 h-9 rounded-lg bg-white border border-light-outline-variant flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <Redo2 size={15} />
                </button>
              </div>
              <span className="font-mono text-xs text-light-on-surface-variant tabular-nums">
                {edit.points.length} pts
              </span>
            </div>

            {!isWalkway(edit.kind) && (
              <button
                type="button"
                disabled={!paths.length || (edit.kind === 'building' && !edit.building_id && !edit.revision)}
                aria-pressed={access}
                onClick={() => setAccess(!access)}
                className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
                  access
                    ? 'bg-light-secondary-container border-light-secondary text-light-on-secondary-container'
                    : 'bg-white border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low'
                }`}
              >
                {access
                  ? 'Cancel access selection'
                  : edit.access_point
                    ? 'Change walking access'
                    : 'Link walking access'}
              </button>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setEdit(null);
                  setMessage('');
                }}
                className="min-h-[40px] rounded-xl bg-white border border-light-outline-variant text-xs font-semibold text-light-on-surface cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={save}
                className="min-h-[40px] rounded-xl bg-light-primary text-white hover:bg-light-primary-container text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <Check size={15} /> Save place
              </button>
            </div>
          </fieldset>
        )}

        {message && (
          <p role="status" className="rounded-lg bg-light-surface-container px-2.5 py-1.5 text-xs text-light-on-surface">
            {message}
          </p>
        )}
      </div>
    );
  }

  function renderOverlayControls() {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-3">
          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-light-on-surface cursor-pointer">
            <input
              type="checkbox"
              checked={snap}
              onChange={(e) => setSnap(e.target.checked)}
              className="w-4 h-4 rounded accent-light-primary"
            />
            Snap to walking paths
          </label>
          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-light-on-surface cursor-pointer">
            <input
              type="checkbox"
              checked={labels}
              onChange={(e) => setLabels(e.target.checked)}
              className="w-4 h-4 rounded accent-light-primary"
            />
            Show place names
          </label>
        </div>

        {/* Background Reference Image */}
        <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-xs font-semibold text-light-on-surface flex items-center gap-1.5">
              <ImageIcon size={14} className="text-light-primary" /> Background image
            </span>
            <label className="px-3 py-1.5 rounded-full bg-white border border-light-outline-variant text-xs font-semibold text-light-primary cursor-pointer hover:bg-light-surface-container">
              {bgImg ? 'Replace' : 'Upload'}
              <input
                ref={bgInputRef}
                type="file"
                accept="image/*"
                onChange={handleBgUpload}
                className="sr-only"
              />
            </label>
          </div>

          {bgImg && (
            <>
              <label className="inline-flex items-center gap-1.5 text-xs text-light-on-surface cursor-pointer">
                <input
                  type="checkbox"
                  checked={bgVisible}
                  onChange={(e) => setBgVisible(e.target.checked)}
                  className="w-4 h-4 accent-light-primary"
                />
                Show background overlay
              </label>

              <label className="flex items-center justify-between gap-2 text-xs">
                <span className="text-light-on-surface-variant">Opacity ({Math.round(bgOpacity * 100)}%)</span>
                <input
                  type="range"
                  min="0.1"
                  max="0.9"
                  step="0.05"
                  value={bgOpacity}
                  onChange={(e) => setBgOpacity(Number(e.target.value))}
                  className="w-36 accent-light-primary"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs">
                <span className="text-light-on-surface-variant">Scale ({bgScale}%)</span>
                <input
                  type="range"
                  min="40"
                  max="250"
                  step="2"
                  value={bgScale}
                  onChange={(e) => setBgScale(Number(e.target.value))}
                  className="w-36 accent-light-primary"
                />
              </label>

              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-light-on-surface-variant">X / Y Nudge (m)</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setBgOffsetX((x) => x - 2)}
                    className="w-7 h-7 rounded bg-white border border-light-outline-variant font-mono cursor-pointer"
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    onClick={() => setBgOffsetY((y) => y - 2)}
                    className="w-7 h-7 rounded bg-white border border-light-outline-variant font-mono cursor-pointer"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => setBgOffsetY((y) => y + 2)}
                    className="w-7 h-7 rounded bg-white border border-light-outline-variant font-mono cursor-pointer"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => setBgOffsetX((x) => x + 2)}
                    className="w-7 h-7 rounded bg-white border border-light-outline-variant font-mono cursor-pointer"
                  >
                    →
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="text-[11px] text-light-on-surface-variant">
                  Offset X (m)
                  <input
                    type="number"
                    step="1"
                    value={bgOffsetX}
                    onChange={(e) => setBgOffsetX(Number(e.target.value) || 0)}
                    className="w-full min-h-[34px] px-2 rounded-lg bg-white border border-light-outline-variant font-mono text-xs text-light-on-surface mt-0.5"
                  />
                </label>
                <label className="text-[11px] text-light-on-surface-variant">
                  Offset Y (m)
                  <input
                    type="number"
                    step="1"
                    value={bgOffsetY}
                    onChange={(e) => setBgOffsetY(Number(e.target.value) || 0)}
                    className="w-full min-h-[34px] px-2 rounded-lg bg-white border border-light-outline-variant font-mono text-xs text-light-on-surface mt-0.5"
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
                className="inline-flex items-center justify-center gap-1 min-h-[34px] rounded-lg bg-white border border-light-outline-variant text-xs font-semibold text-light-error cursor-pointer"
              >
                <Trash2 size={13} /> Remove background image
              </button>
            </>
          )}
        </div>

        {/* Building Preview Label Toggles */}
        <div className="flex flex-col gap-2">
          <span className="font-label text-xs font-semibold text-light-on-surface">
            Building preview labels ({previewLabels.length})
          </span>
          <div className="flex flex-wrap gap-1.5">
            {PREVIEW_LABEL_KEYS.map((cat) => {
              const active = previewLabels.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => togglePreviewLabel(cat)}
                  className={`min-h-[30px] px-2.5 rounded-full font-label text-[11px] font-semibold border transition-colors cursor-pointer ${
                    active
                      ? 'bg-light-primary text-white border-light-primary'
                      : 'bg-light-surface-container-low text-light-on-surface border-light-outline-variant hover:bg-light-surface-container'
                  }`}
                >
                  {CATEGORY_LABELS[cat] || cat}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  function renderBuildingsSheetList() {
    return (
      <div className="flex flex-col gap-2.5">
        {bundle.buildings.length ? (
          bundle.buildings.map((b) => {
            const count = bundle.floors.filter((f) => f.building_id === b.id).length;
            const awaiting = unplacedBuildings.some((u) => u.id === b.id);
            return (
              <div
                key={b.id}
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <h3 className="font-headline text-sm font-bold text-light-on-surface truncate">
                    {b.name}
                  </h3>
                  <p className="text-xs text-light-on-surface-variant">
                    {count} {count === 1 ? 'floor' : 'floors'}
                    {awaiting ? ' · Not yet placed on site' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileSheet(null);
                    onBuilding(b.id);
                  }}
                  className="shrink-0 min-h-[36px] px-3 rounded-lg bg-light-primary text-white text-xs font-semibold hover:bg-light-primary-container cursor-pointer"
                >
                  Floors →
                </button>
              </div>
            );
          })
        ) : (
          <p className="text-xs text-light-on-surface-variant">
            No buildings created yet. Tap Building in the bottom dock to trace one on the site.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[340px_1fr] relative overflow-hidden">
      {/* DESKTOP LEFT PANEL */}
      <aside className="hidden lg:flex flex-col bg-white border-r border-light-outline-variant p-4 gap-4 overflow-y-auto">
        {renderPlacesPanel()}
        <details className="border-t border-light-outline-variant pt-3" open>
          <summary className="cursor-pointer font-headline text-xs font-bold uppercase tracking-wider text-light-on-surface-variant mb-2">
            Overlay &amp; Preview Labels
          </summary>
          {renderOverlayControls()}
        </details>
      </aside>

      {/* SITE MAP CANVAS AREA */}
      <div className="relative flex-1 min-h-[360px] flex flex-col bg-light-surface-container-low overflow-hidden">
        <CompoundMap
          compound={compound}
          features={features}
          bundle={bundle}
          previewLabelCategories={previewLabels}
          backgroundOverlay={backgroundOverlay}
          selected={selected}
          showWalkwayNodes={!edit}
          selectedPathPoint={pathPointSelection?.point || null}
          onSelectPathPoint={({ feature, point, isVertex }) => {
            setSelected(feature.id);
            setPathPointSelection({ featureId: feature.id, point, isVertex });
            setShowFocusQr(isVertex);
            setMessage(
              isVertex
                ? 'Junction selected. Click QR Code to view or print its QR.'
                : 'Point marked on path. Click Save point on path to add it and generate a QR code.',
            );
          }}
          onSelect={(f) => {
            setSelected(f.id);
            setPathPointSelection(null);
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

        {/* Top-Left Canvas Drawer Toggle Pills */}
        <div className="lg:hidden absolute top-3 left-3 right-3 z-20 flex items-center gap-1.5 overflow-x-auto no-scrollbar pointer-events-none">
          <button
            type="button"
            onClick={() => setMobileSheet(mobileSheet === 'buildings' ? null : 'buildings')}
            className="pointer-events-auto shrink-0 inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-full bg-white border border-light-outline-variant shadow-sm text-[11px] font-semibold text-light-on-surface cursor-pointer"
          >
            <Building2 size={13} className="text-light-primary" />
            <span>Buildings ({bundle.buildings.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileSheet(mobileSheet === 'overlay' ? null : 'overlay')}
            className="pointer-events-auto shrink-0 inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-full bg-white border border-light-outline-variant shadow-sm text-[11px] font-semibold text-light-on-surface cursor-pointer"
          >
            <Layers size={13} className="text-light-primary" />
            <span>Overlay</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileSheet(mobileSheet === 'places' ? null : 'places')}
            className="pointer-events-auto shrink-0 inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-full bg-white border border-light-outline-variant shadow-sm text-[11px] font-semibold text-light-on-surface cursor-pointer"
          >
            <MapPin size={13} className="text-light-secondary" />
            <span>Places ({features.length})</span>
          </button>
        </div>

        {/* Drawing Helper Pill when edit mode active */}
        {edit && (
          <div className="lg:hidden absolute bottom-16 left-3 right-3 z-20 rounded-2xl bg-white border border-light-primary/30 shadow-lg p-2.5 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-light-on-surface truncate">
              Drawing {featureTypes[edit.kind]?.label}: {edit.points.length} pts
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setMobileSheet('places')}
                className="px-2.5 py-1.5 rounded-full bg-light-surface-container text-xs font-semibold text-light-on-surface cursor-pointer"
              >
                Label / Save
              </button>
              <button
                type="button"
                onClick={() => setEdit(null)}
                className="w-8 h-8 rounded-full bg-light-error-container text-light-on-error-container flex items-center justify-center cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Bottom Floating Tool Dock (ALL 22 kind options) */}
        <footer className="bg-white border-t border-light-outline-variant px-2.5 py-2 shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {Object.entries(featureTypes).map(([key, t]) => {
              const active = edit?.kind === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => begin(null, key)}
                  className={`shrink-0 inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full font-label text-xs font-semibold border transition-colors cursor-pointer ${
                    active
                      ? 'bg-light-primary text-white border-light-primary'
                      : 'bg-light-surface-container-low text-light-on-surface border-light-outline-variant hover:border-light-primary'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ background: active ? '#E2FAAF' : t.color }}
                  />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </footer>
      </div>

      {/* MOBILE BOTTOM SHEETS (Buildings | Overlay | Places) */}
      {mobileSheet && (
        <div className="lg:hidden absolute inset-x-0 bottom-0 z-40 bg-white rounded-t-3xl border-t border-light-outline-variant shadow-[0_-10px_30px_rgba(26,28,27,0.18)] p-4 max-h-[75dvh] overflow-y-auto flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-base font-bold text-light-on-surface">
              {mobileSheet === 'buildings'
                ? 'Buildings & Floors'
                : mobileSheet === 'overlay'
                  ? 'Overlay & Preview Labels'
                  : edit
                    ? edit.revision
                      ? 'Edit Place'
                      : 'Add Site Place'
                    : 'Site Places'}
            </h2>
            <button
              type="button"
              aria-label="Close sheet"
              onClick={() => setMobileSheet(null)}
              className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-light-surface-container-low cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          {mobileSheet === 'buildings' && renderBuildingsSheetList()}
          {mobileSheet === 'overlay' && renderOverlayControls()}
          {mobileSheet === 'places' && renderPlacesPanel()}
        </div>
      )}
    </div>
  );
}
