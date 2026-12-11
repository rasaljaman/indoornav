import { useEffect, useRef, useState } from 'react';
import {
  MousePointer2,
  BrickWall,
  DoorOpen,
  Square,
  Circle,
  Route,
  Scaling,
  Image as ImageIcon,
  QrCode,
  Undo2,
  Redo2,
  Footprints,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { CATEGORY_LABELS } from '../../lib/theme';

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

const WAYPOINT_LABELS = {
  junction: 'Junction',
  entrance: 'Building entrance',
  room_door: 'Room door',
  stairs: 'Staircase',
  lift: 'Lift',
  ramp: 'Ramp',
};

export default function MapToolbar({
  currentTool,
  setTool,
  nodeType,
  setNodeType,
  roomType,
  setRoomType,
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
  layers,
  onToggleLayer,
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    setSettingsOpen(false);
  }, [currentTool]);

  useEffect(() => {
    if (!settingsOpen) return undefined;
    function onOutside(e) {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setSettingsOpen(false);
      }
    }
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [settingsOpen]);

  return (
    <div ref={rootRef} className="fixed inset-x-0 bottom-0 z-30 flex flex-col pointer-events-none">
      {/* Contextual Space / Waypoint Type Pill Strip above Dock */}
      {(currentTool === 'room' || currentTool === 'node') && (
        <div className="px-3 pb-1.5 flex justify-center pointer-events-auto">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white border border-light-outline-variant shadow-md">
            <span className="font-label text-[11px] font-semibold text-light-on-surface-variant">
              {currentTool === 'room' ? 'Space type:' : 'Waypoint:'}
            </span>
            {currentTool === 'room' ? (
              <select
                value={roomType}
                onChange={(e) => setRoomType(e.target.value)}
                aria-label="Space type"
                className="bg-transparent text-xs font-semibold text-light-primary focus:outline-none cursor-pointer"
              >
                {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            ) : (
              <select
                value={nodeType}
                onChange={(e) => setNodeType(e.target.value)}
                aria-label="Waypoint type"
                className="bg-transparent text-xs font-semibold text-light-primary focus:outline-none cursor-pointer"
              >
                {Object.entries(WAYPOINT_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      )}

      {/* Map Settings Popover */}
      {settingsOpen && (
        <div className="mx-3 mb-2 sm:ml-auto sm:mr-4 sm:w-72 rounded-2xl bg-white border border-light-outline-variant shadow-xl p-3.5 pointer-events-auto flex flex-col gap-2.5 text-xs">
          <div className="flex items-center justify-between pb-1.5 border-b border-light-outline-variant">
            <span className="font-headline text-xs font-bold uppercase tracking-wider text-light-on-surface-variant">
              Canvas Settings
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              aria-label="Close map settings"
              className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-light-surface-container cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>

          <label className="flex items-center justify-between cursor-pointer">
            <span className="font-medium text-light-on-surface">Show grid</span>
            <input type="checkbox" checked={gridVisible} onChange={onToggleGrid} className="w-4 h-4 accent-light-primary" />
          </label>

          <label className="flex items-center justify-between gap-2">
            <span className="font-medium text-light-on-surface">Grid spacing</span>
            <select
              value={gridSize}
              onChange={(e) => onChangeGridSize(Number(e.target.value))}
              className="px-2 py-1 rounded-lg bg-light-surface-container-low border border-light-outline-variant font-mono text-xs"
            >
              {[10, 20, 50].map((v) => (
                <option key={v} value={v}>
                  {v} px
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center justify-between cursor-pointer">
            <span className="font-medium text-light-on-surface">Snap to geometry</span>
            <input type="checkbox" checked={snapEnabled} onChange={onToggleSnap} className="w-4 h-4 accent-light-primary" />
          </label>

          <div className="pt-1 border-t border-light-outline-variant flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold text-light-on-surface-variant">Visible layers</span>
            <div className="grid grid-cols-2 gap-1.5">
              {Object.entries(layers).map(([id, visible]) => (
                <label key={id} className="inline-flex items-center gap-1.5 capitalize cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visible}
                    onChange={() => onToggleLayer(id)}
                    className="w-3.5 h-3.5 accent-light-primary"
                  />
                  <span>{id}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Horizontally Scrollable Bottom CAD Tool Dock */}
      <footer className="bg-white border-t border-light-outline-variant px-2.5 py-2 pointer-events-auto">
        <div className="max-w-7xl mx-auto flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {/* Undo / Redo quick pills */}
          <button
            type="button"
            title="Undo (Ctrl+Z)"
            disabled={!canUndo}
            onClick={onUndo}
            className="shrink-0 w-9 h-9 rounded-full bg-light-surface-container-low border border-light-outline-variant text-light-on-surface flex items-center justify-center disabled:opacity-40 hover:border-light-primary cursor-pointer"
          >
            <Undo2 size={15} />
          </button>
          <button
            type="button"
            title="Redo (Ctrl+Y)"
            disabled={!canRedo}
            onClick={onRedo}
            className="shrink-0 w-9 h-9 rounded-full bg-light-surface-container-low border border-light-outline-variant text-light-on-surface flex items-center justify-center disabled:opacity-40 hover:border-light-primary cursor-pointer"
          >
            <Redo2 size={15} />
          </button>

          <div className="w-px h-5 bg-light-outline-variant shrink-0 mx-0.5" />

          {tools.map(([id, label, Icon, shortcut]) => {
            const active = currentTool === id;
            return (
              <button
                key={id}
                type="button"
                title={`${label} (${shortcut})`}
                aria-pressed={active}
                onClick={() => setTool(id)}
                className={`shrink-0 inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full font-label text-xs font-semibold border transition-colors cursor-pointer ${
                  active
                    ? 'bg-light-primary text-white border-light-primary'
                    : 'bg-light-surface-container-low text-light-on-surface border-light-outline-variant hover:border-light-primary'
                }`}
              >
                <Icon size={15} />
                <span>{label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={onUploadPlan}
            className="shrink-0 inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full font-label text-xs font-semibold bg-light-surface-container-low text-light-on-surface border border-light-outline-variant hover:border-light-primary cursor-pointer"
          >
            <ImageIcon size={15} />
            <span>Upload blueprint</span>
          </button>

          <button
            type="button"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((v) => !v)}
            className={`shrink-0 inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full font-label text-xs font-semibold border cursor-pointer ${
              settingsOpen
                ? 'bg-light-secondary-container text-light-on-secondary-container border-light-secondary'
                : 'bg-light-surface-container-low text-light-on-surface border-light-outline-variant hover:border-light-primary'
            }`}
          >
            <SlidersHorizontal size={15} />
            <span>Settings</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
