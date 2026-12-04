import { useEffect, useState } from 'react';
import {
  MousePointer2,
  BrickWall,
  DoorOpen,
  Square,
  Circle,
  Route,
  Scaling,
  Save,
  Image,
  QrCode,
  Undo2,
  Redo2,
  Footprints,
  PanelLeft,
} from 'lucide-react';
import { CATEGORY_LABELS } from '../../lib/theme';
import '../../atlas.css';

const tools = [
  ['select', 'Select', MousePointer2, 'V'],
  ['wall', 'Wall', BrickWall, 'W'],
  ['door', 'Door', DoorOpen, 'D'],
  ['room', 'Space', Square, 'R'],
  ['node', 'Waypoint', Circle, 'N'],
  ['edge', 'Corridor', Route, 'P'],
  ['walk', 'Walk to draw', Footprints, 'K'],
  ['qr', 'QR anchor', QrCode, 'Q'],
  ['scale', 'Set scale', Scaling, 'S'],
];
export default function MapToolbar({
  currentTool,
  setTool,
  nodeType,
  setNodeType,
  roomType,
  setRoomType,
  onSave,
  onUploadPlan,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  gridVisible,
  onToggleGrid,
  gridSize,
  onChangeGridSize,
  snapEnabled,
  onToggleSnap,
  hasUnsavedChanges,
  layers,
  onToggleLayer,
}) {
  const query = '(max-width: 700px), (pointer: coarse) and (max-height: 540px)';
  const [expanded, setExpanded] = useState(() => !window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const changed = () => setExpanded(!media.matches);
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, []);
  const typeSelector = <>
    {currentTool === 'room' && (
      <label>
        Space type
        <select value={roomType} onChange={(e) => setRoomType(e.target.value)}>
          {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
    )}
    {currentTool === 'node' && (
      <label>
        Waypoint type
        <select value={nodeType} onChange={(e) => setNodeType(e.target.value)}>
          {Object.entries({
            junction: 'Junction',
            entrance: 'Building entrance',
            room_door: 'Room door',
            stairs: 'Staircase',
            lift: 'Lift',
            ramp: 'Ramp',
          }).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
    )}
  </>;
  return (
    <aside className="floor-tools">
      <button
        className="floor-tools-heading"
        aria-expanded={expanded}
        aria-controls="floor-tool-menu"
        onClick={() => setExpanded((v) => !v)}
      >
        <PanelLeft size={16} /><span>Floor tools</span><small>{tools.find(([id]) => id === currentTool)?.[1]}</small>
      </button>
      {expanded && <button className="floor-menu-dismiss" aria-label="Close floor tools" onClick={() => setExpanded(false)} />}
      {expanded && (
        <div className="floor-tool-menu" id="floor-tool-menu">
          <div className="floor-tool-grid">
            {tools.map(([id, label, Icon, key]) => (
              <button
                key={id}
                title={label + ' (' + key + ')'}
                aria-pressed={currentTool === id}
                onClick={() => {
                  setTool(id);
                  if (window.matchMedia(query).matches) setExpanded(false);
                }}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </div>
          {typeSelector}
          <div className="floor-tool-grid">
            <button title="Undo" disabled={!canUndo} onClick={onUndo}>
              <Undo2 size={15} /> Undo
            </button>
            <button title="Redo" disabled={!canRedo} onClick={onRedo}>
              <Redo2 size={15} /> Redo
            </button>
          </div>
          <details>
            <summary>Map settings</summary>
            <button onClick={onUploadPlan}>
              <Image size={15} /> Blueprint
            </button>
            <label>
              <input type="checkbox" checked={gridVisible} onChange={onToggleGrid} /> Grid
            </label>
            <label>
              Grid spacing
              <select value={gridSize} onChange={(e) => onChangeGridSize(Number(e.target.value))}>
                {[10, 20, 50].map((v) => (
                  <option key={v} value={v}>
                    {v} px
                  </option>
                ))}
              </select>
            </label>
            <label>
              <input type="checkbox" checked={snapEnabled} onChange={onToggleSnap} /> Snap to
              geometry
            </label>
            {Object.entries(layers).map(([id, visible]) => (
              <label key={id}>
                <input type="checkbox" checked={visible} onChange={() => onToggleLayer(id)} /> {id}{' '}
                layer
              </label>
            ))}
          </details>
        </div>
      )}
      {!expanded && (currentTool === 'room' || currentTool === 'node') && <div className="floor-active-type">{typeSelector}</div>}
      <button
        className="floor-save"
        id="save-map-button"
        data-testid="save-map-button"
        onClick={onSave}
      >
        <Save size={16} />
        {hasUnsavedChanges ? 'Save changes' : 'Save floor'}
      </button>
    </aside>
  );
}
