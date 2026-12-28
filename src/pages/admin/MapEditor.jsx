import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, DoorOpen, Loader2, ChevronDown, CheckCircle2, AlertTriangle, Compass, Route, ArrowRight, X, Layers, QrCode, Save } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fetchAllOrgDataFromSupabase, getFloorDataFromOrgData } from '../../lib/offlineCache';
import MapToolbar from '../../components/map/MapToolbar';
import CanvasManager from '../../components/map/CanvasManager';
import ElementPropertiesPanel from '../../components/map/ElementPropertiesPanel';
import ElementsListPanel from '../../components/map/ElementsListPanel';
import { ScaleCalibrationModal, BlueprintUploadModal } from '../../components/map/MapModals';
import WalkCapturePanel from '../../components/map/WalkCapturePanel';
import { useMapHistory } from '../../hooks/useMapHistory';
import { validateGraph } from '../../lib/graphValidation';
import { projectPointToSegment } from '../../lib/positioning';
import { findMultiFloorPath, findClosestNodeToRoom } from '../../lib/pathfinding';
import { DEFAULT_FLOOR_PPM, getFootprintBounds, footprintToPerimeterWalls, findFloorBelow, seedVerticalShafts, ensureShaftWaypoints } from '../../lib/buildingFootprint';

const INITIAL_STATE = {
  rooms: [],
  nodes: [],
  edges: [],
  qrPoints: [],
  walls: [],
  doors: [],
  deletedRoomIds: [],
  deletedNodeIds: [],
  deletedEdgeIds: [],
  deletedWallIds: [],
  deletedDoorIds: [],
};

export default function MapEditor() {
  const { floorId } = useParams();
  return <FloorEditor key={floorId} />;
}

