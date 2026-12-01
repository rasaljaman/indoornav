import { useState } from 'react';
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
  const [expanded, setExpanded] = useState(() => window.innerWidth > 650);
  return (
    <aside className="floor-tools">
      <button
        className="floor-tools-heading"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        <PanelLeft size={16} /> Floor tools
      </button>
      {expanded && (
        <>
          <div className="floor-tool-grid">
            {tools.map(([id, label, Icon, key]) => (
              <button
                key={id}
                title={label + ' (' + key + ')'}
                aria-pressed={currentTool === id}
                onClick={() => setTool(id)}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </div>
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
        </>
      )}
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
