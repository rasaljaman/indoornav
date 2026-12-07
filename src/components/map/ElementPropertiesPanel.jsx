import { useState } from 'react';
import { CATEGORY_COLORS, CATEGORY_LABELS } from '../../lib/theme';
import { resizeWallToMeters } from '../../lib/buildingFootprint';
import { Trash2, X, Move, Compass, Tag, Link2, QrCode, Layers, BrickWall, DoorOpen, ArrowUpDown, Lock, Unlock } from 'lucide-react';

const CATEGORIES = Object.keys(CATEGORY_LABELS);

// Shoelace Formula (Gauss's Area Formula) for arbitrary 2D polygons
function calculatePolygonArea(pts) {
  if (!pts || pts.length < 6) return 0;
  let area = 0;
  const n = pts.length / 2;
  for (let i = 0; i < n; i++) {
    const x1 = pts[i * 2];
    const y1 = pts[i * 2 + 1];
    const x2 = pts[((i + 1) % n) * 2];
    const y2 = pts[((i + 1) % n) * 2 + 1];
    area += x1 * y2 - x2 * y1;
  }
  return Math.abs(area) / 2;
}

const NODE_TYPE_OPTIONS = [
  { id: 'junction', label: 'Junction (Corridor)' },
  { id: 'stairs', label: 'Stairs' },
  { id: 'lift', label: 'Lift / Elevator' },
  { id: 'ramp', label: 'Ramp' },
  { id: 'entrance', label: 'Entrance / Exit' },
  { id: 'room_door', label: 'Room Door' },
];

