import WalkReadings from '../../components/map/WalkReadings';
import { useWalkingScreen } from '../../lib/useWalkingScreen';
import {
  useWalkingStepLength,
  STRIDE_BOUNDS,
  estimateStrideFromHeight,
  computeWalkCalibratedStride,
} from '../../lib/useWalkingStepLength';
import WalkCalibration from '../../components/map/WalkCalibration';
import PhoneMotionCheck from '../../components/map/PhoneMotionCheck';
import { BrandLogo } from '../../components/ui/BrandMark';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  DoorOpen,
  Footprints,
  Layers,
  Map as MapIcon,
  MapPin,
  Minus,
  Plus,
  QrCode,
  Route,
  Search,
  X,
} from 'lucide-react';
import CompoundMap from '../../components/map/CompoundMap';
import VisitorMap from '../../components/map/VisitorMap';
import QRScanner from '../../components/scanner/QRScanner';
import { supabase } from '../../lib/supabase';
import {
  findNodeByQrInOrgData,
  validateQrInput,
  getFloorDataFromOrgData,
  loadOrgDataOfflineFirst,
  listenNetworkStatus,
} from '../../lib/offlineCache';
import {
  diagnoseRouteFailure,
  groundFloor,
  isWalkway,
  makeVenue,
  outdoorLayer,
  pinOnNetwork,
  routeVenue,
} from '../../lib/compound';
import { PositionTracker, mapBearing } from '../../lib/positioning';
import { GpsPdrFusion } from '../../lib/gpsFusion';
import {
  detectWifiCapabilities,
  requestWifiPermission,
  startWifiWatch,
} from '../../lib/wifiPositioning';
import {
  DEFAULT_FLOOR_PPM,
  projectFloorPointToSite,
  projectGroundFloorRouteToSite,
} from '../../lib/buildingFootprint';
import '../../atlas.css';

const EMPTY = [];

function floorBadge(f) {
  const n = (f.name || '').toLowerCase();
  if (f.level === 0 || n.includes('ground')) return 'G';
  if (f.level != null) return f.level > 0 ? `F${f.level}` : `B${Math.abs(f.level)}`;
  return (f.name || '?').slice(0, 3).toUpperCase();
}

function estimateWalkMins(metres) {
  if (!Number.isFinite(metres) || metres <= 0) return null;
  return Math.max(1, Math.round(metres / 72));
}

export default function OrgVisitorPage() {
  const { orgSlug } = useParams();
  const [params] = useSearchParams();
  if (params.get('check') === 'motion') {
    return <PhoneMotionCheck mapUrl={'/' + encodeURIComponent(orgSlug)} />;
  }
  return <VenueView key={orgSlug} slug={orgSlug} />;
}