function FloorEditor() {
  const { buildingId, floorId } = useParams();
  const [loadError,setLoadError] = useState('');
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccessNotice, setSaveSuccessNotice] = useState(false);

  // Tools & View state
  const [currentTool, setCurrentTool] = useState('select');
  const [roomType,setRoomType]=useState('room');
  const [nodeType, setNodeType] = useState('junction');
  const [floorData, setFloorData] = useState(null);
  const [blueprintUrl, setBlueprintUrl] = useState(null);
  const [orgSlug, setOrgSlug] = useState(null);
  const [floorOrg,setFloorOrg] = useState(null);
  const [siteContext, setSiteContext] = useState(null);
  const [belowFloorData, setBelowFloorData] = useState(null);
  const [pendingShaftConnectors, setPendingShaftConnectors] = useState([]);
  const [elementsOpen, setElementsOpen] = useState(false);
  const [lockedIds, setLockedIds] = useState(() => {
    try {
      const raw = localStorage.getItem(`indoornav.locked.${floorId}`);
      return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch {
      return new Set();
    }
  });
  const [hiddenIds, setHiddenIds] = useState(() => new Set());

  const toggleLockId = useCallback((id) => {
    setLockedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(`indoornav.locked.${floorId}`, JSON.stringify([...next]));
      } catch {
        /* ignore storage errors */
      }
      return next;
    });
  }, [floorId]);

  const toggleHideId = useCallback((id) => {
    setHiddenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Grid & Snap state
  const [gridVisible, setGridVisible] = useState(true);
  const [gridSize, setGridSize] = useState(20);
  const [snapEnabled, setSnapEnabled] = useState(true);

  // Layer visibility state
  const [layers, setLayers] = useState({
    walls: true,
    rooms: true,
    graph: true,
    blueprint: true,
    belowFloor: true,
  });

  // Door Corridor Node suggestion prompt state: { doorId, x, y }
  const [doorNodeSuggestion, setDoorNodeSuggestion] = useState(null);

  // Floor picker state
  const [allFloors, setAllFloors] = useState([]);
  const [showFloorPicker, setShowFloorPicker] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);

  // Graph Validation and Floor Connectors State
  const [showValidationDrawer, setShowValidationDrawer] = useState(false);
  const [floorConnectors, setFloorConnectors] = useState([]);
  const [allBuildingNodes, setAllBuildingNodes] = useState([]);
  const [allBuildingRooms, setAllBuildingRooms] = useState([]);
  const [allBuildingEdges, setAllBuildingEdges] = useState([]);

  // Route Simulation / Pathfinding Verification State
  const [showRouteModal, setShowRouteModal] = useState(false);
  const [routeStart, setRouteStart] = useState({ floorId: '', type: 'room', id: '' });
  const [routeEnd, setRouteEnd] = useState({ floorId: '', type: 'room', id: '' });
  const [simulatedRoute, setSimulatedRoute] = useState(null);

  // Walk-to-Draw Live Corridor Path Capture State
  const [walkStartAnchor, setWalkStartAnchor] = useState(null); // { x, y, nodeId, doorId, type }
  const [walkFacingAngle, setWalkFacingAngle] = useState(0);
  const [walkTrailPoints, setWalkTrailPoints] = useState([]);
  const [walkWaypoints, setWalkWaypoints] = useState([]);
  const [walkCurrentPos, setWalkCurrentPos] = useState(null);
  const [walkCurrentHeading, setWalkCurrentHeading] = useState(0);
  const [walkPhase, setWalkPhase] = useState('setup');
  const [walkCorrectedData, setWalkCorrectedData] = useState(null);
  const [walkSnappedEndNode, setWalkSnappedEndNode] = useState(null);
  const [walkUseDriftCorrection, setWalkUseDriftCorrection] = useState(true);

  // Modals state
  const [calibrationPts, setCalibrationPts] = useState(null); // [x1, y1, x2, y2]
  const [showBlueprintModal, setShowBlueprintModal] = useState(false);

  // Undo / Redo History
  const {
    state,
    setState: pushState,
    resetHistory,
    undo,
    redo,
    canUndo,
    canRedo,

  } = useMapHistory(INITIAL_STATE);

  const {
    rooms = [],
    nodes = [],
    edges = [],
    qrPoints = [],
    walls = [],
    doors = [],
  } = state;

  // Track unsaved changes
  const [savedState,setSavedState] = useState(null);
  const hasUnsavedChanges = savedState && (state !== savedState || blueprintUrl !== (floorData?.blueprint_url || null));
  const leaveFloor = path => {
    if (!saving && (!hasUnsavedChanges || window.confirm('Leave this floor and discard unsaved edits?'))) navigate(path);
  };
  // Unified Selection State: { type: 'room' | 'node' | 'edge' | null, id: string | null, ids: Set }
  const [selection, setSelection] = useState({ type: null, id: null, ids: new Set() });
  const [liveReshapingRoom, setLiveReshapingRoom] = useState(null);
  const handleSaveRef = useRef(null);

  useEffect(() => {
    let active = true;
    async function load() {
      const { data: building } = await supabase.from('buildings').select('org_id').eq('id',buildingId).single().throwOnError();
      const { data: org } = await supabase.from('organizations').select('slug').eq('id',building.org_id).single().throwOnError();
      const bundle = await fetchAllOrgDataFromSupabase(org.slug,supabase);
      if (!active) return;
      const fl = getFloorDataFromOrgData(bundle,floorId);
      if (fl.floor?.building_id !== buildingId) throw Error('This floor does not belong to the selected building.');
      const levels=bundle.floors.filter(f=>f.building_id===buildingId);
      const levelIds=new Set(levels.map(f=>f.id));
      const buildingNodes=bundle.nodes.filter(n=>levelIds.has(n.floor_id));
      const nodeIds=new Set(buildingNodes.map(n=>n.id));
      const ownNodes=new Set(fl.nodes.map(n=>n.id));
      const footprint = bundle.features.find((f) => f.kind === 'building' && f.building_id === buildingId) || null;
      const compound = bundle.compounds.find((c) => c.id === footprint?.compound_id) || bundle.compounds[0] || null;
      const siteFeatures = compound ? bundle.features.filter((f) => f.compound_id === compound.id) : [];
      const ppm = fl.floor.real_width_m > 0
        ? (fl.floor.map_width || 1920) / fl.floor.real_width_m
        : DEFAULT_FLOOR_PPM;
      const bounds = footprint?.points?.length ? getFootprintBounds(footprint.points) : null;
      const origin = bounds ? { x: bounds.minX, y: bounds.minY } : { x: 0, y: 0 };
      setSiteContext(compound || footprint ? { compound, features: siteFeatures, footprint, origin, ppm } : null);

      const belowFloor = findFloorBelow(levels, fl.floor);
      const belowFl = belowFloor ? getFloorDataFromOrgData(bundle, belowFloor.id) : null;
      setBelowFloorData(belowFl ? { floor: belowFloor, walls: belowFl.walls, rooms: belowFl.rooms, nodes: belowFl.nodes } : null);

      const isBrandNewFloor =
        fl.walls.length === 0 &&
        fl.rooms.length === 0 &&
        fl.nodes.length === 0;
      const seededWalls =
        isBrandNewFloor && footprint?.points?.length >= 3
          ? footprintToPerimeterWalls(footprint.points, origin, ppm, () => crypto.randomUUID())
          : fl.walls;
      const seededShafts =
        isBrandNewFloor && belowFl
          ? seedVerticalShafts(belowFl, () => crypto.randomUUID())
          : { rooms: [], nodes: [], connectors: [] };
      setPendingShaftConnectors(seededShafts.connectors || []);

      const loaded={
        ...INITIAL_STATE,
        rooms: isBrandNewFloor && seededShafts.rooms.length ? seededShafts.rooms : fl.rooms,
        nodes: isBrandNewFloor && seededShafts.nodes.length ? seededShafts.nodes : fl.nodes,
        edges:fl.edges,
        walls:seededWalls,
        doors:fl.doors,
        qrPoints:bundle.qrPoints.filter(q=>ownNodes.has(q.node_id))
      };
      setFloorData(fl.floor);setBlueprintUrl(fl.floor.blueprint_url || null);
      setAllFloors(levels);setAllBuildingNodes(buildingNodes);
      setAllBuildingRooms(bundle.rooms.filter(r=>levelIds.has(r.floor_id)));
      setAllBuildingEdges(bundle.edges.filter(e=>nodeIds.has(e.from_node) && nodeIds.has(e.to_node)));
      setFloorConnectors(bundle.floorConnectors.filter(c=>nodeIds.has(c.node_a) && nodeIds.has(c.node_b)));
      setFloorOrg(building.org_id);setOrgSlug(org.slug);
      resetHistory(loaded);
      setSavedState(isBrandNewFloor ? { ...loaded, rooms: fl.rooms, nodes: fl.nodes, walls: fl.walls } : loaded);
    }
    load().catch(err=>{if(active)setLoadError(err.message);}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  }, [floorId, buildingId, resetHistory]);

  useEffect(()=>{
    if(!hasUnsavedChanges)return;
    const warn=event=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[hasUnsavedChanges]);
  // Pixels per meter calculation
  const pixelsPerMeter = useMemo(() => {
    if (!floorData || !floorData.real_width_m || floorData.real_width_m <= 0) {
      return DEFAULT_FLOOR_PPM;
    }
    const mapW = floorData.map_width || 1920;
    return mapW / floorData.real_width_m;
  }, [floorData]);

  // Real-time Graph Validation
  const graphValidation = useMemo(() => {
    return validateGraph({
      rooms,
      nodes,
      edges,
      walls,
      doors,
      qrPoints,
      floorConnectors,
      pixelsPerMeter,
      hasMeasuredScale: Boolean(floorData?.real_width_m > 0),
    });
  }, [rooms, nodes, edges, walls, doors, qrPoints, floorConnectors, pixelsPerMeter, floorData]);

  // Selection Handler
  const handleSelect = useCallback(({ type, id, isMulti = false }) => {
    if (!id || !type) {
      setSelection({ type: null, id: null, ids: new Set(), items: [] });
      return;
    }

    setSelection((prev) => {
      if (isMulti) {
        const newIds = new Set(prev.ids || []);
        let newItems = [...(prev.items || [])];

        if (newIds.has(id)) {
          newIds.delete(id);
          newItems = newItems.filter((it) => it.id !== id);
        } else {
          newIds.add(id);
          newItems.push({ id, type });
        }

        const remainingIds = Array.from(newIds);
        const lastItem = newItems[newItems.length - 1];

        return {
          type: newItems.length > 1 ? 'multi' : lastItem ? lastItem.type : null,
          id: lastItem ? lastItem.id : null,
          ids: newIds,
          items: newItems,
        };
      }
      return { type, id, ids: new Set([id]), items: [{ id, type }] };
    });
  }, []);

  // Update Rooms (from drag or canvas draw)
  const handleRoomsChange = useCallback((updatedRooms) => {
    pushState((prev) => {
      const ensured = ensureShaftWaypoints(
        updatedRooms,
        prev.nodes,
        prev.doors,
        prev.walls,
        () => crypto.randomUUID(),
      );
      return { ...prev, rooms: ensured.rooms, nodes: ensured.nodes };
    }, 'Update rooms');
  }, [pushState]);

  // Update Nodes (from drag or placement)
  const handleNodesChange = useCallback((updatedNodes) => {
    pushState((prev) => ({ ...prev, nodes: updatedNodes }), 'Update nodes');
  }, [pushState]);

  // Update Edges
  const handleEdgesChange = useCallback((updatedEdges) => {
    pushState((prev) => ({ ...prev, edges: updatedEdges }), 'Update edges');
  }, [pushState]);

  // Update Walls
  const handleWallsChange = useCallback((updatedWalls) => {
    pushState((prev) => ({ ...prev, walls: updatedWalls }), 'Update walls');
  }, [pushState]);

  // Update Doors
  const handleDoorsChange = useCallback((updatedDoors) => {
    pushState((prev) => ({ ...prev, doors: updatedDoors }), 'Update doors');
  }, [pushState]);

  // Delete Handlers
  const handleDeleteRoom = useCallback((roomId) => {
    pushState((prev) => ({
      ...prev,
      rooms: prev.rooms.filter((r) => r.id !== roomId),
      deletedRoomIds: [...prev.deletedRoomIds, roomId],
    }), 'Delete room');
    setSelection({ type: null, id: null, ids: new Set(), items: [] });
  }, [pushState]);

  const handleDeleteNode = useCallback((nodeId) => {
    pushState((prev) => {
      // Find connected edges
      const connectedEdges = prev.edges.filter(
        (e) => e.from_node === nodeId || e.to_node === nodeId
      );
      const connectedEdgeIds = connectedEdges.map((e) => e.id);

      return {
        ...prev,
        nodes: prev.nodes.filter((n) => n.id !== nodeId),
        edges: prev.edges.filter((e) => e.from_node !== nodeId && e.to_node !== nodeId),
        qrPoints: prev.qrPoints.filter((q) => q.node_id !== nodeId),
        deletedNodeIds: [...prev.deletedNodeIds, nodeId],
        deletedEdgeIds: [...prev.deletedEdgeIds, ...connectedEdgeIds],
      };
    }, 'Delete node');
    setSelection({ type: null, id: null, ids: new Set(), items: [] });
  }, [pushState]);

  const handleDeleteEdge = useCallback((edgeId) => {
    pushState((prev) => ({
      ...prev,
      edges: prev.edges.filter((e) => e.id !== edgeId),
      deletedEdgeIds: [...prev.deletedEdgeIds, edgeId],
    }), 'Delete edge');
    setSelection({ type: null, id: null, ids: new Set(), items: [] });
  }, [pushState]);

  const handleDeleteWall = useCallback((wallId) => {
    if (lockedIds.has(wallId)) return;
    pushState((prev) => {
      const remainingWalls = (prev.walls || []).filter((w) => w.id !== wallId);
      const childDoors = (prev.doors || []).filter((d) => d.wall_id === wallId);
      const childDoorIds = childDoors.map((d) => d.id);
      const remainingDoors = (prev.doors || []).filter((d) => d.wall_id !== wallId);

      return {
        ...prev,
        walls: remainingWalls,
        doors: remainingDoors,
        deletedWallIds: [...(prev.deletedWallIds || []), wallId],
        deletedDoorIds: [...(prev.deletedDoorIds || []), ...childDoorIds],
      };
    }, 'Delete wall');
    setSelection({ type: null, id: null, ids: new Set(), items: [] });
  }, [pushState]);

  const handleDeleteDoor = useCallback((doorId) => {
    if (lockedIds.has(doorId)) return;
    pushState((prev) => ({
      ...prev,
      doors: (prev.doors || []).filter((d) => d.id !== doorId),
      deletedDoorIds: [...(prev.deletedDoorIds || []), doorId],
    }), 'Delete door');
    setSelection({ type: null, id: null, ids: new Set(), items: [] });
  }, [pushState]);

  // Door Node Suggestion Placement
  const handleAddDoorWithSuggestion = useCallback((newDoor, coords) => {
    pushState((prev) => ({
      ...prev,
      doors: [...(prev.doors || []), newDoor],
    }), 'Place door');

    if (coords && coords.x !== undefined && coords.y !== undefined) {
      setDoorNodeSuggestion({
        doorId: newDoor.id,
        x: coords.x,
        y: coords.y,
      });
    }
  }, [pushState]);

  const handleAcceptDoorNode = useCallback(() => {
    if (!doorNodeSuggestion) return;
    const newNode = {
      id: crypto.randomUUID(),
      floor_id: floorId,
      x: Math.round(doorNodeSuggestion.x),
      y: Math.round(doorNodeSuggestion.y),
      type: 'room_door',
    };
    pushState((prev) => ({
      ...prev,
      nodes: [...prev.nodes, newNode],
    }), 'Add corridor node at door');
    setDoorNodeSuggestion(null);
  }, [doorNodeSuggestion, floorId, pushState]);

  const handleDismissDoorNode = useCallback(() => {
    setDoorNodeSuggestion(null);
  }, []);

  const handleToggleLayer = useCallback((layerId) => {
    setLayers((prev) => ({ ...prev, [layerId]: !prev[layerId] }));
  }, []);

  // Delete Currently Selected Item(s)
  const handleDeleteSelected = useCallback(() => {
    if (!selection.id && (!selection.ids || selection.ids.size === 0)) return;

    const rawIds = selection.ids && selection.ids.size > 0
      ? Array.from(selection.ids)
      : [selection.id];
    const idsToDelete = rawIds.filter((id) => !lockedIds.has(id));
    if (idsToDelete.length === 0) return;

    pushState((prev) => {
      const remainingRooms = prev.rooms.filter((r) => !idsToDelete.includes(r.id));
      const newDeletedRoomIds = prev.rooms
        .filter((r) => idsToDelete.includes(r.id))
        .map((r) => r.id);

      const remainingNodes = prev.nodes.filter((n) => !idsToDelete.includes(n.id));
      const newDeletedNodeIds = prev.nodes
        .filter((n) => idsToDelete.includes(n.id))
        .map((n) => n.id);

      const remainingWalls = (prev.walls || []).filter((w) => !idsToDelete.includes(w.id));
      const newDeletedWallIds = (prev.walls || [])
        .filter((w) => idsToDelete.includes(w.id))
        .map((w) => w.id);

      const remainingDoors = (prev.doors || []).filter(
        (d) => !idsToDelete.includes(d.id) && !newDeletedWallIds.includes(d.wall_id)
      );
      const newDeletedDoorIds = (prev.doors || [])
        .filter((d) => idsToDelete.includes(d.id) || newDeletedWallIds.includes(d.wall_id))
        .map((d) => d.id);

      const connectedEdges = prev.edges.filter(
        (e) =>
          idsToDelete.includes(e.id) ||
          newDeletedNodeIds.includes(e.from_node) ||
          newDeletedNodeIds.includes(e.to_node)
      );
      const connectedEdgeIds = connectedEdges.map((e) => e.id);
      const remainingEdges = prev.edges.filter((e) => !connectedEdgeIds.includes(e.id));

      const remainingQr = prev.qrPoints.filter((q) => !newDeletedNodeIds.includes(q.node_id));

      return {
        ...prev,
        rooms: remainingRooms,
        nodes: remainingNodes,
        edges: remainingEdges,
        qrPoints: remainingQr,
        walls: remainingWalls,
        doors: remainingDoors,
        deletedRoomIds: [...(prev.deletedRoomIds || []), ...newDeletedRoomIds],
        deletedNodeIds: [...(prev.deletedNodeIds || []), ...newDeletedNodeIds],
        deletedEdgeIds: [...(prev.deletedEdgeIds || []), ...connectedEdgeIds],
        deletedWallIds: [...(prev.deletedWallIds || []), ...newDeletedWallIds],
        deletedDoorIds: [...(prev.deletedDoorIds || []), ...newDeletedDoorIds],
      };
    }, 'Delete selected item(s)');

    setSelection({ type: null, id: null, ids: new Set(), items: [] });
  }, [selection, pushState]);

  // Global Keyboard Shortcuts (Undo, Redo, Delete, Tools)
  useEffect(() => {
    function handleKeyDown(e) {
      // Ignore when focused in text inputs
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') {
        return;
      }

      const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
      const isCmdOrCtrl = isMac ? e.metaKey : e.ctrlKey;

      // Undo: Ctrl+Z / Cmd+Z
      if (isCmdOrCtrl && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (canUndo) undo();
        return;
      }

      // Redo: Ctrl+Y / Cmd+Shift+Z / Ctrl+Shift+Z
      if (
        (isCmdOrCtrl && e.key.toLowerCase() === 'y') ||
        (isCmdOrCtrl && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        e.preventDefault();
        if (canRedo) redo();
        return;
      }

      // Save: Ctrl+S / Cmd+S
      if (isCmdOrCtrl && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (handleSaveRef.current) handleSaveRef.current();
        return;
      }

      // Delete / Backspace
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteSelected();
        return;
      }

      // Quick Tool Keys
      if (!isCmdOrCtrl && !e.altKey) {
        switch (e.key.toLowerCase()) {
          case 'w':
            setCurrentTool('wall');
            break;
          case 'd':
            setCurrentTool('door');
            break;
          case 'v':
            setCurrentTool('select');
            break;
          case 'r':
            setCurrentTool('room');
            break;
          case 'n':
            setCurrentTool('node');
            break;
          case 'p':
            setCurrentTool('edge');
            break;
          case 's':
            setCurrentTool('scale');
            break;
          case 'q':
            setCurrentTool('qr');
            break;
          case 'k':
            setCurrentTool('walk');
            break;
          default:
            break;
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canUndo, canRedo, undo, redo, handleDeleteSelected]);

  // Scale Calibration Line Drawn
  const handleScaleCalibrated = (pts) => {
    setCalibrationPts(pts);
  };

  // Scale Calibration Confirmed
  const handleConfirmScale = async (meters) => {
    if (!calibrationPts || calibrationPts.length < 4) return;
    const dx = calibrationPts[2] - calibrationPts[0];
    const dy = calibrationPts[3] - calibrationPts[1];
    const pixelDistance = Math.hypot(dx, dy);

    const ppm = pixelDistance / meters;
    const mapW = floorData?.map_width || 1920;
    const mapH = floorData?.map_height || 1080;
    const realWidth = mapW / ppm;
    const realHeight = mapH / ppm;

    try {
      await supabase
        .from('floors')
        .update({ real_width_m: realWidth, real_height_m: realHeight })
        .eq('id', floorId).throwOnError();

      setFloorData((prev) => ({ ...prev, real_width_m: realWidth, real_height_m: realHeight }));

      // Proportionally recalculate all edge weights to match new calibrated scale
      pushState((prev) => {
        const updatedEdges = prev.edges.map((e) => {
          const n1 = prev.nodes.find((n) => n.id === e.from_node);
          const n2 = prev.nodes.find((n) => n.id === e.to_node);
          if (!n1 || !n2) return e;
          const pDist = Math.hypot(n2.x - n1.x, n2.y - n1.y);
          return { ...e, weight: Math.round((pDist / ppm) * 100) / 100 };
        });
        return { ...prev, edges: updatedEdges };
      }, 'Recalibrate edge weights to new scale');
    } catch (err) {
      alert('Could not save scale: '+err.message);
    } finally {
      setCalibrationPts(null);
      setCurrentTool('select');
    }
  };

  // Multi-Floor Connector Handlers
  const handleCreateConnector = async (nodeAId, nodeBId, type = 'stairs', weight = 30) => {
    try {
      if (!savedState?.nodes.some(n => n.id === nodeAId)) throw Error('Save the new waypoint before linking floors.');
      const { data: newConn, error } = await supabase
        .from('floor_connectors')
        .insert([{ node_a: nodeAId, node_b: nodeBId, type, weight: parseFloat(weight) || 30 }])
        .select()
        .single();
      if (error) throw error;
      setFloorConnectors((prev) => [...prev, newConn]);
    } catch (err) {
      console.error('Failed to create floor connector:', err);
      alert('Failed to link floors: ' + (err.message || 'Unknown error'));
    }
  };

  const handleDeleteConnector = async (connectorId) => {
    try {
      const { error } = await supabase
        .from('floor_connectors')
        .delete()
        .eq('id', connectorId);
      if (error) throw error;
      setFloorConnectors((prev) => prev.filter((c) => c.id !== connectorId));
    } catch (err) {
      console.error('Failed to delete floor connector:', err);
      alert('Failed to remove floor connector: ' + (err.message || 'Unknown error'));
    }
  };

  // Route Simulation / Pathfinding Computation
  const handleComputeRoute = useCallback((s = routeStart, e = routeEnd) => {
    if (!s || !e || !s.id || !e.id) return;

    let startNodeId = s.id;
    if (s.type === 'room') {
      const room = allBuildingRooms.find((r) => r.id === s.id);
      const flNodes = allBuildingNodes.filter((n) => n.floor_id === (s.floorId || floorId));
      const closest = findClosestNodeToRoom(room, flNodes);
      startNodeId = room?.access_node_id || closest?.id;
    }

    let endNodeId = e.id;
    if (e.type === 'room') {
      const room = allBuildingRooms.find((r) => r.id === e.id);
      const flNodes = allBuildingNodes.filter((n) => n.floor_id === (e.floorId || floorId));
      const closest = findClosestNodeToRoom(room, flNodes);
      endNodeId = room?.access_node_id || closest?.id;
    }

    if (!startNodeId || !endNodeId) {
      setSimulatedRoute({ error: 'Could not find connected corridor node for the selected room.' });
      return;
    }

    const route = findMultiFloorPath({
      startId: startNodeId,
      endId: endNodeId,
      nodes: allBuildingNodes,
      edges: allBuildingEdges,
      floorConnectors: floorConnectors,
      floors: allFloors,
      pixelsPerMeter: floorData?.pixels_per_meter || 86.0,
    });

    if (route) {
      setSimulatedRoute(route);
    } else {
      setSimulatedRoute({ error: 'No walkable path found connecting these two locations.' });
    }
  }, [routeStart, routeEnd, allBuildingRooms, allBuildingNodes, allBuildingEdges, floorConnectors, allFloors, floorData, floorId]);

  // Blueprint Plan Upload Confirmed
  const handleConfirmBlueprint = (url) => {
    setBlueprintUrl(url);
    setShowBlueprintModal(false);
  };

  // QR Code Assignment / Removal

  function handleSplitEdgeAtPoint(edgeId, point, { attachQr = false } = {}) {
    const edge = edges.find((e) => e.id === edgeId);
    if (!edge) return;
    const n1 = nodes.find((n) => n.id === edge.from_node);
    const n2 = nodes.find((n) => n.id === edge.to_node);
    if (!n1 || !n2) return;
    const proj = projectPointToSegment(point.x, point.y, n1.x, n1.y, n2.x, n2.y);
    if (Math.hypot(proj.x - n1.x, proj.y - n1.y) < 12) {
      handleSelect({ type: 'node', id: n1.id });
      if (attachQr) handleToggleQr(n1.id);
      return;
    }
    if (Math.hypot(proj.x - n2.x, proj.y - n2.y) < 12) {
      handleSelect({ type: 'node', id: n2.id });
      if (attachQr) handleToggleQr(n2.id);
      return;
    }
    const newNodeId = crypto.randomUUID();
    const newNode = {
      id: newNodeId,
      floor_id: floorId,
      x: Math.round(proj.x * 10) / 10,
      y: Math.round(proj.y * 10) / 10,
      type: 'junction',
      label: null,
    };
    const ppm = pixelsPerMeter > 1 ? pixelsPerMeter : 1;
    const e1 = {
      id: crypto.randomUUID(),
      from_node: n1.id,
      to_node: newNodeId,
      weight: Math.round((Math.hypot(newNode.x - n1.x, newNode.y - n1.y) / ppm) * 100) / 100,
    };
    const e2 = {
      id: crypto.randomUUID(),
      from_node: newNodeId,
      to_node: n2.id,
      weight: Math.round((Math.hypot(n2.x - newNode.x, n2.y - newNode.y) / ppm) * 100) / 100,
    };
    pushState((prev) => ({
      ...prev,
      nodes: [...(prev.nodes || []), newNode],
      edges: [...(prev.edges || []).filter((ed) => ed.id !== edgeId), e1, e2],
      deletedEdgeIds: [...(prev.deletedEdgeIds || []), edgeId],
      ...(attachQr
        ? {
            qrPoints: [
              ...(prev.qrPoints || []),
              {
                id: crypto.randomUUID(),
                node_id: newNodeId,
                qr_code_value: `${window.location.origin}/${orgSlug}?loc=${newNodeId}`,
              },
            ],
          }
        : {}),
    }), 'Split corridor edge at point');
    handleSelect({ type: 'node', id: newNodeId });
  }

  function handleToggleQr(nodeId) {
    if (!orgSlug) return;
    pushState(prev => {
      const exists = prev.qrPoints.some(q => q.node_id === nodeId);
      const next = exists ? prev.qrPoints.filter(q => q.node_id !== nodeId) : [...prev.qrPoints, {
        id: crypto.randomUUID(), node_id: nodeId, qr_code_value: window.location.origin + '/' + orgSlug + '?loc=' + nodeId
      }];
      return { ...prev, qrPoints: next };
    }, 'Change QR anchor');
  }

  async function handleSave() {
    if (saving || !savedState) return;
    setSaving(true);
    setSaveSuccessNotice(false);
    try {
      const edgeRows = edges.map(edge => {
        const a = nodes.find(n => n.id === edge.from_node), b = nodes.find(n => n.id === edge.to_node);
        if (!a || !b) throw Error('A corridor has a missing endpoint.');
        return { ...edge, weight: Math.hypot(b.x-a.x,b.y-a.y)/pixelsPerMeter };
      });
      const roomRows = rooms.map(r => ({...r,access_node_id:nodes.some(n=>n.id===r.access_node_id)?r.access_node_id:null}));
      const map = {rooms:roomRows, nodes, edges:edgeRows, walls, doors, qrPoints, blueprint:blueprintUrl};
      const removed = {};
      for (const key of ['rooms','nodes','edges','walls','doors','qrPoints']) {
        const ids = new Set(map[key].map(row => row.id));
        removed[key] = savedState[key].filter(row => !ids.has(row.id)).map(row => row.id);
      }
      const {data:revision} = await supabase.rpc('save_floor_plan',{p_floor:floorId,p_revision:floorData.map_revision,p_map:map,p_removed:removed}).throwOnError();
      const nodeIdSet = new Set(nodes.map((n) => n.id));
      const candidateLinks = [...pendingShaftConnectors];
      if (belowFloorData?.nodes?.length) {
        const belowShafts = belowFloorData.nodes.filter((n) => ['stairs', 'lift', 'elevator'].includes(n.type));
        for (const n of nodes) {
          if (!['stairs', 'lift', 'elevator'].includes(n.type)) continue;
          const nKind = n.type === 'elevator' ? 'lift' : n.type;
          const match = belowShafts.find(
            (bn) => (bn.type === 'elevator' ? 'lift' : bn.type) === nKind && Math.hypot(bn.x - n.x, bn.y - n.y) <= 20,
          );
          if (match && !candidateLinks.some((c) => c.belowNodeId === match.id && c.newNodeId === n.id)) {
            candidateLinks.push({ belowNodeId: match.id, newNodeId: n.id, type: nKind });
          }
        }
      }
      const toLink = candidateLinks.filter(
        (c) =>
          nodeIdSet.has(c.newNodeId) &&
          !floorConnectors.some(
            (fc) =>
              (fc.node_a === c.belowNodeId && fc.node_b === c.newNodeId) ||
              (fc.node_a === c.newNodeId && fc.node_b === c.belowNodeId),
          ),
      );
      if (toLink.length > 0) {
        const { data: createdConns } = await supabase
          .from('floor_connectors')
          .insert(
            toLink.map((c) => ({
              node_a: c.belowNodeId,
              node_b: c.newNodeId,
              type: c.type,
              weight: c.type === 'lift' ? 15 : 30,
            })),
          )
          .select();
        if (createdConns?.length) {
          setFloorConnectors((prev) => [...prev, ...createdConns]);
        }
      }
      setPendingShaftConnectors([]);
      setFloorData(prev=>({...prev, map_revision:revision, blueprint_url:blueprintUrl}));
      const next = {...INITIAL_STATE,...map};
      resetHistory(next);setSavedState(next);
      setAllBuildingNodes(prev=>[...prev.filter(n=>n.floor_id!==floorId),...nodes.map(n=>({...n,floor_id:floorId}))]);
      setAllBuildingRooms(prev=>[...prev.filter(r=>r.floor_id!==floorId),...roomRows.map(r=>({...r,floor_id:floorId}))]);
      const oldIds=new Set(savedState.nodes.map(n=>n.id));
      setAllBuildingEdges(prev=>[...prev.filter(e=>!oldIds.has(e.from_node)),...edgeRows]);
      setSaveSuccessNotice(true);
      setTimeout(()=>setSaveSuccessNotice(false),3500);
    } catch(err) {
      alert('Failed to save floor: '+err.message);
    } finally {
      setSaving(false);
    }
  }
  // Commit Walk-to-Draw path capture: creates new nodes & weighted edges and pushes to history
  const handleCommitWalkPath = ({
    waypoints = [],
    closeLoop = false,
    snappedEndNode = null,
    startAnchor = null,
  }) => {
    if (!waypoints || waypoints.length === 0) return;

    const createdNodes = [];
    const nodeSequence = [];

    for (let i = 0; i < waypoints.length; i++) {
      const wp = waypoints[i];

      // If first waypoint is an existing anchor node, reuse it
      if (i === 0 && startAnchor?.nodeId) {
        const existingStart = nodes.find((n) => n.id === startAnchor.nodeId);
        if (existingStart) {
          nodeSequence.push(existingStart);
          continue;
        }
      }

      if (i === waypoints.length - 1 && closeLoop && nodeSequence.length) {
        nodeSequence.push(nodeSequence[0]);
        continue;
      }

      // If last waypoint snapped to an existing node, reuse it
      if (i === waypoints.length - 1 && snappedEndNode) {
        const existingEnd = nodes.find((n) => n.id === snappedEndNode.id) || snappedEndNode;
        nodeSequence.push(existingEnd);
        continue;
      }

      const landmark = wp.verifiedNodeId && nodes.find(n => n.id === wp.verifiedNodeId);
      if (landmark) {
        nodeSequence.push(landmark);
        continue;
      }
      const newNode = {
        id: crypto.randomUUID(),
        floor_id: floorId,
        x: wp.x,
        y: wp.y,
        type: wp.type || 'junction',
      };
      createdNodes.push(newNode);
      nodeSequence.push(newNode);
    }

    // Generate edges connecting consecutive nodes in sequence
    const createdEdges = [];
    const ppm = pixelsPerMeter > 0 ? pixelsPerMeter : 1;

    for (let i = 0; i < nodeSequence.length - 1; i++) {
      const na = nodeSequence[i];
      const nb = nodeSequence[i + 1];
      if (!na || !nb || na.id === nb.id) continue;

      const exists = [...edges, ...createdEdges].some(
        (e) => (e.from_node === na.id && e.to_node === nb.id) || (e.from_node === nb.id && e.to_node === na.id)
      );

      if (!exists) {
        const pDist = Math.hypot(nb.x - na.x, nb.y - na.y);
        const realWeight = Math.round((pDist / ppm) * 100) / 100;
        createdEdges.push({
          id: crypto.randomUUID(),
          from_node: na.id,
          to_node: nb.id,
          weight: realWeight,
        });
      }
    }

    // Push into map history for single-step Ctrl+Z undo/redo
    pushState((prev) => ({
      ...prev,
      nodes: [...prev.nodes, ...createdNodes],
      edges: [...prev.edges, ...createdEdges],
    }), `Walk-to-draw: added ${createdNodes.length} nodes, ${createdEdges.length} edges`);

    // Reset walk capture state & return to select tool
    setCurrentTool('select');
    setWalkStartAnchor(null);
    setWalkTrailPoints([]);
    setWalkWaypoints([]);
    setWalkCurrentPos(null);
    setWalkPhase('setup');
    setWalkCorrectedData(null);
    setWalkSnappedEndNode(null);
  };

  handleSaveRef.current = handleSave;

  if (loadError) {
    return (
      <main className="min-h-screen bg-light-surface text-light-on-surface flex flex-col items-center justify-center p-6 gap-3">
        <h1 className="font-headline text-xl font-bold">Floor unavailable</h1>
        <p role="alert" className="text-sm text-light-on-surface-variant">{loadError}</p>
        <button
          type="button"
          onClick={() => navigate('/admin')}
          className="px-4 py-2.5 rounded-xl bg-light-primary text-white text-sm font-semibold cursor-pointer"
        >
          Back to maps
        </button>
      </main>
    );
  }
  if (loading) {
    return (
      <div className="min-h-screen bg-light-surface flex items-center justify-center text-light-on-surface">
        <Loader2 className="animate-spin mr-2 text-light-primary" />
        <span className="text-light-on-surface-variant text-sm">Loading Floor Editor…</span>
      </div>
    );
  }

  const totalElements = rooms.length + walls.length + doors.length + nodes.length;
  const hasSelection = Boolean(selection.id || selection.ids?.size > 0);

  return (
    <div className="floor-studio fixed inset-0 overflow-hidden bg-light-surface-container-low text-light-on-surface font-body flex flex-col" inert={saving || undefined}>
      {/* Minimal Top CAD Bar */}
      <header className="relative z-30 h-14 bg-white border-b border-light-outline-variant px-2.5 flex items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => leaveFloor(`/admin?building=${buildingId}&org=${floorOrg}`)}
            aria-label="Back to building floors"
            className="inline-flex items-center justify-center w-9 h-9 rounded-full hover:bg-light-surface-container-low text-light-on-surface cursor-pointer shrink-0"
          >
            <ArrowLeft size={19} />
          </button>

          {/* Floor Switcher Pill */}
          <div className="relative min-w-0">
            <button
              type="button"
              onClick={() => {
                setShowFloorPicker((v) => !v);
                setShowValidationDrawer(false);
              }}
              className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-full bg-light-surface-container border border-light-outline-variant text-xs font-semibold text-light-on-surface max-w-[155px] sm:max-w-[220px] cursor-pointer"
            >
              <span className="truncate">{floorData?.name || 'Floor Editor'}</span>
              <ChevronDown size={14} className="text-light-on-surface-variant shrink-0" />
            </button>

            {showFloorPicker && (
              <div className="absolute top-full left-0 mt-1.5 bg-white border border-light-outline-variant rounded-2xl p-1.5 min-w-[200px] z-50 shadow-xl">
                {allFloors.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setShowFloorPicker(false);
                      leaveFloor(`/admin/buildings/${buildingId}/floors/${f.id}/editor`);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                      f.id === floorId
                        ? 'bg-light-on-primary-container text-light-primary font-semibold'
                        : 'text-light-on-surface hover:bg-light-surface-container-low'
                    }`}
                  >
                    L{f.level} · {f.name}
                  </button>
                ))}
                <div className="border-t border-light-outline-variant mt-1 pt-1 sm:hidden">
                  <button
                    type="button"
                    onClick={() => {
                      setShowFloorPicker(false);
                      leaveFloor(`/admin/buildings/${buildingId}/floors/${floorId}/print-qrs`);
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-light-primary hover:bg-light-surface-container-low flex items-center gap-1.5 cursor-pointer"
                  >
                    <QrCode size={14} /> Print QR Anchors
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Floor-Below Underlay Toggle */}
          {belowFloorData && (
            <button
              type="button"
              onClick={() => setLayers((prev) => ({ ...prev, belowFloor: prev.belowFloor === false }))}
              aria-pressed={layers.belowFloor !== false}
              title={`Toggle ${belowFloorData.floor.name} underlay`}
              aria-label={`Toggle ${belowFloorData.floor.name} underlay`}
              className={`w-9 h-9 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                layers.belowFloor !== false
                  ? 'bg-light-on-primary-container border-light-primary/30 text-light-primary'
                  : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface-variant'
              }`}
            >
              <Layers size={17} />
            </button>
          )}

          {/* Graph Validation Status Pill */}
          <div className="relative">
            <button
              id="graph-validation-badge"
              type="button"
              onClick={() => {
                setShowValidationDrawer((prev) => !prev);
                setShowFloorPicker(false);
              }}
              className={`inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                graphValidation.warnings.length === 0
                  ? 'bg-success text-white'
                  : 'bg-light-secondary-container text-light-on-secondary-container border border-light-secondary/40'
              }`}
              title="Click to view corridor graph connectivity & reachability checks"
            >
              {graphValidation.warnings.length === 0 ? (
                <>
                  <CheckCircle2 size={14} />
                  <span>Valid</span>
                </>
              ) : (
                <>
                  <AlertTriangle size={14} />
                  <span>{graphValidation.warnings.length}</span>
                </>
              )}
            </button>

            {showValidationDrawer && (
              <div
                id="graph-validation-drawer"
                className="absolute top-full right-0 mt-2 bg-white border border-light-outline-variant rounded-2xl p-3 w-[min(340px,92vw)] z-50 shadow-xl"
              >
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-light-outline-variant">
                  <span className="font-headline text-xs font-bold uppercase tracking-wider text-light-on-surface-variant">
                    Graph Validation
                  </span>
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                      graphValidation.warnings.length === 0
                        ? 'bg-light-on-primary-container text-light-primary'
                        : 'bg-light-secondary-container text-light-on-secondary-container'
                    }`}
                  >
                    {graphValidation.warnings.length === 0
                      ? 'All Clear'
                      : `${graphValidation.warnings.length} issue${graphValidation.warnings.length > 1 ? 's' : ''}`}
                  </span>
                </div>

                {graphValidation.warnings.length === 0 ? (
                  <div className="py-4 text-center text-xs text-light-on-surface-variant">
                    <CheckCircle2 size={22} className="mx-auto text-success mb-1.5" />
                    All spaces are reachable and the corridor network is connected.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                    {graphValidation.warnings.map((w) => (
                      <div
                        key={w.id}
                        className="p-2.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-light-secondary">
                            <AlertTriangle size={13} className="shrink-0" />
                            <span>{w.title}</span>
                          </div>
                          {w.elementId && (
                            <button
                              type="button"
                              onClick={() => {
                                handleSelect({ type: w.elementType || 'room', id: w.elementId });
                                setShowValidationDrawer(false);
                              }}
                              className="text-[10px] px-2 py-0.5 rounded-full bg-light-primary text-white font-semibold cursor-pointer"
                            >
                              Focus
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-light-on-surface-variant mt-1 leading-relaxed">
                          {w.message}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Simulate Route Pill */}
          <button
            id="simulate-route-btn"
            type="button"
            onClick={() => {
              setOptionsOpen(false);
              setShowRouteModal(!showRouteModal);
              setShowValidationDrawer(false);
              if (!simulatedRoute && allBuildingRooms.length > 0) {
                const curFlId = floorId;
                const otherFl = allFloors.find((f) => f.id !== curFlId);
                const curRooms = allBuildingRooms.filter((r) => r.floor_id === curFlId);
                const otherRooms = otherFl ? allBuildingRooms.filter((r) => r.floor_id === otherFl.id) : [];

                const s = { floorId: curFlId, type: 'room', id: curRooms[0]?.id || '' };
                const e = { floorId: otherFl?.id || curFlId, type: 'room', id: otherRooms[0]?.id || curRooms[1]?.id || '' };
                setRouteStart(s);
                setRouteEnd(e);
                handleComputeRoute(s, e);
              }
            }}
            aria-label="Simulate route"
            title="Simulate and verify multi-floor pathfinding"
            className={`inline-flex items-center justify-center gap-1 min-h-[34px] px-2.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer ${
              showRouteModal || (simulatedRoute && !simulatedRoute.error)
                ? 'bg-light-secondary-container border-light-secondary text-light-on-secondary-container'
                : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface hover:bg-light-surface-container'
            }`}
          >
            <Route size={16} />
            <span className="hidden md:inline">
              {simulatedRoute && !simulatedRoute.error ? `${simulatedRoute.totalNodes} Nodes` : 'Simulate'}
            </span>
          </button>

          {/* Desktop Print QRs Button */}
          <button
            type="button"
            onClick={() => leaveFloor(`/admin/buildings/${buildingId}/floors/${floorId}/print-qrs`)}
            className="hidden sm:inline-flex items-center gap-1 min-h-[34px] px-3 rounded-full bg-light-surface-container-low border border-light-outline-variant text-xs font-semibold text-light-on-surface hover:bg-light-surface-container cursor-pointer"
          >
            <QrCode size={14} className="text-light-primary" />
            <span>Print QRs</span>
          </button>

          {/* Primary Save Button */}
          <button
            id="save-map-button"
            data-testid="save-map-button"
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1 min-h-[36px] px-3.5 rounded-full bg-light-primary hover:bg-light-primary-container text-white font-label text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
          >
            {saving ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                <span>Saving…</span>
              </>
            ) : saveSuccessNotice ? (
              <>
                <CheckCircle2 size={14} />
                <span>Saved</span>
              </>
            ) : (
              <>
                <Save size={14} />
                <span>{hasUnsavedChanges ? 'Save*' : 'Save'}</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Canvas Floating Scale & Quick Triggers */}
      <div className="fixed top-16 left-3 right-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
        {floorData?.real_width_m ? (
          <button
            type="button"
            onClick={() => setCurrentTool('scale')}
            title="Click to recalibrate scale"
            className="pointer-events-auto font-mono text-xs px-3 py-1.5 rounded-full bg-white border border-light-outline-variant text-light-on-surface tabular-nums shadow-sm hover:border-light-primary cursor-pointer"
          >
            {pixelsPerMeter.toFixed(0)} px/m
          </button>
        ) : (
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCurrentTool('scale')}
              className="inline-flex items-center gap-1.5 text-xs bg-light-secondary-container text-light-on-secondary-container border border-light-secondary/40 px-3 py-1.5 rounded-full shadow-sm font-semibold cursor-pointer hover:bg-light-secondary-container/80"
            >
              <AlertTriangle size={13} /> Set scale
            </button>
            <span
              role="status"
              className="hidden sm:inline-flex items-center gap-1.5 text-xs bg-white/95 text-light-on-secondary-container border border-light-secondary/35 px-3 py-1.5 rounded-full shadow-sm"
            >
              No scale set — distances may be inaccurate. Run Set scale.
            </span>
          </div>
        )}

        <div className="flex items-center gap-1.5 pointer-events-auto">
          <button
            type="button"
            aria-pressed={elementsOpen}
            onClick={() => setElementsOpen((v) => !v)}
            className={`min-h-[34px] px-3 rounded-full border shadow-sm font-label text-xs font-semibold transition-colors cursor-pointer ${
              elementsOpen
                ? 'bg-light-primary text-white border-light-primary'
                : 'bg-white text-light-on-surface border-light-outline-variant hover:bg-light-surface-container-low'
            }`}
          >
            Elements ({totalElements})
          </button>
          {hasSelection && (
            <span className="min-h-[34px] px-3 inline-flex items-center rounded-full bg-light-secondary text-white shadow-sm font-label text-xs font-semibold">
              Inspecting
            </span>
          )}
        </div>
      </div>

      {/* Bottom CAD Tool Dock */}
      <MapToolbar
        roomType={roomType}
        setRoomType={setRoomType}
        currentTool={currentTool}
        setTool={(tool) => {
          setOptionsOpen(false);
          setCurrentTool(tool);
        }}
        nodeType={nodeType}
        setNodeType={setNodeType}
        onSave={handleSave}
        onUploadPlan={() => setShowBlueprintModal(true)}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        gridVisible={gridVisible}
        onToggleGrid={() => setGridVisible(!gridVisible)}
        gridSize={gridSize}
        onChangeGridSize={setGridSize}
        snapEnabled={snapEnabled}
        onToggleSnap={() => setSnapEnabled(!snapEnabled)}
        hasUnsavedChanges={hasUnsavedChanges}
        layers={layers}
        onToggleLayer={handleToggleLayer}
      />

      {/* Interactive Konva Canvas */}
      <div className="relative flex-1 min-h-0">
        <CanvasManager
          roomType={roomType}
          currentTool={currentTool}
          onSwitchTool={setCurrentTool}
          nodeType={nodeType}
          blueprintUrl={blueprintUrl}
          rooms={rooms}
          nodes={nodes}
          edges={edges}
          qrPoints={qrPoints}
          walls={walls}
          doors={doors}
          layers={layers}
          pixelsPerMeter={pixelsPerMeter}
          siteContext={siteContext}
          belowFloorData={layers.belowFloor !== false ? belowFloorData : null}
          lockedIds={lockedIds}
          hiddenIds={hiddenIds}
          selection={selection}
          onSelect={handleSelect}
          onRoomsChange={handleRoomsChange}
          onNodesChange={handleNodesChange}
          onEdgesChange={handleEdgesChange}
          onWallsChange={handleWallsChange}
          onDoorsChange={handleDoorsChange}
          onAddDoorWithSuggestion={handleAddDoorWithSuggestion}
          onScaleCalibrated={handleScaleCalibrated}
          onNodeQrClick={handleToggleQr}
          onDeleteSelected={handleDeleteSelected}
          onSplitEdgeAtPoint={handleSplitEdgeAtPoint}
          gridVisible={gridVisible}
          gridSize={gridSize}
          snapEnabled={snapEnabled}
          onRoomLiveUpdate={setLiveReshapingRoom}
          routeHighlightNodeIds={simulatedRoute?.path || []}
          warningEdgeIds={graphValidation.qrWarningEdgeIds}
          warningNodeIds={graphValidation.qrWarningNodeIds}
          walkCaptureState={{
            active: currentTool === 'walk',
            startAnchor: walkStartAnchor,
            facingAngle: walkFacingAngle,
            trailPoints: walkTrailPoints,
            waypoints: walkWaypoints,
            currentPos: walkCurrentPos,
            currentHeading: walkCurrentHeading,
            phase: walkPhase,
            useDriftCorrection: walkUseDriftCorrection,
            correctedData: walkCorrectedData,
            snappedEndNode: walkSnappedEndNode,
          }}
          onWalkAnchorSelect={(anchor) => {
            if (walkPhase === 'setup') setWalkStartAnchor(anchor);
          }}
        />
      </div>

      {/* Unified Element Properties Inspector Panel */}
      <ElementPropertiesPanel
        lockedIds={lockedIds}
        onToggleLock={toggleLockId}
        selection={selection}
        rooms={liveReshapingRoom ? rooms.map((r) => (r.id === liveReshapingRoom.id ? { ...r, shape_data: liveReshapingRoom.shape_data } : r)) : rooms}
        nodes={nodes}
        edges={edges}
        qrPoints={qrPoints}
        walls={walls}
        doors={doors}
        pixelsPerMeter={pixelsPerMeter}
        allFloors={allFloors}
        allBuildingNodes={allBuildingNodes}
        floorConnectors={floorConnectors}
        currentFloorId={floorId}
        onCreateConnector={handleCreateConnector}
        onDeleteConnector={handleDeleteConnector}
        onUpdateRoom={(updatedRoom) => {
          pushState((prev) => {
            const nextRooms = prev.rooms.map((r) => (r.id === updatedRoom.id ? updatedRoom : r));
            const ensured = ensureShaftWaypoints(
              nextRooms,
              prev.nodes,
              prev.doors,
              prev.walls,
              () => crypto.randomUUID(),
            );
            return { ...prev, rooms: ensured.rooms, nodes: ensured.nodes };
          }, 'Update room properties');
        }}
        onDeleteRoom={handleDeleteRoom}
        onUpdateNode={(updatedNode) => {
          pushState((prev) => ({
            ...prev,
            nodes: prev.nodes.map((n) => (n.id === updatedNode.id ? updatedNode : n)),
          }), 'Update node properties');
        }}
        onDeleteNode={handleDeleteNode}
        onDeleteEdge={handleDeleteEdge}
        onUpdateWall={(updatedWall) => {
          if (lockedIds.has(updatedWall.id)) return;
          pushState((prev) => ({
            ...prev,
            walls: (prev.walls || []).map((w) => (w.id === updatedWall.id ? updatedWall : w)),
          }), 'Update wall properties');
        }}
        onDeleteWall={handleDeleteWall}
        onUpdateDoor={(updatedDoor) => {
          if (lockedIds.has(updatedDoor.id)) return;
          pushState((prev) => ({
            ...prev,
            doors: (prev.doors || []).map((d) => (d.id === updatedDoor.id ? updatedDoor : d)),
          }), 'Update door properties');
        }}
        onDeleteDoor={handleDeleteDoor}
        onAddNodeAtDoor={(door) => {
          const parentWall = (walls || []).find((w) => w.id === door.wall_id);
          if (!parentWall) return;
          const t = door.position_along_wall;
          const doorX = parentWall.x1 + t * (parentWall.x2 - parentWall.x1);
          const doorY = parentWall.y1 + t * (parentWall.y2 - parentWall.y1);
          const newNode = {
            id: crypto.randomUUID(),
            floor_id: floorId,
            x: Math.round(doorX),
            y: Math.round(doorY),
            type: 'room_door',
          };
          pushState((prev) => ({
            ...prev,
            nodes: [...prev.nodes, newNode],
          }), 'Add corridor node at door');
        }}
        onDeleteSelected={handleDeleteSelected}
        onToggleQr={handleToggleQr}
        onClose={() => setSelection({ type: null, id: null, ids: new Set(), items: [] })}
      />

      {elementsOpen && (
        <ElementsListPanel
          rooms={rooms}
          walls={walls}
          doors={doors}
          nodes={nodes}
          pixelsPerMeter={pixelsPerMeter}
          selection={selection}
          lockedIds={lockedIds}
          hiddenIds={hiddenIds}
          onSelect={(sel) => {
            setSelection({ type: sel.type, id: sel.id, ids: new Set([sel.id]), items: [] });
            if (window.innerWidth < 768) {
              setElementsOpen(false);
            }
          }}
          onToggleLock={toggleLockId}
          onToggleHide={toggleHideId}
          onClose={() => setElementsOpen(false)}
        />
      )}

      {/* Floating Prompt: Add Corridor Node at Door */}
      {doorNodeSuggestion && (
        <div className="floor-door-prompt fixed bottom-20 right-4 z-40 bg-white border border-light-outline-variant rounded-2xl p-3.5 shadow-xl flex items-center gap-3 animate-fadeIn">
          <div className="flex items-center gap-2.5">
            <DoorOpen size={19} className="text-light-primary" />
            <div>
              <div className="text-xs font-semibold text-light-on-surface">Door Placed</div>
              <div className="text-[11px] text-light-on-surface-variant">Add a corridor waypoint at this door?</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleAcceptDoorNode}
              className="px-3 py-1.5 bg-light-primary hover:bg-light-primary-container text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer"
            >
              Add Node
            </button>
            <button
              type="button"
              onClick={handleDismissDoorNode}
              className="px-2.5 py-1.5 bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface-variant rounded-xl text-xs font-medium transition-colors cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Walk-to-Draw Mobile-First Path Capture Floating Panel */}
      {currentTool === 'walk' && <WalkCapturePanel
        active={currentTool === 'walk'}
        startAnchor={walkStartAnchor}
        facingAngle={walkFacingAngle}
        onSetFacingAngle={setWalkFacingAngle}
        calibrated={floorData?.real_width_m > 0 && floorData?.map_width > 0}
        pixelsPerMeter={pixelsPerMeter}
        existingNodes={nodes}
        onUpdateTrail={(trail, wps, pos, heading, extra) => {
          setWalkTrailPoints(trail);
          setWalkWaypoints(wps);
          setWalkCurrentPos(pos);
          setWalkCurrentHeading(heading);
          if (extra) {
            if (extra.phase) setWalkPhase(extra.phase);
            if (extra.correctedData !== undefined) setWalkCorrectedData(extra.correctedData);
            if (extra.snappedEndNode !== undefined) setWalkSnappedEndNode(extra.snappedEndNode);
            if (extra.useDriftCorrection !== undefined) setWalkUseDriftCorrection(extra.useDriftCorrection);
          }
        }}
        onCommitPath={handleCommitWalkPath}
        onCancel={() => {
          setCurrentTool('select');
          setWalkStartAnchor(null);
          setWalkTrailPoints([]);
          setWalkWaypoints([]);
          setWalkCurrentPos(null);
          setWalkPhase('setup');
          setWalkCorrectedData(null);
          setWalkSnappedEndNode(null);
        }}
      />}

      {/* Scale Calibration Dialog */}
      {calibrationPts && (
        <ScaleCalibrationModal
          pixelDistance={Math.hypot(
            calibrationPts[2] - calibrationPts[0],
            calibrationPts[3] - calibrationPts[1]
          )}
          onConfirm={handleConfirmScale}
          onCancel={() => {
            setCalibrationPts(null);
            setCurrentTool('select');
          }}
        />
      )}

      {/* Blueprint Image Dialog */}
      {showBlueprintModal && (
        <BlueprintUploadModal
          currentUrl={blueprintUrl}
          onConfirm={handleConfirmBlueprint}
          onCancel={() => setShowBlueprintModal(false)}
        />
      )}

      {/* Route Simulation / Multi-Floor Pathfinding Modal */}
      {showRouteModal && (
        <div id="route-simulation-modal" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white border border-light-outline-variant rounded-2xl w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col max-h-[88vh]">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-light-outline-variant bg-light-surface">
              <div className="flex items-center gap-2">
                <Compass className="w-5 h-5 text-light-primary" />
                <h3 className="font-headline font-bold text-light-on-surface text-base">Multi-Floor Route Simulator</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRouteModal(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-5 overflow-y-auto flex-1">
              {/* Origin and Destination pickers */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Start Location Card */}
                <div className="p-4 rounded-2xl bg-light-surface-container-low border border-light-outline-variant space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-light-primary uppercase tracking-wider">Start Origin</span>
                    <span className="text-[11px] text-light-on-surface-variant">Step 1</span>
                  </div>
                  <div>
                    <label className="text-[11px] text-light-on-surface-variant block mb-1 font-medium">Floor</label>
                    <select
                      value={routeStart.floorId || floorId}
                      onChange={(e) => {
                        const newFl = e.target.value;
                        const flRooms = allBuildingRooms.filter((r) => r.floor_id === newFl);
                        const s = { floorId: newFl, type: 'room', id: flRooms[0]?.id || '' };
                        setRouteStart(s);
                        handleComputeRoute(s, routeEnd);
                      }}
                      className="w-full text-xs px-3 py-2 bg-white border border-light-outline-variant rounded-xl text-light-on-surface outline-none focus:border-light-primary"
                    >
                      {allFloors.map((f) => (
                        <option key={f.id} value={f.id}>{f.name} (Level {f.level})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-light-on-surface-variant block mb-1 font-medium">Space</label>
                    <select
                      value={routeStart.id}
                      onChange={(e) => {
                        const s = { ...routeStart, id: e.target.value };
                        setRouteStart(s);
                        handleComputeRoute(s, routeEnd);
                      }}
                      className="w-full text-xs px-3 py-2 bg-white border border-light-outline-variant rounded-xl text-light-on-surface outline-none focus:border-light-primary"
                    >
                      <option value="">Select Starting Space…</option>
                      {allBuildingRooms
                        .filter((r) => r.floor_id === (routeStart.floorId || floorId))
                        .map((r) => (
                          <option key={r.id} value={r.id}>{r.name}</option>
                        ))}
                    </select>
                  </div>
                </div>

                {/* Destination Location Card */}
                <div className="p-4 rounded-2xl bg-light-surface-container-low border border-light-outline-variant space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-light-secondary uppercase tracking-wider">Destination</span>
                    <span className="text-[11px] text-light-on-surface-variant">Final Target</span>
                  </div>
                  <div>
                    <label className="text-[11px] text-light-on-surface-variant block mb-1 font-medium">Floor</label>
                    <select
                      value={routeEnd.floorId}
                      onChange={(e) => {
                        const newFl = e.target.value;
                        const flRooms = allBuildingRooms.filter((r) => r.floor_id === newFl);
                        const endObj = { floorId: newFl, type: 'room', id: flRooms[0]?.id || '' };
                        setRouteEnd(endObj);
                        handleComputeRoute(routeStart, endObj);
                      }}
                      className="w-full text-xs px-3 py-2 bg-white border border-light-outline-variant rounded-xl text-light-on-surface outline-none focus:border-light-primary"
                    >
                      {allFloors.map((f) => (
                        <option key={f.id} value={f.id}>{f.name} (Level {f.level})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-light-on-surface-variant block mb-1 font-medium">Space</label>
                    <select
                      value={routeEnd.id}
                      onChange={(e) => {
                        const endObj = { ...routeEnd, id: e.target.value };
                        setRouteEnd(endObj);
                        handleComputeRoute(routeStart, endObj);
                      }}
                      className="w-full text-xs px-3 py-2 bg-white border border-light-outline-variant rounded-xl text-light-on-surface outline-none focus:border-light-primary"
                    >
                      <option value="">Select Destination Space…</option>
                      {allBuildingRooms
                        .filter((r) => r.floor_id === routeEnd.floorId)
                        .map((r) => (
                          <option key={r.id} value={r.id}>{r.name}</option>
                        ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Route Computation Results */}
              {simulatedRoute && (
                <div className="space-y-4">
                  {simulatedRoute.error ? (
                    <div className="p-4 rounded-2xl bg-light-secondary-container border border-light-secondary/40 text-light-on-secondary-container text-xs flex items-center gap-2">
                      <AlertTriangle size={16} className="shrink-0" />
                      <span>{simulatedRoute.error}</span>
                    </div>
                  ) : (
                    <>
                      {/* Summary Badges */}
                      <div className="flex flex-wrap items-center gap-2 p-3 rounded-2xl bg-light-surface-container-low border border-light-outline-variant text-xs">
                        <span className="px-2.5 py-1 rounded-full bg-light-primary text-white font-semibold">
                          ✓ {simulatedRoute.totalNodes} Nodes
                        </span>
                        {simulatedRoute.crossesFloors ? (
                          <span className="px-2.5 py-1 rounded-full bg-light-on-primary-container text-light-primary font-semibold">
                            Crosses {simulatedRoute.floorSegments.length} Floors via {simulatedRoute.connectorsUsed?.map((c) => c.type.toUpperCase()).join(', ') || 'STAIRS'}
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-full bg-light-surface-container text-light-on-surface font-semibold">
                            Single Floor Route
                          </span>
                        )}
                        <span className="text-light-on-surface-variant ml-auto text-[11px]">
                          Highlighted on canvas
                        </span>
                      </div>

                      {/* Turn-by-Turn Path Sequence */}
                      <div id="route-node-sequence-list" className="rounded-2xl bg-light-surface-container-low border border-light-outline-variant p-3 max-h-[240px] overflow-y-auto space-y-1.5">
                        <div className="text-[11px] font-bold text-light-on-surface-variant uppercase tracking-wider mb-2">
                          Turn-by-Turn Path Sequence:
                        </div>
                        {simulatedRoute.pathNodes?.map((n, idx) => {
                          const fl = allFloors.find((f) => f.id === n.floor_id);
                          const prev = idx > 0 ? simulatedRoute.pathNodes[idx - 1] : null;
                          const crossesHere = prev && prev.floor_id !== n.floor_id;

                          return (
                            <div key={n.id} className="space-y-1.5">
                              {crossesHere && (
                                <div className="p-2.5 rounded-xl bg-light-secondary-container border border-light-secondary/40 text-light-on-secondary-container text-xs font-bold flex items-center gap-2 my-1">
                                  <ArrowRight size={15} />
                                  <span>CROSS-FLOOR CONNECTOR: {allFloors.find(f => f.id === prev.floor_id)?.name || 'Floor 1'} → {fl?.name || 'Floor 2'}</span>
                                </div>
                              )}
                              <div className={`p-2 rounded-xl text-xs flex items-center justify-between ${
                                n.floor_id === floorId ? 'bg-light-on-primary-container/60 border border-light-primary/30 text-light-primary' : 'bg-white border border-light-outline-variant text-light-on-surface-variant'
                              }`}>
                                <div className="flex items-center gap-2">
                                  <span className="w-5 h-5 rounded-full bg-light-surface-container text-light-on-surface flex items-center justify-center text-[10px] font-bold">
                                    {idx + 1}
                                  </span>
                                  <span className="font-semibold text-light-on-surface">
                                    {n.type === 'stairs' ? 'Stairs Node' : n.type === 'lift' ? 'Lift Node' : n.type === 'room_door' ? 'Door Node' : 'Corridor Node'}
                                  </span>
                                  <span className="text-[11px] text-light-on-surface-variant">
                                    ({fl?.name || 'Floor'})
                                  </span>
                                </div>
                                <span className="text-[10px] font-mono text-light-on-surface-variant">
                                  {n.id.slice(0, 8)} · ({Math.round(n.x)}, {Math.round(n.y)})
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Quick Floor View Switches */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs text-light-on-surface-variant">Switch Floor:</span>
                          {simulatedRoute.floorSegments?.map((seg) => (
                            <button
                              key={seg.floorId}
                              type="button"
                              onClick={() => {
                                leaveFloor(`/admin/buildings/${buildingId}/floors/${seg.floorId}/editor`);
                              }}
                              className={`text-xs px-3 py-1.5 rounded-full font-semibold border cursor-pointer transition-colors ${
                                seg.floorId === floorId
                                  ? 'bg-light-primary text-white border-light-primary'
                                  : 'bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface border-light-outline-variant'
                              }`}
                            >
                              {seg.floorName}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => setSimulatedRoute(null)}
                          className="text-xs text-light-error font-semibold hover:underline cursor-pointer"
                        >
                          Clear Route
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