export default function ElementPropertiesPanel({
  selection, // { type, id, ids: Set, items: [] }
  rooms = [],
  nodes = [],
  edges = [],
  qrPoints = [],
  walls = [],
  doors = [],
  pixelsPerMeter = 1,
  allFloors = [],
  allBuildingNodes = [],
  floorConnectors = [],
  currentFloorId,
  onCreateConnector,
  onDeleteConnector,
  onUpdateRoom,
  onDeleteRoom,
  onUpdateNode,
  onDeleteNode,
  onDeleteEdge,
  onUpdateWall,
  onDeleteWall,
  onUpdateDoor,
  onDeleteDoor,
  onAddNodeAtDoor,
  onDeleteSelected,
  onToggleQr,
  onClose,
  lockedIds = new Set(),
  onToggleLock,
}) {
  const [targetFloorId, setTargetFloorId] = useState('');
  const [targetNodeId, setTargetNodeId] = useState('');
  const [connectorWeight, setConnectorWeight] = useState(30);
  const [wallAnchor, setWallAnchor] = useState('start');

  if (!selection || (!selection.id && (!selection.ids || selection.ids.size === 0))) {
    return null;
  }

  const selectedCount = selection.ids ? selection.ids.size : selection.id ? 1 : 0;

  if (selectedCount === 1 && selection.id && lockedIds.has(selection.id)) {
    const item =
      rooms.find((r) => r.id === selection.id) ||
      nodes.find((n) => n.id === selection.id) ||
      walls.find((w) => w.id === selection.id) ||
      doors.find((d) => d.id === selection.id);
    const title = item?.name || item?.label || selection.type || 'Element';
    return (
      <div className="floor-inspector" style={panelContainerStyle}>
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Lock size={16} className="text-amber-700" />
            <h3 style={{ fontWeight: 600, fontSize: '0.95rem' }}>{title} (Locked)</h3>
          </div>
          <button onClick={onClose} style={closeButtonStyle} title="Close Panel">
            <X size={16} />
          </button>
        </div>
        <p style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)', marginBottom: '14px', lineHeight: 1.5 }}>
          This element is locked so it cannot be moved, resized, or deleted.
        </p>
        {onToggleLock && (
          <button
            type="button"
            onClick={() => onToggleLock(selection.id)}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              padding: '9px 12px',
              borderRadius: '10px',
              border: '1px solid #d97706',
              background: 'rgba(217, 119, 6, 0.12)',
              color: '#b45309',
              fontWeight: 600,
              fontSize: '0.84rem',
              cursor: 'pointer',
            }}
          >
            <Unlock size={15} /> Unlock element
          </button>
        )}
      </div>
    );
  }

  // ==========================================
  // MULTI-SELECTION VIEW
  // ==========================================
  if (selectedCount > 1) {
    const selectedIds = Array.from(selection.ids);
    const selectedRooms = rooms.filter((r) => selectedIds.includes(r.id));
    const selectedNodes = nodes.filter((n) => selectedIds.includes(n.id));
    const selectedEdges = edges.filter((e) => selectedIds.includes(e.id));
    const selectedWalls = (walls || []).filter((w) => selectedIds.includes(w.id));
    const selectedDoors = (doors || []).filter((d) => selectedIds.includes(d.id));

    return (
      <div className="floor-inspector" style={panelContainerStyle}>
        {/* Header */}
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Layers size={16} className="text-blue-700" />
            <h3 style={{ fontWeight: 600, fontSize: '0.95rem' }}>Multi-Selection</h3>
          </div>
          <button onClick={onClose} style={closeButtonStyle} title="Close / Deselect All">
            <X size={16} />
          </button>
        </div>

        {/* Count Summary */}
        <div style={{ marginBottom: '14px', padding: '10px', background: 'rgba(59, 130, 246, 0.1)', borderRadius: '10px', border: '1px solid rgba(59, 130, 246, 0.25)' }}>
          <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--color-accent-blue)' }}>
            {selectedCount} elements selected
          </div>
          <div style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
            {selectedWalls.length > 0 && (
              <span style={badgeStyle}>
                <BrickWall size={11} style={{ marginRight: '4px' }} className="text-amber-700" />
                {selectedWalls.length} Wall{selectedWalls.length > 1 ? 's' : ''}
              </span>
            )}
            {selectedDoors.length > 0 && (
              <span style={badgeStyle}>
                <DoorOpen size={11} style={{ marginRight: '4px' }} className="text-emerald-700" />
                {selectedDoors.length} Door{selectedDoors.length > 1 ? 's' : ''}
              </span>
            )}
            {selectedRooms.length > 0 && (
              <span style={badgeStyle}>
                <Tag size={11} style={{ marginRight: '4px' }} />
                {selectedRooms.length} Room{selectedRooms.length > 1 ? 's' : ''}
              </span>
            )}
            {selectedNodes.length > 0 && (
              <span style={badgeStyle}>
                <Compass size={11} style={{ marginRight: '4px' }} />
                {selectedNodes.length} Node{selectedNodes.length > 1 ? 's' : ''}
              </span>
            )}
            {selectedEdges.length > 0 && (
              <span style={badgeStyle}>
                <Link2 size={11} style={{ marginRight: '4px' }} />
                {selectedEdges.length} Path{selectedEdges.length > 1 ? 's' : ''}
              </span>
            )}
          </div>
        </div>

        {/* Selected Items List */}
        <div style={{ marginBottom: '16px', maxHeight: '180px', overflowY: 'auto' }}>
          <label style={labelStyle}>Selected Elements</label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {selectedWalls.map((w) => (
              <div key={w.id} style={itemRowStyle}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: 'var(--color-text-primary)' }}>
                  <BrickWall size={12} className="text-amber-700" />
                  Wall ({Math.round(w.x1)}, {Math.round(w.y1)}) → ({Math.round(w.x2)}, {Math.round(w.y2)})
                </span>
                <button
                  onClick={() => onDeleteWall && onDeleteWall(w.id)}
                  style={itemDeleteBtnStyle}
                  title="Remove this wall"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
            {selectedDoors.map((d) => (
              <div key={d.id} style={itemRowStyle}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: 'var(--color-text-primary)' }}>
                  <DoorOpen size={12} className="text-emerald-700" />
                  Door ({Math.round((d.position_along_wall || 0.5) * 100)}%)
                </span>
                <button
                  onClick={() => onDeleteDoor && onDeleteDoor(d.id)}
                  style={itemDeleteBtnStyle}
                  title="Remove this door"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
            {selectedRooms.map((r) => (
              <div key={r.id} style={itemRowStyle}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: 'var(--color-text-primary)' }}>
                  <Tag size={12} className="text-blue-700" />
                  {r.name}
                </span>
                <button
                  onClick={() => onDeleteRoom(r.id)}
                  style={itemDeleteBtnStyle}
                  title="Remove this room"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
            {selectedNodes.map((n) => (
              <div key={n.id} style={itemRowStyle}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: 'var(--color-text-primary)' }}>
                  <Compass size={12} className="text-orange-700" />
                  {n.type} ({Math.round(n.x)}, {Math.round(n.y)})
                </span>
                <button
                  onClick={() => onDeleteNode(n.id)}
                  style={itemDeleteBtnStyle}
                  title="Remove this node"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
            {selectedEdges.map((e) => (
              <div key={e.id} style={itemRowStyle}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: 'var(--color-text-primary)' }}>
                  <Link2 size={12} className="text-cyan-400" />
                  Path segment
                </span>
                <button
                  onClick={() => onDeleteEdge(e.id)}
                  style={itemDeleteBtnStyle}
                  title="Remove this path"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Bulk Delete Button */}
        <button
          onClick={onDeleteSelected}
          style={{
            ...deleteButtonStyle,
            background: 'rgba(239, 68, 68, 0.2)',
            borderColor: 'rgba(239, 68, 68, 0.4)',
            color: 'var(--color-error)',
            fontWeight: 600,
          }}
        >
          <Trash2 size={15} style={{ marginRight: '6px' }} />
          Delete Selected ({selectedCount})
        </button>
      </div>
    );
  }

  // ==========================================
  // SINGLE ROOM VIEW
  // ==========================================
  if (selection.type === 'room' || (rooms.some((r) => r.id === selection.id))) {
    const room = rooms.find((r) => r.id === selection.id);
    if (!room) return null;

    const currentCategory = room.category || 'other';

    return (
      <div className="floor-inspector" style={panelContainerStyle}>
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Tag size={16} className="text-blue-700" />
            <h3 style={{ fontWeight: 600, fontSize: '0.95rem' }}>Room Properties</h3>
          </div>
          <button onClick={onClose} style={closeButtonStyle} title="Close Panel">
            <X size={16} />
          </button>
        </div>

        {/* Room Name */}
        <div style={{ marginBottom: '14px' }}>
          <label style={labelStyle}>Name</label>
          <input
            type="text"
            value={room.name || ''}
            onChange={(e) => onUpdateRoom({ ...room, name: e.target.value })}
            placeholder="e.g. Living Room, Bedroom"
            style={inputStyle}
          />
        </div>

        {/* Category */}
        <div style={{ marginBottom: '14px' }}>
          <label style={labelStyle}>Category</label>
          <select aria-label="Room category" style={selectStyle} value={currentCategory} onChange={e=>onUpdateRoom({...room,category:e.target.value})}>
            {CATEGORIES.map(cat=><option key={cat} value={cat}>{CATEGORY_LABELS[cat]}</option>)}
          </select>
        </div>
        <label style={labelStyle}>Walking access
          <select style={selectStyle} value={room.access_node_id || ''} onChange={e=>onUpdateRoom({...room,access_node_id:e.target.value || null})}>
            <option value="">Nearest waypoint</option>{nodes.map(n=><option key={n.id} value={n.id}>{n.label || n.type} · {Math.round(n.x)}, {Math.round(n.y)}</option>)}
          </select>
        </label>
        {/* Real-World Area & Geometry */}
        {(() => {
          const pixelArea = calculatePolygonArea(room.shape_data);
          const hasCalibratedScale = pixelsPerMeter && pixelsPerMeter > 1;
          const realAreaM2 = hasCalibratedScale ? pixelArea / (pixelsPerMeter * pixelsPerMeter) : null;
          const realAreaSqFt = realAreaM2 !== null ? realAreaM2 * 10.7639 : null;
          const vertexCount = (room.shape_data?.length || 0) / 2;

          return (
            <div style={{ marginBottom: '16px' }}>
              <label style={labelStyle}>Dimensions & Area</label>
              <div
                style={{
                  background: 'var(--color-bg-tertiary)',
                  border: '1px solid var(--color-border)',
                  borderRadius: '12px',
                  padding: '12px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '4px' }}>
                  <span style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>Floor Area:</span>
                  <span id="room-area-m2" style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--color-accent-blue)' }}>
                    {realAreaM2 !== null ? `${realAreaM2.toFixed(1)} m²` : `${Math.round(pixelArea)} px²`}
                  </span>
                </div>
                {realAreaSqFt !== null && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '8px' }}>
                    <span>Imperial:</span>
                    <span>{realAreaSqFt.toFixed(1)} sq ft</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--color-text-secondary)', paddingTop: '6px', borderTop: '1px solid var(--color-border)' }}>
                  <span>Shape Vertices:</span>
                  <span style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>
                    {vertexCount} corners {vertexCount === 4 ? '(Rectangle)' : ''}
                  </span>
                </div>
                {!hasCalibratedScale && (
                  <div style={{ marginTop: '8px', fontSize: '0.7rem', color: '#905400', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <span>⚠️ Calibrate floor scale to see real-world m²</span>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* Color Override */}
        <div style={{ marginBottom: '20px' }}>
          <label style={labelStyle}>Color Override</label>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <input
              type="color"
              value={room.color || CATEGORY_COLORS[currentCategory] || '#A3A3A3'}
              onChange={(e) => onUpdateRoom({ ...room, color: e.target.value })}
              style={{
                width: '36px',
                height: '36px',
                border: 'none',
                borderRadius: '8px',
                cursor: 'pointer',
                background: 'transparent',
              }}
            />
            <span style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
              {room.color ? 'Custom color' : 'Category default'}
            </span>
            {room.color && (
              <button
                onClick={() => onUpdateRoom({ ...room, color: null })}
                style={{
                  background: 'var(--color-bg-tertiary)',
                  border: 'none',
                  color: 'var(--color-text-secondary)',
                  cursor: 'pointer',
                  borderRadius: '4px',
                  padding: '2px 8px',
                  fontSize: '0.7rem',
                  fontFamily: 'inherit',
                }}
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Delete Room */}
        <button
          onClick={() => onDeleteRoom(room.id)}
          style={deleteButtonStyle}
        >
          <Trash2 size={14} style={{ marginRight: '6px' }} />
          Delete Room
        </button>
      </div>
    );
  }

  // ==========================================
  // SINGLE NODE VIEW
  // ==========================================
  if (selection.type === 'node' || (nodes.some((n) => n.id === selection.id))) {
    const node = nodes.find((n) => n.id === selection.id);
    if (!node) return null;

    const hasQr = qrPoints.some((q) => q.node_id === node.id);

    return (
      <div className="floor-inspector" style={panelContainerStyle}>
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Compass size={16} className="text-orange-700" />
            <h3 style={{ fontWeight: 600, fontSize: '0.95rem' }}>Node Properties</h3>
          </div>
          <button onClick={onClose} style={closeButtonStyle} title="Close Panel">
            <X size={16} />
          </button>
        </div>

        {/* Node Type */}
        <div style={{ marginBottom: '14px' }}>
          <label style={labelStyle}>Node Type</label>
          <select
            value={node.type || 'junction'}
            onChange={(e) => onUpdateNode({ ...node, type: e.target.value })}
            style={selectStyle}
          >
            {NODE_TYPE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} style={{ background: '#ffffff', color: 'var(--color-text-primary)' }}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Coordinates */}
        <label style={labelStyle}>Waypoint name
          <input style={inputStyle} value={node.label || ''} placeholder="e.g. East lobby lift" onChange={e=>onUpdateNode({...node,label:e.target.value})}/>
        </label>
        <div style={{ marginBottom: '14px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
          <div>
            <label style={labelStyle}>X (px)</label>
            <input
              type="number"
              value={Math.round(node.x)}
              onChange={(e) => onUpdateNode({ ...node, x: parseFloat(e.target.value) || 0 })}
              style={inputStyle}
            />
          </div>
          <div>
            <label style={labelStyle}>Y (px)</label>
            <input
              type="number"
              value={Math.round(node.y)}
              onChange={(e) => onUpdateNode({ ...node, y: parseFloat(e.target.value) || 0 })}
              style={inputStyle}
            />
          </div>
        </div>

        {/* QR Anchor */}
        <div style={{ marginBottom: '20px', padding: '12px', background: 'var(--color-bg-tertiary)', borderRadius: '10px', border: '1px solid var(--color-border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <QrCode size={14} className="text-purple-700" />
              QR Checkpoint
            </span>
            <span style={{
              fontSize: '0.7rem',
              padding: '2px 6px',
              borderRadius: '4px',
              background: hasQr ? 'rgba(139, 92, 246, 0.2)' : 'var(--color-bg-tertiary)',
              color: hasQr ? '#623ca2' : 'var(--color-text-secondary)'
            }}>
              {hasQr ? 'Assigned' : 'None'}
            </span>
          </div>
          <button
            onClick={() => onToggleQr(node.id)}
            style={{
              width: '100%',
              padding: '6px 10px',
              borderRadius: '6px',
              background: hasQr ? 'rgba(239, 68, 68, 0.15)' : 'rgba(139, 92, 246, 0.2)',
              border: hasQr ? '1px solid rgba(239, 68, 68, 0.3)' : '1px solid rgba(139, 92, 246, 0.4)',
              color: hasQr ? 'var(--color-error)' : '#623ca2',
              fontSize: '0.75rem',
              fontWeight: 500,
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            {hasQr ? 'Remove QR Checkpoint' : '+ Assign QR Checkpoint'}
          </button>
        </div>

        {/* Multi-Floor Connector (for stairs, lift, ramp) */}
        {['stairs', 'lift', 'ramp'].includes(node.type) && (
          <div style={{ marginBottom: '20px', padding: '12px', background: 'rgba(59, 130, 246, 0.05)', borderRadius: '12px', border: '1px solid rgba(59, 130, 246, 0.2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '10px' }}>
              <ArrowUpDown size={15} className="text-blue-700" />
              <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--color-accent-blue)' }}>
                Multi-Floor Connector
              </span>
            </div>

            {/* Existing Active Cross-Floor Links */}
            {(() => {
              const activeLinks = (floorConnectors || []).filter(
                (c) => c.node_a === node.id || c.node_b === node.id
              );
              return (
                <div style={{ marginBottom: '12px' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--color-text-secondary)', marginBottom: '6px' }}>Active Links:</div>
                  {activeLinks.length === 0 ? (
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
                      No cross-floor connections linked yet.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {activeLinks.map((conn) => {
                        const otherNodeId = conn.node_a === node.id ? conn.node_b : conn.node_a;
                        const otherNode = (allBuildingNodes || []).find((n) => n.id === otherNodeId);
                        const otherFloor = (allFloors || []).find((f) => f.id === otherNode?.floor_id);
                        return (
                          <div
                            key={conn.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '6px 8px',
                              background: 'var(--color-bg-tertiary)',
                              borderRadius: '6px',
                              border: '1px solid var(--color-border)',
                              fontSize: '0.75rem',
                            }}
                          >
                            <div>
                              <span style={{ color: 'var(--color-accent-blue)', fontWeight: 600 }}>
                                {otherFloor ? `L${otherFloor.level} (${otherFloor.name})` : 'Other Floor'}
                              </span>
                              <span style={{ color: 'var(--color-text-secondary)', marginLeft: '6px' }}>
                                • {conn.type || 'link'} ({conn.weight || 30}s)
                              </span>
                            </div>
                            <button
                              onClick={() => onDeleteConnector && onDeleteConnector(conn.id)}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--color-error)',
                                cursor: 'pointer',
                                padding: '2px 4px',
                              }}
                              title="Unlink Connector"
                            >
                              <X size={13} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Create New Link */}
            {allFloors && allFloors.filter((f) => f.id !== (currentFloorId || node.floor_id)).length > 0 && (
              <div style={{ paddingTop: '8px', borderTop: '1px solid var(--color-border)' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--color-text-secondary)', marginBottom: '6px' }}>Link to Another Floor:</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '6px' }}>
                  <select
                    value={targetFloorId}
                    onChange={(e) => {
                      setTargetFloorId(e.target.value);
                      setTargetNodeId('');
                    }}
                    style={{ ...selectStyle, padding: '6px 8px', fontSize: '0.75rem' }}
                  >
                    <option value="">Select Target Floor...</option>
                    {allFloors
                      .filter((f) => f.id !== (currentFloorId || node.floor_id))
                      .map((f) => (
                        <option key={f.id} value={f.id} style={{ background: '#ffffff', color: 'var(--color-text-primary)' }}>
                          L{f.level} — {f.name}
                        </option>
                      ))}
                  </select>

                  {targetFloorId && (
                    <select
                      value={targetNodeId}
                      onChange={(e) => setTargetNodeId(e.target.value)}
                      style={{ ...selectStyle, padding: '6px 8px', fontSize: '0.75rem' }}
                    >
                      <option value="">Select Target Node...</option>
                      {(allBuildingNodes || [])
                        .filter((n) => n.floor_id === targetFloorId && n.type === node.type)
                        .map((n) => (
                          <option key={n.id} value={n.id} style={{ background: '#ffffff', color: 'var(--color-text-primary)' }}>
                            {n.type} ({Math.round(n.x)}, {Math.round(n.y)})
                          </option>
                        ))}
                    </select>
                  )}

                  {targetFloorId && targetNodeId && (
                    <button
                      onClick={() => {
                        if (onCreateConnector) {
                          onCreateConnector(node.id, targetNodeId, node.type, connectorWeight);
                          setTargetFloorId('');
                          setTargetNodeId('');
                        }
                      }}
                      style={{
                        padding: '6px 10px',
                        background: 'rgba(59, 130, 246, 0.25)',
                        border: '1px solid rgba(59, 130, 246, 0.4)',
                        borderRadius: '6px',
                        color: 'var(--color-accent-blue)',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        marginTop: '4px',
                      }}
                    >
                      + Connect Floors
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Delete Node */}
        <button
          onClick={() => onDeleteNode(node.id)}
          style={deleteButtonStyle}
        >
          <Trash2 size={14} style={{ marginRight: '6px' }} />
          Delete Node
        </button>
      </div>
    );
  }

  // ==========================================
  // SINGLE EDGE VIEW
  // ==========================================
  if (selection.type === 'edge' || (edges.some((e) => e.id === selection.id))) {
    const edge = edges.find((e) => e.id === selection.id);
    if (!edge) return null;

    const n1 = nodes.find((n) => n.id === edge.from_node);
    const n2 = nodes.find((n) => n.id === edge.to_node);

    let pixelDist = 0;
    if (n1 && n2) {
      const dx = n2.x - n1.x;
      const dy = n2.y - n1.y;
      pixelDist = Math.hypot(dx, dy);
    }
    const meterDist = pixelsPerMeter > 0 ? (pixelDist / pixelsPerMeter).toFixed(2) : '0';

    return (
      <div className="floor-inspector" style={panelContainerStyle}>
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Link2 size={16} className="text-blue-700" />
            <h3 style={{ fontWeight: 600, fontSize: '0.95rem' }}>Path Segment</h3>
          </div>
          <button onClick={onClose} style={closeButtonStyle} title="Close Panel">
            <X size={16} />
          </button>
        </div>

        {/* Real-World Distance Readout & A* Pathfinding Confirmation */}
        <div style={{ marginBottom: '16px', padding: '12px', background: 'rgba(59, 130, 246, 0.08)', borderRadius: '10px', border: '1px solid rgba(59, 130, 246, 0.2)' }}>
          <label style={{ ...labelStyle, color: 'var(--color-accent-blue)' }}>Real-World Distance</label>
          <div id="edge-distance-m" style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--color-accent-blue)' }}>
            {meterDist} <span style={{ fontSize: '0.85rem', fontWeight: 400, color: 'var(--color-text-secondary)' }}>meters</span>
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
            {Math.round(pixelDist)} canvas pixels ({pixelsPerMeter.toFixed(1)} px/m)
          </div>
          <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid rgba(59, 130, 246, 0.15)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '0.7rem', color: 'var(--color-success)', fontWeight: 600 }}>
              ✓ Used by A* Pathfinding (Metric Weight: {edge.weight ? `${edge.weight}m` : `${meterDist}m`})
            </span>
          </div>
        </div>

        <div style={{ marginBottom: '16px', fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
          <div>From: <span style={{ color: 'var(--color-text-primary)' }}>{n1 ? `${n1.type} (${Math.round(n1.x)}, ${Math.round(n1.y)})` : 'Unknown'}</span></div>
          <div style={{ marginTop: '4px' }}>To: <span style={{ color: 'var(--color-text-primary)' }}>{n2 ? `${n2.type} (${Math.round(n2.x)}, ${Math.round(n2.y)})` : 'Unknown'}</span></div>
        </div>

        {/* Delete Edge */}
        <button
          onClick={() => onDeleteEdge(edge.id)}
          style={deleteButtonStyle}
        >
          <Trash2 size={14} style={{ marginRight: '6px' }} />
          Delete Path Segment
        </button>
      </div>
    );
  }

  // ==========================================
  // SINGLE WALL VIEW
  // ==========================================
  if (selection.type === 'wall' || (walls && walls.some((w) => w.id === selection.id))) {
    const wall = (walls || []).find((w) => w.id === selection.id);
    if (!wall) return null;

    const dx = wall.x2 - wall.x1;
    const dy = wall.y2 - wall.y1;
    const pixelLen = Math.hypot(dx, dy);
    const meterLen = (pixelLen / pixelsPerMeter).toFixed(2);
    const thickness = wall.thickness || 12;
    const thicknessCm = ((thickness / pixelsPerMeter) * 100).toFixed(1);
    const attachedDoors = (doors || []).filter((d) => d.wall_id === wall.id);

    return (
      <div className="floor-inspector" style={panelContainerStyle}>
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BrickWall size={16} className="text-amber-700" />
            <h3 style={{ fontWeight: 600, fontSize: '0.95rem' }}>Wall Properties</h3>
          </div>
          <button onClick={onClose} style={closeButtonStyle} title="Close Panel">
            <X size={16} />
          </button>
        </div>

        {/* Wall Length Readout & Metre Resize */}
        <div style={{ marginBottom: '16px', padding: '12px', background: 'var(--color-bg-tertiary)', borderRadius: '12px', border: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: '0.72rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Wall Length
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
            <input
              type="number"
              min="0.2"
              step="0.1"
              key={`${wall.id}-${meterLen}`}
              defaultValue={meterLen}
              aria-label="Wall length in metres"
              onBlur={(e) => {
                const nextM = parseFloat(e.target.value);
                if (onUpdateWall && nextM >= 0.2) {
                  onUpdateWall(resizeWallToMeters(wall, nextM, pixelsPerMeter, wallAnchor));
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                }
              }}
              style={{ ...inputStyle, flex: 1, fontWeight: 700, fontSize: '1.05rem' }}
            />
            <span style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--color-text-secondary)' }}>m</span>
          </div>
          <div style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
            {[-1, -0.5, 0.5, 1].map((delta) => (
              <button
                key={delta}
                type="button"
                onClick={() => {
                  const nextM = Math.max(0.2, parseFloat(meterLen) + delta);
                  onUpdateWall && onUpdateWall(resizeWallToMeters(wall, nextM, pixelsPerMeter, wallAnchor));
                }}
                style={{ ...badgeStyle, cursor: 'pointer', flex: 1, justifyContent: 'center', padding: '6px 8px' }}
              >
                {delta > 0 ? `+${delta} m` : `${delta} m`}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: '6px', marginTop: '8px' }}>
            {['start', 'center'].map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setWallAnchor(mode)}
                style={{
                  ...badgeStyle,
                  cursor: 'pointer',
                  flex: 1,
                  justifyContent: 'center',
                  background: wallAnchor === mode ? 'rgba(37, 99, 235, 0.14)' : undefined,
                  borderColor: wallAnchor === mode ? '#2563EB' : undefined,
                  color: wallAnchor === mode ? '#1D4ED8' : undefined,
                }}
              >
                {mode === 'start' ? 'Extend end' : 'From center'}
              </button>
            ))}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--color-text-secondary)', marginTop: '6px' }}>
            {Math.round(pixelLen)} canvas pixels
          </div>
        </div>

        {/* Thickness Input */}
        <div style={{ marginBottom: '14px' }}>
          <label style={labelStyle}>Thickness ({thicknessCm} cm)</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="number"
              min="4"
              max="50"
              value={Math.round(thickness)}
              onChange={(e) => onUpdateWall && onUpdateWall({ ...wall, thickness: Math.max(4, parseFloat(e.target.value) || 12) })}
              style={{ ...inputStyle, flex: 1 }}
            />
            <span style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>px</span>
          </div>
        </div>

        {/* Attached Doors count & coords */}
        <div style={{ marginBottom: '16px', fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
          <div>Attached Doors: <span style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>{attachedDoors.length}</span></div>
          <div style={{ marginTop: '4px' }}>From: ({Math.round(wall.x1)}, {Math.round(wall.y1)}) → To: ({Math.round(wall.x2)}, {Math.round(wall.y2)})</div>
        </div>

        {/* Delete Wall Button */}
        <button
          onClick={() => onDeleteWall && onDeleteWall(wall.id)}
          style={deleteButtonStyle}
        >
          <Trash2 size={14} style={{ marginRight: '6px' }} />
          Delete Wall
        </button>
      </div>
    );
  }

  // ==========================================
  // SINGLE DOOR VIEW
  // ==========================================
  if (selection.type === 'door' || (doors && doors.some((d) => d.id === selection.id))) {
    const door = (doors || []).find((d) => d.id === selection.id);
    if (!door) return null;

    const widthPx = door.width || 40;
    const widthMeters = (widthPx / pixelsPerMeter).toFixed(2);
    const posPercent = Math.round((door.position_along_wall || 0.5) * 100);

    return (
      <div className="floor-inspector" style={panelContainerStyle}>
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <DoorOpen size={16} className="text-emerald-700" />
            <h3 style={{ fontWeight: 600, fontSize: '0.95rem' }}>Door Properties</h3>
          </div>
          <button onClick={onClose} style={closeButtonStyle} title="Close Panel">
            <X size={16} />
          </button>
        </div>

        {/* Door Width */}
        <div style={{ marginBottom: '14px' }}>
          <label style={labelStyle}>Door Opening ({widthMeters} m)</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="number"
              min="15"
              max="150"
              value={Math.round(widthPx)}
              onChange={(e) => onUpdateDoor && onUpdateDoor({ ...door, width: Math.max(15, parseFloat(e.target.value) || 40) })}
              style={{ ...inputStyle, flex: 1 }}
            />
            <span style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>px</span>
          </div>
        </div>

        {/* Position along wall slider */}
        <div style={{ marginBottom: '14px' }}>
          <label style={labelStyle}>Position Along Wall ({posPercent}%)</label>
          <input
            type="range"
            min="10"
            max="90"
            value={posPercent}
            onChange={(e) => onUpdateDoor && onUpdateDoor({ ...door, position_along_wall: parseFloat(e.target.value) / 100 })}
            style={{ width: '100%', accentColor: '#3B82F6' }}
          />
        </div>

        {/* Swing Direction */}
        <div style={{ marginBottom: '16px' }}>
          <label style={labelStyle}>Swing Orientation</label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            {[
              { id: 'right_in', label: 'Right In' },
              { id: 'left_in', label: 'Left In' },
              { id: 'right_out', label: 'Right Out' },
              { id: 'left_out', label: 'Left Out' },
            ].map((dir) => (
              <button
                key={dir.id}
                onClick={() => onUpdateDoor && onUpdateDoor({ ...door, swing_direction: dir.id })}
                style={{
                  padding: '6px',
                  borderRadius: '8px',
                  fontSize: '0.72rem',
                  fontWeight: door.swing_direction === dir.id ? 600 : 400,
                  border: door.swing_direction === dir.id ? '1px solid #3B82F6' : '1px solid var(--color-border)',
                  background: door.swing_direction === dir.id ? 'rgba(59, 130, 246, 0.2)' : 'var(--color-bg-tertiary)',
                  color: door.swing_direction === dir.id ? 'var(--color-accent-blue)' : 'var(--color-text-secondary)',
                  cursor: 'pointer',
                }}
              >
                {dir.label}
              </button>
            ))}
          </div>
        </div>

        {/* Add corridor node at this door button */}
        <div style={{ marginBottom: '16px' }}>
          <button
            onClick={() => onAddNodeAtDoor && onAddNodeAtDoor(door)}
            style={{
              width: '100%',
              padding: '8px 12px',
              borderRadius: '8px',
              background: 'rgba(59, 130, 246, 0.15)',
              border: '1px solid rgba(59, 130, 246, 0.3)',
              color: 'var(--color-accent-blue)',
              fontSize: '0.78rem',
              fontWeight: 500,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <Compass size={13} />
            Place Corridor Node at Door
          </button>
        </div>

        {/* Delete Door */}
        <button
          onClick={() => onDeleteDoor && onDeleteDoor(door.id)}
          style={deleteButtonStyle}
        >
          <Trash2 size={14} style={{ marginRight: '6px' }} />
          Delete Door
        </button>
      </div>
    );
  }

  return null;
}

// Styles
const panelContainerStyle = {
  position: 'absolute',
  top: 'var(--inspector-top, 80px)',
  gridRow: '2',
  right: '16px',
  width: '300px',
  maxWidth: 'calc(100vw - 30px)',
  maxHeight: 'calc(100dvh - 105px)',
  overflowY: 'auto',
  background: 'var(--color-bg-secondary)',
  border: '1px solid var(--color-border)',
  borderRadius: '16px',
  padding: '18px',
  zIndex: 30,
  boxShadow: 'var(--panel-shadow)',
  color: 'var(--color-text-primary)',
};

const headerStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  marginBottom: '16px',
  borderBottom: '1px solid var(--color-border)',
  paddingBottom: '10px',
};

const closeButtonStyle = {
  background: 'var(--color-bg-tertiary)',
  border: 'none',
  color: 'var(--color-text-secondary)',
  cursor: 'pointer',
  borderRadius: '6px',
  width: '26px',
  height: '26px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  transition: 'background 0.15s',
};

const labelStyle = {
  display: 'block',
  marginBottom: '5px',
  fontSize: '0.74rem',
  fontWeight: 500,
  color: 'var(--color-text-secondary)',
};

const inputStyle = {
  width: '100%',
  padding: '8px 12px',
  background: 'var(--color-bg-tertiary)',
  border: '1px solid var(--color-border)',
  borderRadius: '8px',
  color: 'var(--color-text-primary)',
  fontSize: '0.85rem',
  fontFamily: 'inherit',
  boxSizing: 'border-box',
};

const selectStyle = {
  width: '100%',
  padding: '8px 12px',
  background: 'var(--color-bg-tertiary)',
  border: '1px solid var(--color-border)',
  borderRadius: '8px',
  color: 'var(--color-text-primary)',
  fontSize: '0.85rem',
  fontFamily: 'inherit',
  cursor: 'pointer',
  boxSizing: 'border-box',
};

const deleteButtonStyle = {
  width: '100%',
  padding: '9px',
  background: 'rgba(239, 68, 68, 0.12)',
  border: '1px solid rgba(239, 68, 68, 0.25)',
  borderRadius: '8px',
  color: 'var(--color-error)',
  cursor: 'pointer',
  fontSize: '0.8rem',
  fontWeight: 500,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontFamily: 'inherit',
  transition: 'all 0.15s',
};

const badgeStyle = {
  fontSize: '0.7rem',
  padding: '3px 8px',
  borderRadius: '6px',
  background: 'var(--color-bg-tertiary)',
  color: 'var(--color-text-secondary)',
  display: 'inline-flex',
  alignItems: 'center',
};

const itemRowStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '5px 8px',
  background: 'var(--color-bg-tertiary)',
  borderRadius: '6px',
  border: '1px solid var(--color-border)',
};

const itemDeleteBtnStyle = {
  background: 'transparent',
  border: 'none',
  color: 'var(--color-error)',
  cursor: 'pointer',
  padding: '2px',
  display: 'flex',
  alignItems: 'center',
};
