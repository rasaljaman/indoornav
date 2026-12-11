import { useState } from 'react';
import { Eye, EyeOff, Lock, Unlock, X, BrickWall, Square, DoorOpen, Compass } from 'lucide-react';

export default function ElementsListPanel({
  rooms = [],
  walls = [],
  doors = [],
  nodes = [],
  pixelsPerMeter = 1,
  selection,
  lockedIds = new Set(),
  hiddenIds = new Set(),
  onSelect,
  onToggleLock,
  onToggleHide,
  onClose,
}) {
  const [activeTab, setActiveTab] = useState(() => {
    if (rooms.length) return 'room';
    if (walls.length) return 'wall';
    if (doors.length) return 'door';
    if (nodes.length) return 'node';
    return 'room';
  });

  const sections = [
    {
      key: 'room',
      title: 'Spaces',
      icon: Square,
      items: rooms.map((r, i) => ({
        id: r.id,
        type: 'room',
        label: r.name || `Space ${i + 1}`,
        meta: r.category,
      })),
    },
    {
      key: 'wall',
      title: 'Walls',
      icon: BrickWall,
      items: walls.map((w, i) => {
        const lenM = (Math.hypot(w.x2 - w.x1, w.y2 - w.y1) / (pixelsPerMeter || 1)).toFixed(1);
        return {
          id: w.id,
          type: 'wall',
          label: `Wall ${i + 1}`,
          meta: `${lenM} m`,
        };
      }),
    },
    {
      key: 'door',
      title: 'Doors',
      icon: DoorOpen,
      items: doors.map((d, i) => ({
        id: d.id,
        type: 'door',
        label: `Door ${i + 1}`,
        meta: `${((d.width || 40) / (pixelsPerMeter || 1)).toFixed(1)} m`,
      })),
    },
    {
      key: 'node',
      title: 'Waypoints',
      icon: Compass,
      items: nodes.map((n, i) => ({
        id: n.id,
        type: 'node',
        label: n.label || `${n.type || 'Waypoint'} ${i + 1}`,
        meta: n.type,
      })),
    },
  ];

  const currentSection = sections.find((s) => s.key === activeTab) || sections[0];
  const total = rooms.length + walls.length + doors.length + nodes.length;

  return (
    <aside
      aria-label="Floor elements"
      className="fixed left-3 right-3 sm:right-auto sm:w-[360px] bottom-[72px] top-auto max-h-[55dvh] sm:top-28 sm:bottom-[80px] sm:max-h-none z-40 bg-white border border-light-outline-variant rounded-2xl shadow-xl flex flex-col overflow-hidden"
    >
      {/* Tab Bar Header */}
      <div className="flex items-center justify-between gap-1.5 px-2.5 py-2 border-b border-light-outline-variant bg-light-surface">
        <div className="flex items-center gap-1 flex-wrap">
          {sections.map((sec) => {
            const active = sec.key === activeTab;
            return (
              <button
                key={sec.key}
                type="button"
                onClick={() => setActiveTab(sec.key)}
                className={`shrink-0 px-2 py-1 rounded-full font-label text-[11px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-light-primary text-white'
                    : 'bg-light-surface-container text-light-on-surface-variant hover:text-light-on-surface'
                }`}
              >
                {sec.title} ({sec.items.length})
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close elements list"
          className="w-8 h-8 rounded-full flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container shrink-0 cursor-pointer"
        >
          <X size={16} />
        </button>
      </div>

      {/* Items List */}
      <div className="overflow-y-auto p-2.5 flex-1 flex flex-col gap-1.5">
        {total === 0 ? (
          <p className="text-xs text-light-on-surface-variant px-2 py-4 text-center">
            No elements drawn on this floor yet.
          </p>
        ) : currentSection.items.length === 0 ? (
          <p className="text-xs text-light-on-surface-variant px-2 py-4 text-center">
            No {currentSection.title.toLowerCase()} on this floor yet.
          </p>
        ) : (
          currentSection.items.map((item) => {
            const isSelected = selection?.id === item.id || selection?.ids?.has(item.id);
            const isLocked = lockedIds.has(item.id);
            const isHidden = hiddenIds.has(item.id);
            return (
              <div
                key={item.id}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border transition-colors ${
                  isSelected
                    ? 'border-light-secondary bg-light-secondary-container/40'
                    : 'border-light-outline-variant bg-light-surface-container-low hover:border-light-outline'
                } ${isHidden ? 'opacity-50' : ''}`}
              >
                <button
                  type="button"
                  onClick={() => onSelect({ type: item.type, id: item.id })}
                  className="flex-1 min-w-0 text-left flex items-baseline justify-between gap-2 cursor-pointer"
                >
                  <span className="text-xs font-semibold text-light-on-surface truncate">
                    {item.label}
                  </span>
                  {item.meta && (
                    <span className="font-mono text-[10px] text-light-on-surface-variant shrink-0">
                      {item.meta}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onToggleLock(item.id)}
                  aria-label={isLocked ? `Unlock ${item.label}` : `Lock ${item.label}`}
                  title={isLocked ? 'Unlock element' : 'Lock element'}
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                    isLocked
                      ? 'bg-light-secondary-container text-light-secondary'
                      : 'text-light-on-surface-variant hover:bg-white'
                  }`}
                >
                  {isLocked ? <Lock size={13} /> : <Unlock size={13} />}
                </button>

                <button
                  type="button"
                  onClick={() => onToggleHide(item.id)}
                  aria-label={isHidden ? `Show ${item.label}` : `Hide ${item.label}`}
                  title={isHidden ? 'Show element' : 'Hide element'}
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                    isHidden
                      ? 'bg-light-surface-container-highest text-light-on-surface'
                      : 'text-light-on-surface-variant hover:bg-white'
                  }`}
                >
                  {isHidden ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
