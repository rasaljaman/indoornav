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

  const total = rooms.length + walls.length + doors.length + nodes.length;

  return (
    <aside
      aria-label="Floor elements"
      style={{
        position: 'fixed',
        top: '116px',
        left: '12px',
        bottom: '76px',
        width: 'min(270px, calc(100vw - 24px))',
        zIndex: 45,
        background: 'rgba(255, 255, 255, 0.96)',
        backdropFilter: 'blur(10px)',
        border: '1px solid #cbd5e1',
        borderRadius: '14px',
        boxShadow: '0 10px 28px rgba(15, 23, 42, 0.14)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 12px',
          borderBottom: '1px solid #e2e8f0',
          fontWeight: 600,
          fontSize: '0.88rem',
          color: '#0f172a',
        }}
      >
        <span>Elements ({total})</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close elements list"
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: '4px',
            color: '#64748b',
            display: 'inline-flex',
          }}
        >
          <X size={16} />
        </button>
      </div>

      <div style={{ overflowY: 'auto', padding: '8px', flex: 1, display: 'grid', gap: '10px', alignContent: 'start' }}>
        {total === 0 && (
          <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '8px 4px' }}>
            No elements on this floor yet.
          </p>
        )}
        {sections.map((sec) => {
          if (sec.items.length === 0) return null;
          const Icon = sec.icon;
          return (
            <div key={sec.key}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  color: '#475569',
                  padding: '2px 4px 4px',
                }}
              >
                <Icon size={12} />
                <span>
                  {sec.title} ({sec.items.length})
                </span>
              </div>
              <div style={{ display: 'grid', gap: '4px' }}>
                {sec.items.map((item) => {
                  const isSelected = selection?.id === item.id || selection?.ids?.has(item.id);
                  const isLocked = lockedIds.has(item.id);
                  const isHidden = hiddenIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '5px 6px',
                        borderRadius: '8px',
                        border: `1px solid ${isSelected ? '#2563EB' : '#e2e8f0'}`,
                        background: isSelected ? 'rgba(37, 99, 235, 0.08)' : '#f8fafc',
                        opacity: isHidden ? 0.55 : 1,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => onSelect({ type: item.type, id: item.id })}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          textAlign: 'left',
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          padding: 0,
                          display: 'flex',
                          alignItems: 'baseline',
                          justifyContent: 'space-between',
                          gap: '6px',
                        }}
                      >
                        <span
                          style={{
                            fontSize: '0.8rem',
                            fontWeight: 600,
                            color: '#0f172a',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {item.label}
                        </span>
                        {item.meta && (
                          <span style={{ fontSize: '0.7rem', color: '#64748b', flexShrink: 0 }}>
                            {item.meta}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleLock(item.id)}
                        aria-label={isLocked ? `Unlock ${item.label}` : `Lock ${item.label}`}
                        title={isLocked ? 'Unlock element' : 'Lock element'}
                        style={{
                          background: isLocked ? 'rgba(217, 119, 6, 0.14)' : 'none',
                          border: 'none',
                          borderRadius: '6px',
                          padding: '4px',
                          cursor: 'pointer',
                          color: isLocked ? '#b45309' : '#64748b',
                          display: 'inline-flex',
                          flexShrink: 0,
                        }}
                      >
                        {isLocked ? <Lock size={14} /> : <Unlock size={14} />}
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleHide(item.id)}
                        aria-label={isHidden ? `Show ${item.label}` : `Hide ${item.label}`}
                        title={isHidden ? 'Show element' : 'Hide element'}
                        style={{
                          background: isHidden ? 'rgba(100, 116, 139, 0.16)' : 'none',
                          border: 'none',
                          borderRadius: '6px',
                          padding: '4px',
                          cursor: 'pointer',
                          color: isHidden ? '#334155' : '#64748b',
                          display: 'inline-flex',
                          flexShrink: 0,
                        }}
                      >
                        {isHidden ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