function VenueView({ slug }) {
  const [params] = useSearchParams();
  const loc = params.get('loc');
  const debugMode = params.get('debug') === '1';
  const turnCorrectionEnabled = params.get('turnCorrection') !== '0';
  const [debugCheckpoints, setDebugCheckpoints] = useState([]);
  const [debugCopied, setDebugCopied] = useState(false);
  const [data, setData] = useState(null);
  const [layer, setLayer] = useState(null);
  const [error, setError] = useState('');
  const [cached, setCached] = useState(false);
  const [cacheInfo, setCacheInfo] = useState({
    cachedAt: null,
    stale: false,
    refreshing: false,
    refreshFailed: false,
    updated: false,
  });
  const [reloadToken, setReloadToken] = useState(0);
  const pendingRefreshRef = useRef(null);
  const sessionActiveRef = useRef(false);
  const locAppliedRef = useRef(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [selected, setSelected] = useState(null);
  const [from, setFrom] = useState(null);
  const [to, setTo] = useState(null);
  const [avoidStairs, setAvoidStairs] = useState(false);
  const [avoidLift, setAvoidLift] = useState(false);
  const [routeMode, setRouteMode] = useState('auto');
  const [scanner, setScanner] = useState(false);
  const [notice, setNotice] = useState('');
  const [anchor, setAnchor] = useState(null);
  const [live, setLive] = useState(null);
  const [tracking, setTracking] = useState(false);
  const [searchGroup, setSearchGroup] = useState('All');
  const [alignment, setAlignment] = useState(null);
  const [focusBuildingId, setFocusBuildingId] = useState(null);
  const [focusNonce, setFocusNonce] = useState(0);
  const [routeFocusNonce, setRouteFocusNonce] = useState(0);
  const [originFocusNonce, setOriginFocusNonce] = useState(0);
  const [walkPromptOpen, setWalkPromptOpen] = useState(false);
  const [sheetState, setSheetState] = useState('default'); // 'peek' | 'default' | 'expanded'
  const [sheetDragHeight, setSheetDragHeight] = useState(null);
  const sheetDragRef = useRef(null);
  const [stride, setStride] = useWalkingStepLength();
  const [calMode, setCalMode] = useState('height'); // 'height' | 'walk'
  const [calHeightCm, setCalHeightCm] = useState('170');
  const [calDistanceM, setCalDistanceM] = useState('10');
  const [calWalkActive, setCalWalkActive] = useState(false);
  const [calWalkSteps, setCalWalkSteps] = useState(0);
  const [calNote, setCalNote] = useState('');
  const calTrackerRef = useRef(null);
  const calStartStepsRef = useRef(0);
  const [wifiAssist, setWifiAssist] = useState(false);
  const [wifiStatusMsg, setWifiStatusMsg] = useState('');
  const [gpsStatusMsg, setGpsStatusMsg] = useState('');
  const gpsFusionRef = useRef(null);
  const gpsCompassRef = useRef({ calibrated: false, mapNorthDeg: 0 });
  const wifiCapabilities = useMemo(() => detectWifiCapabilities(), []);
  const tracker = useRef(null);

  useEffect(() => () => calTrackerRef.current?.stop(), []);

  useWalkingScreen(tracking && live?.status !== 'paused');
  useEffect(() => listenNetworkStatus(setOnline), []);

  useEffect(() => {
    sessionActiveRef.current = Boolean(anchor || tracking);
  }, [anchor, tracking]);

  useEffect(() => {
    let active = true;
    locAppliedRef.current = null;
    pendingRefreshRef.current = null;
    loadOrgDataOfflineFirst(slug, supabase, {
      onRefresh: (fresh) => {
        if (!active || !fresh?.data) return;
        if (sessionActiveRef.current) {
          // Defer applying fresh map geometry while user is anchored or walking
          pendingRefreshRef.current = fresh.data;
          setCacheInfo((prev) => ({ ...prev, refreshing: false, refreshFailed: false, stale: false }));
          return;
        }
        setData(fresh.data);
        setCached(false);
        setCacheInfo({
          cachedAt: fresh.cachedAt,
          stale: false,
          refreshing: false,
          refreshFailed: false,
          updated: true,
        });
      },
      onRefreshError: () => {
        if (!active) return;
        setCacheInfo((prev) => ({ ...prev, refreshing: false, refreshFailed: true }));
      },
    })
      .then((r) => {
        if (!active) return;
        if (!r.data) throw Error('Connect once to download this map for offline use.');
        setData(r.data);
        setCached(r.fromCache);
        setCacheInfo({
          cachedAt: r.cachedAt || null,
          stale: Boolean(r.stale),
          refreshing: Boolean(r.fromCache && navigator.onLine),
          refreshFailed: false,
          updated: false,
        });
        setLayer((prev) => prev || (r.data.compounds?.length ? outdoorLayer(r.data.compounds[0].id) : null));
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [slug, reloadToken]);

  const venue = useMemo(() => (data ? makeVenue(data) : null), [data]);
  const anchorLevel = venue?.levels.find((level) => level.id === anchor?.floor_id);
  const anchorHasMeasuredScale = Boolean(
    anchorLevel?.id.startsWith('grounds/') || anchorLevel?.real_width_m > 0,
  );
  const anchorScale = anchorLevel?.id.startsWith('grounds/')
    ? 1
    : anchorLevel?.real_width_m > 0
      ? anchorLevel.map_width / anchorLevel.real_width_m
      : null;
  const measured = anchorHasMeasuredScale && Number.isFinite(anchorScale) && anchorScale > 0;

  const showLayerOrSiteZoom = useCallback(
    (targetLayerId) => {
      if (!targetLayerId) return;
      if (targetLayerId.startsWith('grounds/')) {
        setLayer(targetLayerId);
        return;
      }
      const targetFloor = data?.floors?.find((fl) => fl.id === targetLayerId);
      if (targetFloor && targetFloor.level === 0) {
        const bFeat = data?.features?.find(
          (f) => f.kind === 'building' && f.building_id === targetFloor.building_id,
        );
        if (bFeat) {
          setLayer(outdoorLayer(bFeat.compound_id));
          setFocusBuildingId(targetFloor.building_id);
          setFocusNonce((n) => n + 1);
          return;
        }
      }
      setFocusBuildingId(null);
      setLayer(targetLayerId);
    },
    [data],
  );

  const anchorAt = useCallback(
    (n, place) => {
      setAnchor({ ...n });
      setTracking(false);
      setAlignment(null);
      setLive(null);
      showLayerOrSiteZoom(n.floor_id);
      setSelected(null);
      setQuery('');
      setSearchOpen(false);
      setNotice('');
      setFrom(place || { nodeId: n.id, layer: n.floor_id, name: n.label || 'Scanned location' });
    },
    [showLayerOrSiteZoom],
  );

  useEffect(() => {
    if (!data || !loc || locAppliedRef.current === loc) return;
    locAppliedRef.current = loc;
    const node = data.nodes.find((n) => n.id === loc) || venue?.nodes.find((n) => n.id === loc);
    if (node) anchorAt(node);
    else {
      setNotice('This QR location is missing from this venue’s map. Pick a start point manually.');
      setSheetState((s) => (s === 'peek' ? 'default' : s));
    }
  }, [loc, data, venue, anchorAt]);

  const scan = useCallback(
    (value) => {
      setScanner(false);
      const res = validateQrInput(value, data, slug, venue?.nodes || []);
      if (res.ok && res.node) {
        const matchedPlace = venue?.places.find((p) => p.nodeId === res.node.id) || {
          id: res.node.id,
          nodeId: res.node.id,
          layer: res.node.floor_id,
          name: res.node.label || 'Scanned location',
          category: res.node.type || 'QR anchor',
        };
        anchorAt(res.node, matchedPlace);
        setSelected(matchedPlace);
        setSheetState((s) => (s === 'peek' ? 'default' : s));
      } else {
        setNotice(res.message || 'This QR code does not identify a location on this map.');
        setSheetState((s) => (s === 'peek' ? 'default' : s));
      }
    },
    [data, slug, venue, anchorAt],
  );

  const venueRef = useRef(null);
  venueRef.current = venue;

  useEffect(() => {
    const currentVenue = venueRef.current;
    if (!anchor || !currentVenue) return;
    const t = new PositionTracker({
      constrainToGraph: true,
      nodes: currentVenue.nodes.filter((n) => n.floor_id === anchor.floor_id),
      edges: currentVenue.edges,
      pixelsPerMeter: measured ? anchorScale : 1,
      scaleMeasured: anchorHasMeasuredScale,
      enableTurnCorrection: turnCorrectionEnabled,
    });
    tracker.current = t;
    const unsub = t.onUpdate((p) => setLive({ ...p, floor_id: anchor.floor_id }));
    t.reanchor(anchor.x, anchor.y, anchor.id, anchor.edgeNodes);
    setTracking(false);
    return () => {
      t.stop();
      unsub();
      tracker.current = null;
    };
  }, [anchor, anchorScale, measured, anchorHasMeasuredScale, turnCorrectionEnabled]);

  useEffect(() => {
    if (!anchor || !venue || !tracker.current) return;
    tracker.current.updateGraph(
      venue.nodes.filter((n) => n.floor_id === anchor.floor_id),
      venue.edges,
    );
  }, [venue, anchor]);

  useEffect(() => {
    tracker.current?.setStepLength(stride);
  }, [stride, anchor]);

  useEffect(() => {
    if (!tracking || !anchor || !tracker.current || !anchor.floor_id.startsWith('grounds/')) {
      setGpsStatusMsg('');
      gpsFusionRef.current = null;
      gpsCompassRef.current = { calibrated: false, mapNorthDeg: 0 };
      return undefined;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatusMsg('Browser location unavailable; using Motion + Compass.');
      return undefined;
    }
    const fusion = new GpsPdrFusion({ maxAccuracyMeters: 20, bearingDeg: 0 });
    gpsFusionRef.current = fusion;
    const t = tracker.current;
    const unsubPdr = t.onUpdate((s) => {
      fusion.updatePdr(s.rawX - anchor.x, s.rawY - anchor.y, s.walkedMetres);
      if (Number.isFinite(s.compassHeading)) {
        const mapNorthDeg = ((s.compassHeading - s.heading) % 360 + 360) % 360;
        gpsCompassRef.current = { calibrated: true, mapNorthDeg };
        fusion.setBearing(mapNorthDeg);
      }
    });
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (tracker.current !== t) return;
        const { latitude, longitude, accuracy } = pos.coords;
        if (!Number.isFinite(accuracy) || accuracy > 20) {
          setGpsStatusMsg(`Outdoor GPS+Wi-Fi warming up (±${Math.round(accuracy || 99)} m)…`);
          return;
        }
        const fused = fusion.addGpsFix({ latitude, longitude, accuracy });
        setGpsStatusMsg(`Outdoor GPS + OS Wi-Fi + Sensors (±${Math.round(accuracy)} m)`);
        if (fused && fusion.pdr.metres > 0 && gpsCompassRef.current.calibrated) {
          t.applyExternalFix({
            x: anchor.x + fused.x,
            y: anchor.y + fused.y,
            uncertaintyMeters: Math.max(3.5, accuracy * 0.65),
            mode: 'gps-wifi',
          });
        }
      },
      () => {
        if (tracker.current === t) {
          setGpsStatusMsg('Location permission declined; using Motion + Compass.');
        }
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 },
    );
    return () => {
      unsubPdr();
      navigator.geolocation.clearWatch(watchId);
      gpsFusionRef.current = null;
    };
  }, [tracking, anchor]);

  useEffect(() => {
    if (!wifiAssist || !tracking || !anchor || !tracker.current) return undefined;
    const surveyedAps = (data?.wifi_aps || []).filter((ap) => ap.floor_id === anchor.floor_id);
    if (!wifiCapabilities.nativeBridge) {
      setWifiStatusMsg(wifiCapabilities.platformNote);
      return undefined;
    }
    if (!surveyedAps.length) {
      setWifiStatusMsg('No Wi-Fi AP survey on this floor yet; using QR + motion.');
      return undefined;
    }
    setWifiStatusMsg('Wi-Fi assist active');
    return startWifiWatch({
      floorId: anchor.floor_id,
      surveyedAps,
      pixelsPerMeter: measured ? anchorScale : 1,
      onFix: (fix) => tracker.current?.applyWifiFix(fix),
      onStatus: (st) => {
        if (st === 'wifi-rtt') setWifiStatusMsg('Wi-Fi RTT assist active');
        else if (st === 'wifi-rssi') setWifiStatusMsg('Wi-Fi RSSI assist active');
        else if (st === 'error' || st === 'unavailable') {
          setWifiStatusMsg('Wi-Fi bridge unavailable; using QR + motion.');
        }
      },
    });
  }, [wifiAssist, tracking, anchor, data, measured, anchorScale, wifiCapabilities]);

  const floors = data?.floors || EMPTY;
  const compounds = data?.compounds || EMPTY;
  const features = data?.features || EMPTY;
  const floor = floors.find((f) => f.id === layer);
  const floorHasMeasuredScale = !floor || Boolean(floor.real_width_m > 0);
  const building = data?.buildings.find((b) => b.id === floor?.building_id);
  const footprint = features.find((f) => f.kind === 'building' && f.building_id === building?.id);
  const compound = compounds.find(
    (c) => outdoorLayer(c.id) === layer || c.id === footprint?.compound_id,
  );

  const floorMap = useMemo(
    () => (data && floor ? getFloorDataFromOrgData(data, floor.id) : null),
    [data, floor],
  );

  const [selectedEntranceId, setSelectedEntranceId] = useState(null);
  useEffect(() => {
    setSelectedEntranceId(null);
  }, [from?.id, to?.id]);

  const effectiveTo = useMemo(() => {
    if (!to || !selectedEntranceId || !to.entrancePlaces?.length) return to;
    const picked = to.entrancePlaces.find((ep) => ep.id === selectedEntranceId);
    return picked ? { ...to, nodeId: picked.nodeId, candidateNodeIds: [picked.nodeId] } : to;
  }, [to, selectedEntranceId]);

  const stairsRoute = useMemo(
    () => (venue && !avoidStairs ? routeVenue(venue, from, effectiveTo, { avoidStairs: false, avoidLift: true }) : null),
    [venue, from, effectiveTo, avoidStairs],
  );
  const liftRoute = useMemo(
    () => (venue && !avoidLift ? routeVenue(venue, from, effectiveTo, { avoidStairs: true, avoidLift: false }) : null),
    [venue, from, effectiveTo, avoidLift],
  );
  const defaultRoute = useMemo(
    () => (venue ? routeVenue(venue, from, effectiveTo, { avoidStairs, avoidLift }) : null),
    [venue, from, effectiveTo, avoidStairs, avoidLift],
  );

  const hasBothVerticalOptions =
    !avoidStairs &&
    !avoidLift &&
    Boolean(stairsRoute?.connectorsUsed?.some((c) => c.type === 'stairs')) &&
    Boolean(liftRoute?.connectorsUsed?.some((c) => c.type === 'lift' || c.type === 'elevator'));

  const route = useMemo(() => {
    if (avoidStairs && !avoidLift) return liftRoute || defaultRoute;
    if (avoidLift && !avoidStairs) return stairsRoute || defaultRoute;
    if (hasBothVerticalOptions && routeMode === 'lift') return liftRoute;
    if (hasBothVerticalOptions && routeMode === 'stairs') return stairsRoute;
    return defaultRoute;
  }, [avoidStairs, avoidLift, hasBothVerticalOptions, routeMode, liftRoute, stairsRoute, defaultRoute]);

  useEffect(() => {
    tracker.current?.setRouteHint(route?.path || []);
  }, [route, anchor]);

  const totalRouteMetres = (r) =>
    r?.floorSegments?.length && r.floorSegments.every((s) => Number.isFinite(s.metres))
      ? r.floorSegments.reduce((sum, seg) => sum + seg.metres, 0)
      : null;

  const entranceOptions = useMemo(() => {
    if (!venue || !from || !to?.entrancePlaces || to.entrancePlaces.length < 2) return [];
    const options = to.entrancePlaces
      .map((ep) => {
        const candidate = routeVenue(
          venue,
          from,
          { ...to, nodeId: ep.nodeId, candidateNodeIds: [ep.nodeId] },
          { avoidStairs, avoidLift },
        );
        if (!candidate) return null;
        const metres = totalRouteMetres(candidate);
        const seconds = metres !== null ? Math.max(10, Math.round(metres / 1.25)) : null;
        return { ...ep, metres, seconds };
      })
      .filter(Boolean)
      .sort((a, b) => (a.metres ?? Infinity) - (b.metres ?? Infinity));
    if (options.length < 2) return [];
    const baseSec = options[0].seconds;
    return options.map((opt, idx) => {
      const diffSec = baseSec !== null && opt.seconds !== null ? Math.max(0, opt.seconds - baseSec) : 0;
      const mins = opt.metres !== null ? estimateWalkMins(opt.metres) : null;
      const diffLabel =
        idx === 0
          ? 'Fastest'
          : diffSec >= 60
            ? `+${Math.round(diffSec / 60)} min`
            : diffSec >= 5
              ? `+${diffSec} s`
              : 'Similar';
      return { ...opt, mins, diffLabel };
    });
  }, [venue, from, to, avoidStairs, avoidLift]);

  const altRoute =
    hasBothVerticalOptions && routeMode === 'auto'
      ? route === stairsRoute
        ? liftRoute
        : stairsRoute
      : null;
  const altSegment = altRoute?.floorSegments.find((s) => s.floorId === layer);
  const routeMetres = totalRouteMetres(route);
  const [sectionIndex, setSectionIndex] = useState(0);
  const segment =
    route?.floorSegments[sectionIndex]?.floorId === layer
      ? route.floorSegments[sectionIndex]
      : route?.floorSegments.find((s) => s.floorId === layer);

  const floorNodes = useMemo(
    () =>
      floorMap
        ? [...floorMap.nodes, ...(segment?.nodes || EMPTY).filter((n) => n.id.startsWith('pin/'))]
        : EMPTY,
    [floorMap, segment],
  );

  const results = useMemo(() => {
    if (!venue) return EMPTY;
    const hasQuery = Boolean(query.trim());
    if (!hasQuery && !searchOpen) return EMPTY;
    const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return venue.places
      .filter((p) =>
        searchGroup === 'All' ||
        (searchGroup === 'Rooms'
          ? p.room
          : searchGroup === 'Buildings'
            ? p.category === 'Building'
            : !p.room && p.category !== 'Building'),
      )
      .filter((p) =>
        words.length === 0 ||
        words.every((w) => (p.name + ' ' + p.category + ' ' + p.detail).toLowerCase().includes(w)),
      )
      .slice(0, 35);
  }, [venue, query, searchGroup, searchOpen]);

  function openBuilding(id) {
    const f = groundFloor(floors.filter((fl) => fl.building_id === id));
    if (f) {
      setLayer(f.id);
      setNotice('');
    } else setNotice('No floors have been mapped for this building yet.');
  }

  function choose(p, open = true) {
    if (!p) return;
    setSelected(p);
    setQuery('');
    setSearchOpen(false);
    setNotice('');
    setSheetState((s) => (s === 'peek' ? 'default' : s));
    if (open && p.feature?.kind === 'building') {
      setLayer(p.layer);
      setFocusBuildingId(p.feature.building_id);
      setFocusNonce((n) => n + 1);
      return;
    }
    showLayerOrSiteZoom(p.layer);
  }

  function pin(point) {
    const radius = floor
      ? floor.real_width_m
        ? (5 * floor.map_width) / floor.real_width_m
        : 60
      : 5;
    const place = pinOnNetwork(venue, layer, point, radius);
    if (place) choose(place);
    else {
      setSelected(null);
      setNotice('Tap a mapped path or select a named place.');
    }
  }

  const endpoint = (p) => p?.pin || venue?.nodes.find((n) => n.id === p?.nodeId);

  function setEndpoint(start) {
    if (start) {
      const startPoint = endpoint(selected);
      if (to) {
        setFocusBuildingId(null);
        setRouteFocusNonce((n) => n + 1);
      }
      if (startPoint) {
        anchorAt(startPoint, selected);
      } else {
        setFrom(selected);
        setAnchor(null);
        setLive(null);
        setTracking(false);
      }
    } else {
      setTo(selected);
      setFocusBuildingId(null);
      if (from) {
        showLayerOrSiteZoom(from.layer);
        setRouteFocusNonce((n) => n + 1);
      }
    }
    setSectionIndex(0);
    setSelected(null);
    setNotice('');
    setSheetState((s) => (s === 'peek' ? 'default' : s));
  }

  const end = endpoint(to);
  const endFloor = floors.find((f) => f.id === end?.floor_id);
  const directionPoint = !tracking && live?.floor_id === anchor?.floor_id ? live : null;

  const walkingDirections = useMemo(() => {
    if (!anchor || !venue) return [];
    const point = directionPoint || anchor;
    const nodeId = directionPoint ? directionPoint.nodeId : anchor.id;
    const exits = new Set(point.edgeNodes || []);
    if (!exits.size) {
      for (const edge of venue.edges) {
        if (edge.from_node === nodeId) exits.add(edge.to_node);
        if (edge.to_node === nodeId) exits.add(edge.from_node);
      }
    }
    return venue.nodes
      .filter(
        (n) =>
          exits.has(n.id) &&
          n.floor_id === anchor.floor_id &&
          (n.x !== point.x || n.y !== point.y),
      )
      .map((n) => {
        const angle = Math.round(mapBearing(point, n)) % 360;
        const direction = ['Up', 'Upper right', 'Right', 'Lower right', 'Down', 'Lower left', 'Left', 'Upper left'][
          Math.round(angle / 45) % 8
        ];
        return { id: n.id, angle, label: n.label ? `${n.label} · ${direction}` : `${direction} · ${angle}°` };
      });
  }, [anchor, venue, directionPoint]);

  async function startWalking(heading) {
    const t = tracker.current;
    if (!t || heading == null) return;
    const permission = await PositionTracker.requestPermission();
    if (t !== tracker.current) return;
    if (!permission.granted) {
      setNotice('Motion access is unavailable. Allow motion sensors for this site, then try again.');
      return;
    }
    t.startWalk(heading);
    showLayerOrSiteZoom(anchor.floor_id);
    if (anchor.floor_id.startsWith('grounds/')) setOriginFocusNonce((n) => n + 1);
    setTracking(true);
    setWalkPromptOpen(false);
    setNotice('');
  }

  function chooseDirectionAgain() {
    tracker.current?.stop();
    setTracking(false);
    setAlignment(null);
  }

  const arrival =
    anchor &&
    live &&
    end &&
    route &&
    (live.nodeId === end.id ||
      live.edgeNodes?.includes(end.id) ||
      (to?.pin &&
        (to.pin.edgeNodes.includes(live.nodeId) ||
          to.pin.edgeNodes.every((id) => live.edgeNodes?.includes(id))))) &&
    live.floor_id === end.floor_id &&
    Math.hypot(live.x - end.x, live.y - end.y) <
      (endFloor?.real_width_m
        ? ((endFloor.map_width / endFloor.real_width_m) * stride) / 2
        : end.floor_id.startsWith('grounds/')
          ? stride / 2
          : 20);

  if (!data) {
    return (
      <div className="min-h-screen bg-light-surface text-light-on-surface font-body px-4 py-6 flex flex-col justify-between max-w-md mx-auto">
        <header className="flex items-center gap-2">
          <BrandLogo className="w-7 h-8 text-light-primary shrink-0" />
          <span className="font-headline text-[20px] font-semibold tracking-tight">IndoorNav</span>
        </header>
        <main className="my-auto rounded-2xl bg-white border border-light-outline-variant p-6 text-center flex flex-col gap-3">
          <h1 className="font-headline text-xl font-bold">Visitor map</h1>
          <p role="status" className="text-sm text-light-on-surface-variant">
            {error || 'Loading the grounds and floor plans…'}
          </p>
          {error && (
            <button
              type="button"
              onClick={() => {
                setError('');
                setReloadToken((n) => n + 1);
              }}
              className="btn-primary min-h-[44px]"
            >
              Try again
            </button>
          )}
        </main>
        <footer className="text-center">
          <Link to="/" className="text-sm font-semibold text-light-primary hover:underline">
            Back to directory
          </Link>
        </footer>
      </div>
    );
  }

  const listedBuildings = data.buildings.filter(
    (b) =>
      !compound ||
      features.some((f) => f.kind === 'building' && f.compound_id === compound.id && f.building_id === b.id) ||
      !features.some((f) => f.kind === 'building' && f.building_id === b.id),
  );

  const buildingFloors = building
    ? [...floors.filter((f) => f.building_id === building.id)].sort((a, b) => (b.level ?? 0) - (a.level ?? 0))
    : EMPTY;

  const layerName = (id) => venue.levels.find((l) => l.id === id)?.name || 'Map';

  const stairsMetres = totalRouteMetres(stairsRoute);
  const liftMetres = totalRouteMetres(liftRoute);
  const activeIsStairs = route === stairsRoute;
  const activeIsLift = route === liftRoute;

  const statusDotClass = !online ? 'bg-light-secondary' : cached ? 'bg-success' : 'bg-success';
  const statusLabel = !online
    ? 'Offline'
    : cached
      ? cacheInfo.refreshFailed
        ? 'Cached (sync failed)'
        : cacheInfo.refreshing
          ? 'Cached (updating)'
          : 'Cached'
      : cacheInfo.updated
        ? 'Updated'
        : 'Map ready';

  const showResultsDropdown = searchOpen || Boolean(query.trim());

  const adjustStride = (delta) => {
    setStride((prev) =>
      Math.round(Math.max(STRIDE_BOUNDS.min, Math.min(STRIDE_BOUNDS.max, prev + delta)) * 100) / 100,
    );
  };

  const hasFloorWifiSurvey = Boolean(
    anchor && (data?.wifi_aps || []).some((ap) => ap.floor_id === anchor.floor_id),
  );
  const showWifiAssistControl = Boolean(wifiCapabilities.nativeBridge && hasFloorWifiSurvey);
  const routeDiagnosis =
    !route && from && to ? diagnoseRouteFailure(venue, from, to, { avoidStairs, avoidLift }) : null;
  const receptionPlace =
    venue?.places.find((p) => /reception|help\s*desk|info/i.test(p.name || '')) || null;
  const trackingStatusLabel = !anchor
    ? null
    : !tracking
      ? 'Anchored'
      : live?.status === 'paused'
        ? 'Paused'
        : live?.status === 'missing'
          ? 'No sensor'
          : live?.needsQrRescan || live?.status === 'off-path'
            ? 'Low confidence'
            : 'Estimated';

  function renderPanelBody() {
    return (
      <div className="flex flex-col gap-3">
        {!floorHasMeasuredScale && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl bg-light-secondary-container/70 border border-light-secondary/35 px-3 py-2 text-xs text-light-on-secondary-container"
          >
            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-light-secondary" aria-hidden="true" />
            <span>Distances on this floor may be inaccurate.</span>
          </div>
        )}
        {live?.needsQrRescan && (tracking || live.walkedSinceAnchorMetres > 0 || live.status === 'off-path' || live.status === 'paused') && (
          <div
            role="status"
            className="flex items-center justify-between gap-2 rounded-xl bg-light-secondary-container/70 border border-light-secondary/35 px-3 py-2 text-xs text-light-on-secondary-container"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <AlertTriangle size={14} className="shrink-0 text-light-secondary" aria-hidden="true" />
              <span>Low confidence, scan the nearest QR code.</span>
            </span>
            <button
              type="button"
              onClick={() => setScanner(true)}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-light-primary text-white text-[11px] font-semibold cursor-pointer"
            >
              <QrCode size={12} /> Scan
            </button>
          </div>
        )}
        {notice && (
          <div role="status" className="rounded-xl bg-light-surface-container border border-light-outline-variant px-3 py-2 text-xs text-light-on-surface">
            {notice}
          </div>
        )}

        {/* Selected Place Details */}
        {selected && (
          <section className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3.5 flex flex-col gap-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <MapPin size={18} className="text-light-secondary shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <h2 className="font-headline text-base font-semibold text-light-on-surface truncate">
                    {selected.name}
                  </h2>
                  <p className="text-xs text-light-on-surface-variant truncate">
                    {selected.detail || layerName(selected.layer)} · {selected.category || 'Path location'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close place panel"
                onClick={() => setSelected(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-light-on-surface-variant hover:bg-white cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {selected.nodeId ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEndpoint(true)}
                  className="min-h-[42px] px-3 rounded-xl bg-white border border-light-outline-variant text-light-on-surface font-label text-xs font-semibold hover:bg-light-surface-container cursor-pointer"
                >
                  Start here
                </button>
                <button
                  type="button"
                  onClick={() => setEndpoint(false)}
                  className="min-h-[42px] px-3 rounded-xl bg-light-primary text-light-on-primary font-label text-xs font-semibold hover:bg-light-primary-container cursor-pointer"
                >
                  Directions here
                </button>
              </div>
            ) : (
              <p className="text-xs text-light-on-surface-variant">
                Walking access has not been mapped for this place yet.
              </p>
            )}
          </section>
        )}

        {/* Route Origin -> Destination + Dual Vertical Cards */}
        {(from || to) && (
          <section className="flex flex-col gap-2.5">
            {(arrival || (anchor && !to)) && (
              <div className="flex items-center gap-2 rounded-xl bg-light-on-primary-container px-3 py-2 text-xs font-semibold text-light-primary">
                <span className="w-6 h-6 rounded-full bg-light-primary text-white flex items-center justify-center shrink-0">
                  <Check size={14} />
                </span>
                <span>{arrival ? 'You have arrived at your destination' : 'Location anchored from QR / point'}</span>
              </div>
            )}

            <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3 flex items-start justify-between gap-2">
              <div className="flex flex-col gap-1.5 min-w-0 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-light-primary shrink-0" aria-hidden="true" />
                  <span className="text-light-on-surface-variant shrink-0">From:</span>
                  <span className="font-semibold text-light-on-surface truncate">
                    {from?.name || 'Choose a start'}
                  </span>
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <MapPin size={13} className="text-light-secondary shrink-0" aria-hidden="true" />
                  <span className="text-light-on-surface-variant shrink-0">To:</span>
                  <span className="font-semibold text-light-on-surface truncate">
                    {to?.name || 'Choose a destination'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFrom(null);
                  setTo(null);
                  setSelected(null);
                  setAnchor(null);
                  setLive(null);
                  setTracking(false);
                  if (pendingRefreshRef.current) {
                    setData(pendingRefreshRef.current);
                    pendingRefreshRef.current = null;
                    setCached(false);
                    setCacheInfo((prev) => ({
                      ...prev,
                      stale: false,
                      refreshing: false,
                      refreshFailed: false,
                      updated: true,
                    }));
                  }
                }}
                className="shrink-0 min-h-[34px] px-3 rounded-lg bg-white border border-light-outline-variant text-xs font-semibold text-light-on-surface hover:bg-light-surface-container cursor-pointer"
              >
                {arrival ? 'Done' : 'Clear'}
              </button>
            </div>

            {/* Dual Vertical Route Selector Cards */}
            {hasBothVerticalOptions ? (
              <div className="grid grid-cols-2 gap-2 items-stretch">
                <button
                  type="button"
                  aria-pressed={activeIsStairs}
                  onClick={() => setRouteMode(routeMode === 'stairs' ? 'auto' : 'stairs')}
                  className={`text-left p-2.5 rounded-xl flex flex-col justify-between gap-1 transition-colors cursor-pointer ${
                    activeIsStairs
                      ? 'bg-light-secondary-container border-2 border-light-secondary text-light-on-secondary-container'
                      : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface hover:border-light-primary'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-label text-xs font-semibold">Via Stairs</span>
                    <Layers size={14} className={activeIsStairs ? 'text-light-secondary' : 'text-light-on-surface-variant'} />
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    {estimateWalkMins(stairsMetres) !== null && (
                      <span className="font-headline text-base font-bold tabular-nums">
                        {estimateWalkMins(stairsMetres)} min
                      </span>
                    )}
                    <span className="font-mono text-xs tabular-nums opacity-85">
                      {stairsMetres !== null ? `${stairsMetres} m` : 'Mapped'}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  aria-pressed={activeIsLift}
                  onClick={() => setRouteMode(routeMode === 'lift' ? 'auto' : 'lift')}
                  className={`text-left p-2.5 rounded-xl flex flex-col justify-between gap-1 transition-colors cursor-pointer ${
                    activeIsLift
                      ? 'bg-light-secondary-container border-2 border-light-secondary text-light-on-secondary-container'
                      : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface hover:border-light-primary'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-label text-xs font-semibold">Via Lift</span>
                    <Layers size={14} className={activeIsLift ? 'text-light-primary' : 'text-light-on-surface-variant'} />
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    {estimateWalkMins(liftMetres) !== null && (
                      <span className="font-headline text-base font-bold tabular-nums">
                        {estimateWalkMins(liftMetres)} min
                      </span>
                    )}
                    <span className="font-mono text-xs tabular-nums opacity-85">
                      {liftMetres !== null ? `~${liftMetres} m est.` : 'Mapped'}
                    </span>
                  </div>
                </button>
              </div>
            ) : (
              routeMetres !== null && (
                <div className="flex items-center justify-between rounded-xl bg-light-secondary-container/70 border border-light-secondary/30 px-3 py-2 text-light-on-secondary-container">
                  <span className="flex items-center gap-1.5 font-label text-xs font-semibold">
                    <Route size={15} className="text-light-secondary" />
                    Est. route distance
                  </span>
                  <span className="font-mono text-xs font-semibold tabular-nums">
                    {estimateWalkMins(routeMetres) ? `~${estimateWalkMins(routeMetres)} min · ` : ''}~{routeMetres} m
                  </span>
                </div>
              )
            )}

            {/* Multi-entrance Route Switcher */}
            {route && entranceOptions.length > 1 && (
              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-light-on-surface-variant">
                  Entrances (tap to switch route)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {entranceOptions.map((opt) => {
                    const active = route.path?.[route.path.length - 1] === opt.nodeId;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setSelectedEntranceId(opt.id);
                          setSectionIndex(0);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-light-primary text-white border-light-primary'
                            : 'bg-white text-light-on-surface border-light-outline-variant hover:bg-light-surface-container-low'
                        }`}
                      >
                        {opt.name}
                        {opt.mins ? ` · ~${opt.mins} min` : ''}
                        {opt.metres !== null ? ` (${opt.metres} m)` : ''}
                        {` · ${opt.diffLabel}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Start Walking CTA (when route is ready) */}
            {anchor && route && !tracking && (
              <div className="flex flex-col gap-2">
                {!walkPromptOpen ? (
                  <button
                    type="button"
                    onClick={() => {
                      setFocusBuildingId(null);
                      showLayerOrSiteZoom(anchor.floor_id);
                      if (anchor.floor_id.startsWith('grounds/')) setOriginFocusNonce((n) => n + 1);
                      setWalkPromptOpen(true);
                    }}
                    className="w-full min-h-[42px] px-4 rounded-xl bg-light-primary text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm hover:bg-light-primary-container transition-colors cursor-pointer"
                  >
                    <Footprints size={16} aria-hidden="true" />
                    Start walking
                  </button>
                ) : (
                  <div className="rounded-xl bg-light-secondary-container/70 border border-light-secondary/35 p-3 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-light-on-secondary-container">
                        Hold phone straight &amp; pick your walking direction
                      </span>
                      <button
                        type="button"
                        onClick={() => setWalkPromptOpen(false)}
                        className="text-xs font-semibold text-light-on-surface-variant cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                    {!measured ? (
                      <p className="text-xs text-light-on-surface-variant">
                        This floor needs a measured scale before live walking distance can be shown.
                      </p>
                    ) : !walkingDirections.length ? (
                      <p className="text-xs text-light-on-surface-variant">
                        Move to a mapped path point to start live tracking.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {walkingDirections.map((d) => (
                          <button
                            type="button"
                            key={d.id}
                            onClick={() => startWalking(d.angle)}
                            className="min-h-[36px] px-3 rounded-lg bg-light-primary text-white text-xs font-semibold hover:bg-light-primary-container cursor-pointer"
                          >
                            Start · {d.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Accessibility Toggles */}
            <div className="flex items-center gap-4 px-0.5">
              <label className="inline-flex items-center gap-1.5 min-h-[34px] text-xs font-medium text-light-on-surface cursor-pointer">
                <input
                  type="checkbox"
                  checked={avoidStairs}
                  onChange={(e) => {
                    setAvoidStairs(e.target.checked);
                    if (e.target.checked) setRouteMode('auto');
                  }}
                  className="w-4 h-4 rounded accent-light-primary"
                />
                Avoid stairs
              </label>
              <label className="inline-flex items-center gap-1.5 min-h-[34px] text-xs font-medium text-light-on-surface cursor-pointer">
                <input
                  type="checkbox"
                  checked={avoidLift}
                  onChange={(e) => {
                    setAvoidLift(e.target.checked);
                    if (e.target.checked) setRouteMode('auto');
                  }}
                  className="w-4 h-4 rounded accent-light-primary"
                />
                Avoid lift
              </label>
            </div>

            {(!route && from && to) && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl bg-light-secondary-container/50 border border-light-secondary/35 p-2.5 flex flex-col gap-2"
              >
                <p className="text-xs text-light-on-secondary-container font-medium">
                  {routeDiagnosis?.message || 'No connected walking route is mapped between these places.'}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setFrom(null);
                      setSearchOpen(true);
                    }}
                    className="min-h-[32px] px-2.5 rounded-lg bg-white border border-light-outline-variant text-[11px] font-semibold text-light-on-surface cursor-pointer"
                  >
                    Choose another start
                  </button>
                  <button
                    type="button"
                    onClick={() => setScanner(true)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-white border border-light-outline-variant text-[11px] font-semibold text-light-primary cursor-pointer"
                  >
                    Scan nearest QR
                  </button>
                  {(to?.layer && !to.layer.startsWith('grounds/')) ? (
                    <button
                      type="button"
                      onClick={() => showLayerOrSiteZoom(to.layer)}
                      className="min-h-[32px] px-2.5 rounded-lg bg-white border border-light-outline-variant text-[11px] font-semibold text-light-on-surface cursor-pointer"
                    >
                      View destination floor
                    </button>
                  ) : listedBuildings.length > 0 && (
                    <button
                      type="button"
                      onClick={() => openBuilding(listedBuildings[0].id)}
                      className="min-h-[32px] px-2.5 rounded-lg bg-white border border-light-outline-variant text-[11px] font-semibold text-light-on-surface cursor-pointer"
                    >
                      View building
                    </button>
                  )}
                  {receptionPlace && (
                    <button
                      type="button"
                      onClick={() => choose(receptionPlace)}
                      className="min-h-[32px] px-2.5 rounded-lg bg-white border border-light-outline-variant text-[11px] font-semibold text-light-on-surface cursor-pointer"
                    >
                      Ask reception
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Multi-floor Route Step Pills */}
            {route && route.floorSegments.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap gap-1.5">
                  {route.floorSegments.map((s, i) => {
                    const activeSeg = segment === s;
                    return (
                      <button
                        key={i}
                        type="button"
                        aria-pressed={activeSeg}
                        onClick={() => {
                          setSectionIndex(i);
                          showLayerOrSiteZoom(s.floorId);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          activeSeg
                            ? 'bg-light-primary text-white border-light-primary'
                            : 'bg-light-surface-container-low text-light-on-surface border-light-outline-variant hover:bg-light-surface-container'
                        }`}
                      >
                        {i + 1}. {s.floorName}
                        {s.metres > 0 ? ` · ~${s.metres} m` : ''}
                      </button>
                    );
                  })}
                </div>
                {route.connectorsUsed.map((c, i) => (
                  <small key={i} className="text-[11px] text-light-on-surface-variant">
                    {c.type === 'entrance' ? 'Pass through the building entrance' : `Take the ${c.type}`} ·{' '}
                    {c.fromFloorName} → {c.toFloorName}
                  </small>
                ))}
                {route.crossesFloors && tracking && (
                  <small className="text-[11px] text-light-primary font-medium">
                    Scan the QR marker at stairs or lift to re-anchor on the next floor.
                  </small>
                )}
                {route.steps?.length > 1 && (
                  <details className="rounded-lg bg-light-surface-container-low border border-light-outline-variant px-2.5 py-1.5 text-xs">
                    <summary className="cursor-pointer font-semibold text-light-on-surface">
                      Step-by-step directions ({route.steps.length})
                    </summary>
                    <ol className="mt-1.5 space-y-1 pl-4 list-decimal text-[11px] text-light-on-surface-variant">
                      {route.steps.map((st, idx) => (
                        <li key={idx}>{st.action}</li>
                      ))}
                    </ol>
                  </details>
                )}
              </div>
            )}
          </section>
        )}

        {tracking && live?.floor_id && live.floor_id !== layer && (
          <div
            role="status"
            className="flex items-center justify-between gap-2 rounded-xl bg-light-on-primary-container border border-light-primary/25 px-3 py-2 text-xs text-light-primary"
          >
            <span>Walking dot active on {layerName(live.floor_id)}.</span>
            <button
              type="button"
              onClick={() => showLayerOrSiteZoom(live.floor_id)}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-light-primary text-white text-[11px] font-semibold cursor-pointer"
            >
              Return
            </button>
          </div>
        )}

        {/* Expandable Live Walking Dot (Dead-Reckoning) Controls */}
        {anchor && (
          <details
            className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3 py-2"
            open={tracking || (Boolean(anchor) && sheetState === 'expanded')}
          >
            <summary className="flex items-center justify-between cursor-pointer list-none min-h-[34px]">
              <span className="flex items-center gap-1.5 font-label text-xs font-semibold text-light-on-surface">
                <Footprints size={15} className="text-light-secondary" aria-hidden="true" />
                Live Walking Dot · {stride.toFixed(2)} m{trackingStatusLabel ? ` · ${trackingStatusLabel}` : ''}
              </span>
              <ChevronDown size={16} className="text-light-on-surface-variant" aria-hidden="true" />
            </summary>

            <div className="pt-2.5 pb-1 flex flex-col gap-2.5 border-t border-light-outline-variant mt-2">
              {!tracking ? (
                !measured ? (
                  <p className="text-xs text-light-on-surface-variant">
                    This floor needs a measured scale before live walking distance can be shown.
                  </p>
                ) : !walkingDirections.length ? (
                  <p className="text-xs text-light-on-surface-variant">
                    This point has no connected corridor path. Choose a point on a mapped path or scan another QR anchor.
                  </p>
                ) : (
                  <>
                    <p className="text-xs text-light-on-surface-variant">
                      Stand at the marker, point your phone along your corridor, and tap a direction to begin.
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {walkingDirections.map((d) => (
                        <button
                          type="button"
                          key={d.id}
                          onClick={() => startWalking(d.angle)}
                          className="min-h-[36px] px-3 rounded-lg bg-light-primary text-white text-xs font-semibold hover:bg-light-primary-container cursor-pointer"
                        >
                          Start · {d.label}
                        </button>
                      ))}
                    </div>
                  </>
                )
              ) : (
                <>
                  <WalkReadings reading={live} />
                  {gpsStatusMsg && (
                    <p className="text-[11px] font-medium text-light-secondary">{gpsStatusMsg}</p>
                  )}
                  {live?.samples >= 60 && live.stepsSinceAlignment === 0 && (
                    <p className="text-xs text-light-on-surface-variant">
                      Sensors connected. Walk a few normal steps with your phone in hand.
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={chooseDirectionAgain}
                      className="min-h-[36px] px-2.5 rounded-lg bg-white border border-light-outline-variant text-xs font-semibold text-light-on-surface cursor-pointer"
                    >
                      {live?.status === 'paused' ? 'Resume here' : 'Reset heading'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setScanner(true)}
                      className="min-h-[36px] px-2.5 rounded-lg bg-white border border-light-outline-variant text-xs font-semibold text-light-primary cursor-pointer"
                    >
                      Scan to re-anchor
                    </button>
                  </div>
                </>
              )}

              {/* Quick Stride Adjuster */}
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-xs text-light-on-surface-variant">Stride length</span>
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Decrease stride"
                    onClick={() => adjustStride(-0.05)}
                    className="w-8 h-8 rounded-lg bg-white border border-light-outline-variant font-mono text-xs flex items-center justify-center cursor-pointer"
                  >
                    <Minus size={13} />
                  </button>
                  <span className="font-mono text-xs font-semibold tabular-nums min-w-[52px] text-center">
                    {stride.toFixed(2)} m
                  </span>
                  <button
                    type="button"
                    aria-label="Increase stride"
                    onClick={() => adjustStride(0.05)}
                    className="w-8 h-8 rounded-lg bg-white border border-light-outline-variant font-mono text-xs flex items-center justify-center cursor-pointer"
                  >
                    <Plus size={13} />
                  </button>
                </div>
              </div>

              {/* Per-user Stride Calibration (Height preset or Known-distance walk) */}
              <details className="rounded-lg bg-white border border-light-outline-variant p-2.5 text-xs">
                <summary className="cursor-pointer font-semibold text-light-on-surface">
                  Calibrate stride (Height / Walk)
                </summary>
                <div className="mt-2 flex flex-col gap-2">
                  <div className="inline-flex p-0.5 rounded-lg bg-light-surface-container-low border border-light-outline-variant w-fit">
                    <button
                      type="button"
                      onClick={() => {
                        setCalMode('height');
                        setCalNote('');
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        calMode === 'height' ? 'bg-light-primary text-white' : 'text-light-on-surface-variant'
                      }`}
                    >
                      Height
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCalMode('walk');
                        setCalNote('');
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        calMode === 'walk' ? 'bg-light-primary text-white' : 'text-light-on-surface-variant'
                      }`}
                    >
                      Walk distance
                    </button>
                  </div>

                  {calMode === 'height' ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="80"
                        max="250"
                        aria-label="Height in cm"
                        value={calHeightCm}
                        onChange={(e) => setCalHeightCm(e.target.value)}
                        className="w-24 min-h-[34px] px-2 rounded-lg bg-light-surface-container-low border border-light-outline-variant font-mono text-xs"
                        placeholder="cm"
                      />
                      <span className="text-[11px] text-light-on-surface-variant">cm</span>
                      <button
                        type="button"
                        onClick={() => {
                          const res = estimateStrideFromHeight(calHeightCm);
                          if (res.stride !== null) setStride(res.stride);
                          setCalNote(res.note || `Set stride to ${res.stride.toFixed(2)} m.`);
                        }}
                        className="ml-auto min-h-[34px] px-3 rounded-lg bg-light-primary text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Apply
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="1"
                          step="any"
                          aria-label="Known walk distance in metres"
                          value={calDistanceM}
                          onChange={(e) => setCalDistanceM(e.target.value)}
                          disabled={calWalkActive}
                          className="w-20 min-h-[34px] px-2 rounded-lg bg-light-surface-container-low border border-light-outline-variant font-mono text-xs disabled:opacity-50"
                        />
                        <span className="text-[11px] text-light-on-surface-variant">m</span>
                        {!calWalkActive ? (
                          <button
                            type="button"
                            onClick={async () => {
                              setCalNote('');
                              setCalWalkSteps(0);
                              if (tracking && tracker.current) {
                                calStartStepsRef.current = tracker.current.stepCount || 0;
                                setCalWalkActive(true);
                                return;
                              }
                              const perm = await PositionTracker.requestPermission();
                              if (!perm.granted) {
                                setCalNote('Allow motion access to calibrate by walking.');
                                return;
                              }
                              const temp = new PositionTracker({ constrainToGraph: false });
                              temp.reanchor(0, 0);
                              temp.onUpdate((s) => setCalWalkSteps(s.stepCount || 0));
                              temp.startWalk(0);
                              calTrackerRef.current = temp;
                              setCalWalkActive(true);
                            }}
                            className="ml-auto min-h-[34px] px-3 rounded-lg bg-light-primary text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Start walk
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              let stepsCounted = calWalkSteps;
                              if (calTrackerRef.current) {
                                stepsCounted = calTrackerRef.current.stepCount || 0;
                                calTrackerRef.current.stop();
                                calTrackerRef.current = null;
                              } else if (tracker.current) {
                                stepsCounted = Math.max(0, (tracker.current.stepCount || 0) - calStartStepsRef.current);
                              }
                              setCalWalkActive(false);
                              const res = computeWalkCalibratedStride(calDistanceM, stepsCounted);
                              if (res.stride !== null) setStride(res.stride);
                              setCalNote(
                                res.note || `Saved ${res.stride.toFixed(2)} m/step (${stepsCounted} steps).`,
                              );
                            }}
                            className="ml-auto min-h-[34px] px-3 rounded-lg bg-light-secondary text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Stop &amp; save
                          </button>
                        )}
                      </div>
                      {calWalkActive && (
                        <span className="font-mono text-[11px] text-light-primary">
                          Counting steps:{' '}
                          {calTrackerRef.current
                            ? calWalkSteps
                            : Math.max(0, (live?.stepCount || 0) - calStartStepsRef.current)}
                        </span>
                      )}
                    </div>
                  )}

                  {calNote && (
                    <p className="text-[11px] text-light-on-secondary-container bg-light-secondary-container/60 rounded-lg px-2 py-1">
                      {calNote}
                    </p>
                  )}
                </div>
              </details>

              {!tracking && measured && walkingDirections.length > 0 && (
                <details className="rounded-lg bg-white border border-light-outline-variant p-2.5">
                  <summary className="text-xs font-semibold text-light-on-surface cursor-pointer">
                    Custom direction &amp; step calibration
                  </summary>
                  <div className="mt-2 flex flex-col gap-2">
                    <WalkCalibration
                      angle={alignment}
                      onAngle={setAlignment}
                      stride={stride}
                      onStride={setStride}
                      directions={walkingDirections}
                    />
                    <button
                      type="button"
                      disabled={alignment == null}
                      onClick={() => startWalking(alignment)}
                      className="min-h-[38px] rounded-lg bg-light-primary text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
                    >
                      Start walking
                    </button>
                  </div>
                </details>
              )}

              {showWifiAssistControl && (
                <>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-xs text-light-on-surface-variant">Wi-Fi assist</span>
                    <button
                      type="button"
                      aria-pressed={wifiAssist}
                      onClick={async () => {
                        if (wifiAssist) {
                          setWifiAssist(false);
                          setWifiStatusMsg('');
                          return;
                        }
                        const perm = await requestWifiPermission();
                        if (!perm.granted) {
                          setWifiAssist(false);
                          setWifiStatusMsg(perm.message);
                          return;
                        }
                        setWifiAssist(true);
                      }}
                      className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                        wifiAssist
                          ? 'bg-light-primary text-white border-light-primary'
                          : 'bg-white text-light-on-surface border-light-outline-variant'
                      }`}
                    >
                      {wifiAssist ? 'Enabled' : 'Enable'}
                    </button>
                  </div>
                  {wifiStatusMsg && (
                    <p className="text-[11px] text-light-on-surface-variant">{wifiStatusMsg}</p>
                  )}
                </>
              )}

              <div className="flex items-center justify-between pt-1">
                <a href="?check=motion" className="text-xs font-semibold text-light-primary hover:underline">
                  Movement check diagnostic
                </a>
                <details className="text-xs">
                  <summary className="cursor-pointer font-semibold text-light-on-surface-variant">Simulate</summary>
                  <div className="flex gap-1 mt-1.5">
                    <button
                      type="button"
                      onClick={() => tracker.current?.simulateTurn(-45)}
                      className="px-2 py-1 rounded bg-white border border-light-outline-variant text-[11px]"
                    >
                      Left
                    </button>
                    <button
                      type="button"
                      onClick={() => tracker.current?.simulateStep()}
                      className="px-2 py-1 rounded bg-white border border-light-outline-variant text-[11px]"
                    >
                      Step
                    </button>
                    <button
                      type="button"
                      onClick={() => tracker.current?.simulateTurn(45)}
                      className="px-2 py-1 rounded bg-white border border-light-outline-variant text-[11px]"
                    >
                      Right
                    </button>
                  </div>
                </details>
              </div>
            </div>
          </details>
        )}

        {debugMode && (
          <section
            aria-label="Field-test debug mode"
            className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3 flex flex-col gap-2 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-headline text-[11px] font-bold uppercase tracking-wider text-light-on-surface-variant">
                Field-Test Debug
              </span>
              <span className="font-mono text-[11px] text-light-on-surface-variant">
                {debugCheckpoints.length} checkpoint{debugCheckpoints.length === 1 ? '' : 's'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px] text-light-on-surface">
              <span>Steps: {live?.stepCount ?? 0}</span>
              <span>Walked: {(live?.walkedMetres ?? 0).toFixed(2)} m</span>
              <span>Stride: {stride.toFixed(2)} m</span>
              <span>Uncertainty: {Number.isFinite(live?.uncertaintyMeters) ? `${live.uncertaintyMeters.toFixed(2)} m` : '—'}</span>
              <span>Heading src: {live?.orientationSource || (live?.fixedHeading ? 'fixed' : 'none')}</span>
              <span>Status: {live?.status || 'idle'}</span>
              <span>Since QR anchor: {(live?.walkedSinceAnchorMetres ?? 0).toFixed(2)} m</span>
              <span>Turn corr: {turnCorrectionEnabled ? 'ON' : 'OFF'}</span>
              <span className="col-span-2">
                Wi-Fi assist: {live?.lastWifiFix ? `${live.lastWifiFix.mode} (±${live.lastWifiFix.uncertaintyMeters}m)` : wifiCapabilities.nativeBridge ? (wifiAssist ? 'waiting' : 'off') : 'browser-unsupported'}
              </span>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={!anchor && !live}
                onClick={() => {
                  if (!anchor && !live) return;
                  setDebugCopied(false);
                  const posX = live?.x ?? anchor?.x;
                  const posY = live?.y ?? anchor?.y;
                  if (!Number.isFinite(posX) || !Number.isFinite(posY)) return;
                  setDebugCheckpoints((prev) => [
                    ...prev,
                    {
                      checkpoint: prev.length + 1,
                      timestamp: new Date().toISOString(),
                      anchorFloorId: anchor?.floor_id || null,
                      trackedFloorId: live?.floor_id || anchor?.floor_id || null,
                      viewedFloorId: layer,
                      x: Number(posX.toFixed(1)),
                      y: Number(posY.toFixed(1)),
                      stepCount: live?.stepCount ?? 0,
                      walkedMetres: Number((live?.walkedMetres ?? 0).toFixed(2)),
                      walkedSinceAnchorMetres: Number((live?.walkedSinceAnchorMetres ?? 0).toFixed(2)),
                      stride: Number(stride.toFixed(2)),
                      uncertaintyMeters: live?.uncertaintyMeters ?? null,
                      heading: Number((live?.heading ?? 0).toFixed(1)),
                      headingSource: live?.orientationSource || (live?.fixedHeading ? 'fixed' : 'none'),
                      status: live?.status || 'idle',
                    },
                  ]);
                }}
                className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-light-primary text-white text-[11px] font-semibold disabled:opacity-45 cursor-pointer"
              >
                Mark checkpoint
              </button>
              <button
                type="button"
                onClick={async () => {
                  const payload = JSON.stringify(
                    {
                      exportedAt: new Date().toISOString(),
                      floorId: layer,
                      current: {
                        x: live?.x ?? anchor?.x ?? null,
                        y: live?.y ?? anchor?.y ?? null,
                        stepCount: live?.stepCount ?? 0,
                        walkedMetres: live?.walkedMetres ?? 0,
                        walkedSinceAnchorMetres: live?.walkedSinceAnchorMetres ?? 0,
                        stride,
                        uncertaintyMeters: live?.uncertaintyMeters ?? null,
                        heading: live?.heading ?? null,
                        headingSource: live?.orientationSource || (live?.fixedHeading ? 'fixed' : 'none'),
                        status: live?.status || 'idle',
                      },
                      checkpoints: debugCheckpoints,
                    },
                    null,
                    2,
                  );
                  try {
                    await navigator.clipboard.writeText(payload);
                    setDebugCopied(true);
                  } catch {
                    setNotice(payload);
                  }
                }}
                className="min-h-[34px] px-2.5 rounded-lg bg-white border border-light-outline-variant text-[11px] font-semibold text-light-on-surface cursor-pointer"
              >
                {debugCopied ? 'Copied' : 'Copy log'}
              </button>
            </div>
            {debugCheckpoints.length > 0 && (
              <div className="max-h-24 overflow-y-auto border-t border-light-outline-variant pt-1.5 font-mono text-[10px] text-light-on-surface-variant space-y-0.5">
                {debugCheckpoints.map((cp) => (
                  <div key={cp.checkpoint}>
                    #{cp.checkpoint} · {cp.walkedSinceAnchorMetres}m · ({cp.x},{cp.y}) · ±{cp.uncertaintyMeters ?? '—'}m · {cp.status}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Building / Floor Quick Picker (shown when no active route/selection or on desktop) */}
        {(!selected && !from && !to) && (
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-sm font-semibold text-light-on-surface">
                {building ? `${building.name} · Floors` : 'Buildings on site'}
              </h2>
              {building && (
                <button
                  type="button"
                  onClick={() => {
                    if (compound || compounds[0]) setLayer(outdoorLayer((compound || compounds[0]).id));
                  }}
                  className="text-xs font-semibold text-light-primary hover:underline cursor-pointer"
                >
                  All buildings
                </button>
              )}
            </div>

            {building ? (
              <div className="grid grid-cols-2 gap-1.5">
                {floors
                  .filter((f) => f.building_id === building.id)
                  .map((f) => {
                    const active = f.id === floor?.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setLayer(f.id)}
                        className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-light-primary text-white border-light-primary'
                            : 'bg-light-surface-container-low text-light-on-surface border-light-outline-variant hover:bg-light-surface-container'
                        }`}
                      >
                        <span className="truncate">{f.name}</span>
                        <span className="font-mono text-[11px] opacity-80 ml-1">{floorBadge(f)}</span>
                      </button>
                    );
                  })}
              </div>
            ) : listedBuildings.length ? (
              <div className="flex flex-col gap-1.5">
                {listedBuildings.map((b) => {
                  const count = floors.filter((f) => f.building_id === b.id).length;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        const bPlace =
                          !floor && compound
                            ? venue?.places.find(
                                (p) => p.feature?.kind === 'building' && p.feature.building_id === b.id,
                              )
                            : null;
                        if (bPlace) choose(bPlace);
                        else openBuilding(b.id);
                      }}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant hover:border-light-primary text-left transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className="w-9 h-9 rounded-lg bg-light-on-primary-container text-light-primary flex items-center justify-center shrink-0">
                          <Building2 size={18} />
                        </span>
                        <span className="min-w-0">
                          <strong className="block text-sm font-semibold text-light-on-surface truncate">
                            {b.name}
                          </strong>
                          <small className="block text-xs text-light-on-surface-variant">
                            {count} {count === 1 ? 'floor' : 'floors'}
                          </small>
                        </span>
                      </span>
                      <ChevronRight size={16} className="text-light-on-surface-variant shrink-0" />
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-light-on-surface-variant">
                No buildings have been added to this organization yet.
              </p>
            )}
          </section>
        )}
      </div>
    );
  }

  function renderMapCanvas() {
    if (floorMap) {
      return (
        <VisitorMap
          key={floor.id}
          rooms={floorMap.rooms}
          walls={floorMap.walls}
          doors={floorMap.doors}
          nodes={floorNodes}
          edges={floorMap.edges}
          blueprintUrl={floor.blueprint_url}
          path={segment?.nodeIds || EMPTY}
          alternatePath={altSegment?.nodeIds || EMPTY}
          liveLocation={live?.floor_id === layer ? live : null}
          walking={tracking && live?.floor_id === layer && live?.status !== 'paused'}
          pixelsPerMetre={floor.real_width_m > 0 ? floor.map_width / floor.real_width_m : DEFAULT_FLOOR_PPM}
          currentLocationNodeId={from?.layer === layer ? from.nodeId : null}
          target={selected?.layer === layer ? endpoint(selected) : end?.floor_id === layer ? end : null}
          onPickRoom={(r) => choose(venue.places.find((p) => p.id === r.id))}
          onPickPoint={(p) => pin([p.x, p.y])}
        />
      );
    }
    if (compound) {
      const outdoorRoutes = (route?.floorSegments || [])
        .filter((s) => s.floorId === outdoorLayer(compound.id))
        .map((s) => s.nodes)
        .filter((nodes) => nodes?.length > 1);
      const indoorRoutes = projectGroundFloorRouteToSite(route, compound.id, data);
      const routeStartNode =
        !live && route?.path?.length && from?.candidateNodeIds?.length
          ? venue?.nodes.find((n) => n.id === route.path[0])
          : null;
      const rawOrigin = live || routeStartNode || (from ? endpoint(from) : null);
      const originPt =
        rawOrigin && (live?.floor_id === layer || from?.layer === layer)
          ? rawOrigin
          : rawOrigin
            ? projectFloorPointToSite(live?.floor_id || from?.layer, rawOrigin, compound.id, data)
            : null;
      const routeEndNode =
        !selected && route?.path?.length && to?.candidateNodeIds?.length
          ? venue?.nodes.find((n) => n.id === route.path[route.path.length - 1])
          : null;
      const rawDest = selected ? endpoint(selected) : routeEndNode || end;
      const destLayer = selected ? selected.layer : end?.floor_id;
      const destPt =
        rawDest && destLayer === layer
          ? rawDest
          : rawDest
            ? projectFloorPointToSite(destLayer, rawDest, compound.id, data)
            : null;
      return (
        <CompoundMap
          key={compound.id}
          compound={compound}
          features={features.filter((f) => f.compound_id === compound.id)}
          bundle={data}
          selected={selected?.id}
          routes={outdoorRoutes.length ? outdoorRoutes : segment?.nodes?.length > 1 ? [segment.nodes] : []}
          indoorRoutes={indoorRoutes}
          cleanLabels
          origin={originPt}
          destination={destPt}
          walking={tracking && live?.floor_id === layer && live?.status !== 'paused'}
          heading={live?.heading}
          focusBuildingId={focusBuildingId}
          focusNonce={focusNonce}
          routeFocusNonce={routeFocusNonce}
          originFocusNonce={originFocusNonce}
          onClearFocus={() => setFocusBuildingId(null)}
          onSelectRoom={(r) => {
            const roomPlace = venue?.places.find((pl) => pl.id === r.id);
            if (roomPlace) {
              setSelected(roomPlace);
              setSheetState((s) => (s === 'peek' ? 'default' : s));
            }
          }}
          onSelect={(f, point) => {
            if (isWalkway(f.kind)) {
              pin(point);
            } else if (from && to?.entrancePlaces?.some((ep) => ep.id === f.id)) {
              setSelectedEntranceId(f.id);
              setSelected(null);
              setSectionIndex(0);
              setNotice(`Switched route to ${f.name}`);
            } else {
              choose(venue.places.find((p) => p.id === f.id));
            }
          }}
          onBackground={pin}
        />
      );
    }
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-light-on-surface-variant p-6 text-center">
        <MapIcon size={34} className="text-light-primary" />
        <p className="text-sm">
          {listedBuildings.length ? 'Select a building to open its floor plan.' : 'The map is being prepared.'}
        </p>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full bg-light-surface-container-low text-light-on-surface font-body flex flex-col overflow-hidden">
      {scanner && <QRScanner onScanSuccess={scan} onClose={() => setScanner(false)} />}

      {/* DESKTOP TOP BAR (hidden on mobile; mobile uses Stitch floating search pill) */}
      <header className="hidden lg:flex items-center justify-between gap-4 bg-light-surface border-b border-light-outline-variant px-5 py-2.5 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <Link to="/" className="flex items-center gap-2 shrink-0" aria-label="IndoorNav Directory">
            <BrandLogo className="w-7 h-8 text-light-primary" />
            <span className="font-headline text-[19px] font-semibold tracking-tight">IndoorNav</span>
          </Link>
          <span className="text-light-outline-variant">/</span>
          <div className="min-w-0">
            <h1 className="font-headline text-base font-bold text-light-on-surface truncate">
              {building?.name || compound?.name || data.org.name}
            </h1>
            <p className="text-xs text-light-on-surface-variant truncate">
              {data.org.name} · {building ? floor?.name : 'Site overview'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-light-outline-variant text-xs font-semibold">
            <span className={`w-2 h-2 rounded-full ${statusDotClass}`} />
            <span>{statusLabel}</span>
          </div>
          <Link
            to={`/${encodeURIComponent(slug)}/admin/login`}
            className="text-xs font-semibold text-light-on-surface-variant hover:text-light-primary px-2.5 py-1.5 rounded-lg"
          >
            Org Admin Login
          </Link>
          <button
            type="button"
            onClick={() => setScanner(true)}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-light-primary text-white hover:bg-light-primary-container font-label text-xs font-semibold transition-colors cursor-pointer"
          >
            <QrCode size={16} /> Scan location QR
          </button>
        </div>
      </header>

      {/* DESKTOP FILTER & LEVEL BAR */}
      <div className="hidden lg:flex items-center justify-between gap-3 bg-light-surface/80 border-b border-light-outline-variant px-5 py-2 shrink-0 relative z-30">
        <div className="flex items-center gap-2 flex-1 max-w-xl relative">
          <div className="flex items-center gap-2 w-full min-h-[40px] px-3 rounded-full bg-white border border-light-outline-variant focus-within:border-light-primary">
            <Search size={16} className="text-light-on-surface-variant shrink-0" />
            <input
              type="search"
              placeholder="Search rooms, buildings, gates…"
              value={query}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!e.target.value.trim()) setSearchOpen(false);
              }}
              className="w-full bg-transparent text-xs text-light-on-surface placeholder:text-light-outline focus:outline-none"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('');
                  setSearchOpen(false);
                }}
                className="text-light-on-surface-variant hover:text-light-on-surface cursor-pointer"
              >
                <X size={15} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {['All', 'Rooms', 'Buildings', 'Other'].map((group) => (
              <button
                key={group}
                type="button"
                onClick={() => {
                  setSearchGroup(group);
                  if (group !== 'All') setSearchOpen(true);
                }}
                className={`px-3 min-h-[32px] rounded-full font-label text-xs font-semibold transition-colors cursor-pointer ${
                  searchGroup === group
                    ? 'bg-light-primary text-white'
                    : 'bg-white text-light-on-surface border border-light-outline-variant hover:bg-light-surface-container-low'
                }`}
              >
                {group}
              </button>
            ))}
          </div>

          {showResultsDropdown && (
            <div className="absolute left-0 top-11 w-full max-w-md rounded-2xl bg-white border border-light-outline-variant shadow-xl p-2 z-50 max-h-80 overflow-y-auto">
              <div className="flex items-center justify-between px-2 pb-1 text-[11px] font-semibold text-light-on-surface-variant">
                <span>{results.length} matching places</span>
                <button type="button" onClick={() => setSearchOpen(false)} className="text-light-primary hover:underline cursor-pointer">
                  Close
                </button>
              </div>
              {results.length ? (
                results.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      choose(p);
                      setSearchGroup('All');
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-light-surface-container-low text-left cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-lg bg-light-surface-container text-light-primary flex items-center justify-center shrink-0">
                        {p.room ? <DoorOpen size={15} /> : p.category === 'Building' ? <Building2 size={15} /> : <MapPin size={15} />}
                      </span>
                      <span className="min-w-0">
                        <strong className="block text-xs font-semibold text-light-on-surface truncate">{p.name}</strong>
                        <small className="block text-[11px] text-light-on-surface-variant truncate">
                          {p.detail} · {p.category}
                        </small>
                      </span>
                    </span>
                    <ChevronRight size={14} className="text-light-on-surface-variant shrink-0" />
                  </button>
                ))
              ) : (
                <p className="p-3 text-xs text-light-on-surface-variant">No matching place.</p>
              )}
            </div>
          )}
        </div>

        {/* Site / Building / Floor Selects */}
        <div className="flex items-center gap-2 shrink-0">
          {compounds.length > 0 && (
            <select
              aria-label="Site"
              value={compound?.id || ''}
              onChange={(e) => {
                setLayer(outdoorLayer(e.target.value));
                setSelected(null);
              }}
              className="min-h-[36px] px-3 rounded-xl bg-white border border-light-outline-variant text-xs font-medium text-light-on-surface"
            >
              <option value="" disabled>
                Site
              </option>
              {compounds.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Building"
            value={building?.id || ''}
            onChange={(e) => {
              openBuilding(e.target.value);
              setSelected(null);
            }}
            className="min-h-[36px] px-3 rounded-xl bg-white border border-light-outline-variant text-xs font-medium text-light-on-surface"
          >
            <option value="" disabled>
              Select building
            </option>
            {listedBuildings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          {building && (
            <select
              aria-label="Floor"
              value={floor?.id || ''}
              onChange={(e) => {
                setLayer(e.target.value);
                setSelected(null);
              }}
              className="min-h-[36px] px-3 rounded-xl bg-white border border-light-outline-variant text-xs font-medium text-light-on-surface"
            >
              {floors
                .filter((f) => f.building_id === building.id)
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
            </select>
          )}
          {floor && compounds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setLayer(outdoorLayer((compound || compounds[0]).id));
                setSelected(null);
              }}
              className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-xl bg-white border border-light-outline-variant text-xs font-semibold text-light-primary hover:bg-light-surface-container-low cursor-pointer"
            >
              <MapIcon size={14} /> Grounds
            </button>
          )}
        </div>
      </div>

      {/* MAIN WORKSPACE: Full-Bleed Map on Mobile, Split Map+Drawer on Desktop */}
      <div className="relative flex-1 min-h-0 lg:grid lg:grid-cols-[1fr_390px] lg:gap-4 lg:p-4">
        {/* Interactive Map Viewport */}
        <div
          style={{
            '--sheet-h':
              sheetDragHeight != null
                ? `${sheetDragHeight}px`
                : sheetState === 'peek'
                  ? '76px'
                  : sheetState === 'expanded'
                    ? '74dvh'
                    : '44dvh',
          }}
          className="visitor-map-stage relative w-full h-full lg:rounded-2xl lg:border lg:border-light-outline-variant overflow-hidden bg-light-surface-container-low"
        >
          {anchor?.floor_id === layer && !tracking && measured && walkingDirections.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (walkingDirections.length === 1) {
                  startWalking(walkingDirections[0].angle);
                  return;
                }
                setSheetState('expanded');
              }}
              className="hidden lg:inline-flex items-center gap-1.5 absolute top-3 left-3 z-20 px-3.5 py-2 rounded-full bg-light-primary text-white text-xs font-semibold shadow-md cursor-pointer"
            >
              <Footprints size={14} />
              {walkingDirections.length === 1 ? `Walk · ${walkingDirections[0].label}` : 'Choose walking direction'}
            </button>
          )}

          {renderMapCanvas()}

          {/* MOBILE FLOATING HEADER (Search Pill, Filter Chips, Site/Building Toggle) */}
          <header className="lg:hidden absolute top-0 left-0 right-0 z-30 px-4 pt-3 flex flex-col gap-2 pointer-events-none">
            <div className="relative pointer-events-auto">
              <form
                role="search"
                onSubmit={(e) => e.preventDefault()}
                className="flex items-center gap-1.5 w-full min-h-[48px] px-2 rounded-full bg-white border border-light-outline-variant shadow-md"
              >
                <Link
                  to="/"
                  aria-label="Back to directory"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-full text-light-on-surface hover:bg-light-surface-container-low shrink-0"
                >
                  <ArrowLeft size={19} />
                </Link>
                <input
                  type="search"
                  aria-label="Search rooms, buildings, gates"
                  placeholder={`Search in ${data.org.name}…`}
                  value={query}
                  onFocus={() => setSearchOpen(true)}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    if (!e.target.value.trim()) setSearchOpen(false);
                  }}
                  className="w-full bg-transparent border-0 focus:outline-none focus:ring-0 p-0 text-sm text-light-on-surface placeholder:text-light-outline"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setQuery('');
                      setSearchOpen(false);
                    }}
                    className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant shrink-0 cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setScanner(true)}
                  aria-label="Scan QR anchor"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-full text-light-primary hover:bg-light-surface-container-low shrink-0 cursor-pointer"
                >
                  <QrCode size={19} />
                </button>
              </form>

              {showResultsDropdown && (
                <div className="mt-1.5 rounded-2xl bg-white border border-light-outline-variant shadow-xl p-2 max-h-64 overflow-y-auto">
                  <div className="flex items-center justify-between px-2 pb-1 text-[11px] font-semibold text-light-on-surface-variant">
                    <span>{results.length} matching places</span>
                    <button type="button" onClick={() => setSearchOpen(false)} className="text-light-primary cursor-pointer">
                      Done
                    </button>
                  </div>
                  {results.length ? (
                    results.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          choose(p);
                          setSearchGroup('All');
                        }}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-light-surface-container-low text-left cursor-pointer"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-light-surface-container text-light-primary flex items-center justify-center shrink-0">
                            {p.room ? <DoorOpen size={14} /> : p.category === 'Building' ? <Building2 size={14} /> : <MapPin size={14} />}
                          </span>
                          <span className="min-w-0">
                            <strong className="block text-xs font-semibold text-light-on-surface truncate">{p.name}</strong>
                            <small className="block text-[11px] text-light-on-surface-variant truncate">
                              {p.detail} · {p.category}
                            </small>
                          </span>
                        </span>
                        <ChevronRight size={14} className="text-light-on-surface-variant shrink-0" />
                      </button>
                    ))
                  ) : (
                    <p className="p-3 text-xs text-light-on-surface-variant">No matching place.</p>
                  )}
                </div>
              )}
            </div>

            {/* Category Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pointer-events-auto">
              {[
                { id: 'All', icon: null },
                { id: 'Rooms', icon: DoorOpen },
                { id: 'Buildings', icon: Building2 },
                { id: 'Other', icon: MapPin },
              ].map(({ id, icon: Icon }) => {
                const active = searchGroup === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setSearchGroup(id);
                      if (id !== 'All') setSearchOpen(true);
                    }}
                    className={`shrink-0 inline-flex items-center gap-1.5 min-h-[34px] px-3.5 rounded-full shadow-sm font-label text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-light-primary text-light-on-primary'
                        : 'bg-white text-light-on-surface border border-light-outline-variant'
                    }`}
                  >
                    {Icon && <Icon size={13} className={active ? 'text-white' : 'text-light-primary'} />}
                    <span>{id}</span>
                  </button>
                );
              })}
            </div>

            {/* Focused Building Badge & Status Pill */}
            <div className="flex items-center justify-between gap-2 pointer-events-auto">
              {(focusBuildingId || building) ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-light-outline-variant shadow-sm text-xs font-semibold text-light-on-surface">
                  <Building2 size={13} className="text-light-primary shrink-0" />
                  <span className="truncate max-w-[160px]">
                    {building?.name || data?.buildings?.find((b) => b.id === focusBuildingId)?.name}
                  </span>
                </div>
              ) : (
                <span />
              )}

              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-light-outline-variant shadow-sm">
                <span className={`w-2 h-2 rounded-full ${statusDotClass}`} aria-hidden="true" />
                <span className="font-label text-[11px] font-semibold text-light-on-surface">{statusLabel}</span>
              </div>
            </div>
          </header>

          {/* RIGHT-EDGE VERTICAL FLOOR SWITCHER + QR FAB */}
          <aside className="absolute right-3 top-40 lg:top-4 z-20 flex flex-col items-center gap-2 pointer-events-auto">
            {buildingFloors.length > 0 && (
              <div
                className="flex flex-col p-1 rounded-full bg-white border border-light-outline-variant shadow-md gap-1"
                aria-label="Floor switcher"
              >
                {buildingFloors.map((f) => {
                  const active = f.id === floor?.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      title={f.name}
                      onClick={() => {
                        showLayerOrSiteZoom(f.id);
                        setSelected(null);
                      }}
                      className={`w-9 h-9 rounded-full font-mono text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${
                        active
                          ? 'bg-light-primary text-white'
                          : 'text-light-on-surface hover:bg-light-surface-container-low'
                      }`}
                    >
                      {floorBadge(f)}
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => setScanner(true)}
              aria-label="Scan QR Anchor"
              className="lg:hidden w-11 h-11 rounded-full bg-light-primary text-white shadow-md flex items-center justify-center hover:bg-light-primary-container transition-colors cursor-pointer"
            >
              <QrCode size={19} />
            </button>
          </aside>

          {sheetState === 'peek' && live?.needsQrRescan && (tracking || live.walkedSinceAnchorMetres > 0 || live.status === 'off-path' || live.status === 'paused') && (
            <button
              type="button"
              onClick={() => setScanner(true)}
              className="lg:hidden absolute bottom-24 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-light-secondary-container text-light-on-secondary-container border border-light-secondary/40 shadow-md text-[11px] font-semibold whitespace-nowrap cursor-pointer"
            >
              <AlertTriangle size={13} className="text-light-secondary shrink-0" />
              <span>Low confidence, scan the nearest QR code.</span>
            </button>
          )}
        </div>

        {/* DESKTOP RIGHT PANEL */}
        <aside className="hidden lg:flex flex-col rounded-2xl bg-white border border-light-outline-variant p-4 overflow-y-auto shadow-sm">
          {renderPanelBody()}
        </aside>
      </div>

      {/* MOBILE NON-MODAL 3-STATE DRAGGABLE BOTTOM ROUTE SHEET OVERLAY */}
      <section
        style={
          sheetDragHeight != null
            ? { height: `${sheetDragHeight}px`, transition: 'none' }
            : undefined
        }
        className={`lg:hidden fixed inset-x-0 bottom-0 z-30 bg-white rounded-t-3xl border-t border-light-outline-variant shadow-[0_-8px_28px_rgba(26,28,27,0.14)] px-4 pt-1.5 pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col gap-2 transition-[height] duration-200 ease-out ${
          sheetState === 'peek'
            ? 'h-[76px] overflow-hidden'
            : sheetState === 'expanded'
              ? 'h-[74dvh]'
              : 'h-[44dvh]'
        }`}
      >
        <div
          role="button"
          tabIndex={0}
          aria-label="Drag or tap to resize route sheet"
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setSheetState((s) => (s === 'peek' ? 'default' : s === 'default' ? 'expanded' : 'peek'));
            }
          }}
          onPointerDown={(e) => {
            const section = e.currentTarget.parentElement;
            if (!section) return;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            sheetDragRef.current = {
              pointerId: e.pointerId,
              startY: e.clientY,
              startHeight: section.getBoundingClientRect().height,
              moved: false,
            };
          }}
          onPointerMove={(e) => {
            const drag = sheetDragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            const deltaY = drag.startY - e.clientY;
            if (Math.abs(deltaY) > 6) drag.moved = true;
            if (!drag.moved) return;
            const maxH = Math.round(window.innerHeight * 0.78);
            const nextH = Math.max(76, Math.min(maxH, Math.round(drag.startHeight + deltaY)));
            setSheetDragHeight(nextH);
          }}
          onPointerUp={(e) => {
            const drag = sheetDragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            e.currentTarget.releasePointerCapture?.(e.pointerId);
            sheetDragRef.current = null;
            if (!drag.moved) {
              setSheetDragHeight(null);
              setSheetState((s) => (s === 'peek' ? 'default' : s === 'default' ? 'expanded' : 'peek'));
              return;
            }
            const deltaY = drag.startY - e.clientY;
            const vh = window.innerHeight || 844;
            const finalH = sheetDragHeight ?? drag.startHeight;
            setSheetDragHeight(null);
            if (deltaY > 28) {
              setSheetState(finalH > vh * 0.56 ? 'expanded' : 'default');
            } else if (deltaY < -28) {
              setSheetState(finalH < vh * 0.28 ? 'peek' : 'default');
            } else if (finalH < vh * 0.22) {
              setSheetState('peek');
            } else if (finalH > vh * 0.58) {
              setSheetState('expanded');
            } else {
              setSheetState('default');
            }
          }}
          onPointerCancel={() => {
            sheetDragRef.current = null;
            setSheetDragHeight(null);
          }}
          className="w-full flex flex-col items-center gap-1.5 py-1.5 shrink-0 cursor-grab active:cursor-grabbing touch-none select-none"
        >
          <span className="w-10 h-1.5 rounded-full bg-light-outline-variant" />
          {sheetState === 'peek' && (
            <span className="flex items-center gap-1.5 text-xs font-semibold text-light-on-surface truncate max-w-full">
              <ChevronUp size={14} className="text-light-primary shrink-0" />
              <span className="truncate">
                {from || to
                  ? `${from?.name || 'Start'} → ${to?.name || 'Destination'}${routeMetres ? ` · ${routeMetres} m` : ''}`
                  : building
                    ? `${building.name} · ${floor?.name}`
                    : `${data.org.name} · Drag up for directions`}
              </span>
            </span>
          )}
        </div>

        {(sheetState !== 'peek' || sheetDragHeight > 96) && (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-1">
            {renderPanelBody()}
          </div>
        )}
      </section>
    </div>
  );
}
