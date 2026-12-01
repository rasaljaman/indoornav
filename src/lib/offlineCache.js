/**
 * Offline Data Cache for IndoorNav
 * 
 * Implements an IndexedDB-based offline-first caching layer for organization map data.
 * Once an organization is loaded, its full navigation bundle (buildings, floors, rooms,
 * nodes, edges, QR points) is persisted locally.
 * 
 * Lookups for room search, pathfinding, and QR re-anchoring resolve directly from
 * local storage when offline or network requests timeout.
 */

const DB_NAME = 'IndoorNavDB';
const DB_VERSION = 1;
const STORE_NAME = 'org_cache';

/**
 * Opens or upgrades the IndexedDB database
 */
export function openDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      return reject(new Error('IndexedDB not supported in this environment'));
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'orgSlug' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Retrieves cached organization data from IndexedDB
 */
export async function getCachedOrg(orgSlug) {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(orgSlug);
      tx.oncomplete = () => db.close();

      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('IndexedDB read failed:', err);
    return null;
  }
}

export async function listDownloadedOrganizations() {
  const db = await openDatabase();
  return new Promise((resolve,reject)=>{
    const orgs = [];
    const tx = db.transaction(STORE_NAME,'readonly');
    const request = tx.objectStore(STORE_NAME).openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (cursor.value.data?.org) orgs.push(cursor.value.data.org);
      cursor.continue();
    };
    tx.oncomplete = () => { db.close(); resolve(orgs.sort((a,b)=>a.name.localeCompare(b.name))); };
    tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

/**
 * Saves organization data bundle to IndexedDB
 */
export async function saveCachedOrg(orgSlug, dataBundle) {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record = {
        orgSlug,
        orgId: dataBundle.org?.id,
        timestamp: Date.now(),
        data: dataBundle
      };

      store.put(record);
      tx.oncomplete = () => { db.close(); resolve(true); };
      tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
    });
  } catch (err) {
    console.warn('IndexedDB write failed:', err);
    return false;
  }
}

/**
 * Fetches all organization map data from Supabase in batch
 */
// Fetch stable pages and keep large IN filters below URL length limits.
async function readRows(supabase, table, column, ids) {
  const rows = [];
  for (let i = 0; i < ids.length; i += 60) {
    const batch = ids.slice(i, i + 60);
    for (let offset = 0; ; offset += 500) {
      const query = supabase.from(table).select('*').in(column, batch).order('id').range(offset, offset + 499);
      if (typeof AbortSignal.timeout === 'function') query.abortSignal(AbortSignal.timeout(12000));
      const { data } = await query.throwOnError();
      rows.push(...data);
      if (data.length < 500) break;
    }
  }
  return rows;
}

export async function fetchAllOrgDataFromSupabase(orgSlug, supabase) {
  const orgQuery = supabase.from('organizations').select('*').eq('slug', orgSlug).single();
  if (typeof AbortSignal.timeout === 'function') orgQuery.abortSignal(AbortSignal.timeout(12000));
  const { data: org } = await orgQuery.throwOnError();
  const [compounds, buildings] = await Promise.all([
    readRows(supabase, 'compounds', 'org_id', [org.id]),
    readRows(supabase, 'buildings', 'org_id', [org.id]),
  ]);
  compounds.sort((a,b) => a.created_at.localeCompare(b.created_at));
  buildings.sort((a,b) => a.name.localeCompare(b.name));
  const ids = rows => rows.map(row => row.id);
  const [features, floors] = await Promise.all([
    readRows(supabase, 'compound_features', 'compound_id', ids(compounds)),
    readRows(supabase, 'floors', 'building_id', ids(buildings)),
  ]);
  floors.sort((a,b) => a.level-b.level || a.name.localeCompare(b.name));
  features.sort((a,b) => a.name.localeCompare(b.name));
  const floorIds = ids(floors);
  const [rooms, walls, nodes] = await Promise.all(['rooms','walls','nodes'].map(table => readRows(supabase,table,'floor_id',floorIds)));
  const nodeIds = ids(nodes);
  const [doors, edges, qrPoints, floorConnectors] = await Promise.all([
    readRows(supabase,'doors','wall_id',ids(walls)), readRows(supabase,'edges','from_node',nodeIds),
    readRows(supabase,'qr_points','node_id',nodeIds), readRows(supabase,'floor_connectors','node_a',nodeIds),
  ]);
  return { org, compounds, features, buildings, floors, rooms, walls, doors, nodes, edges, qrPoints, floorConnectors };
}

// Refresh the full map online. A failed or offline load uses the last complete bundle.
export async function loadOrgDataOfflineFirst(
  orgSlug,
  supabase
) {
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

  const cached = await getCachedOrg(orgSlug);
  if (isOnline && supabase) {
    try {
      const data = await fetchAllOrgDataFromSupabase(orgSlug, supabase);
      await saveCachedOrg(orgSlug, data);
      return { data, fromCache: false };
    } catch (err) {
      if (!cached?.data) throw err;
    }
  }
  if (cached?.data) return { data: cached.data, fromCache: true };
  return { data: null, fromCache: false, error: 'NO_OFFLINE_CACHE' };
}
/**
 * Finds a node by ID in the cached organization dataset
 */
export function findNodeInOrgData(orgData, nodeId) {
  if (!orgData || !orgData.nodes || !nodeId) return null;
  const node = orgData.nodes.find(n => n.id === nodeId);
  if (!node) return null;

  const floor = orgData.floors?.find(f => f.id === node.floor_id);
  return {
    ...node,
    floors: floor ? { name: floor.name, building_id: floor.building_id, map_width: floor.map_width, real_width_m: floor.real_width_m } : null
  };
}

/**
 * Finds a node by QR code value or URL in the cached organization dataset
 */
export function findNodeByQrInOrgData(orgData, qrString) {
  if (!orgData || !orgData.qrPoints || !qrString) return null;

  // Exact match or matches URL loc param
  let matchedPoint = orgData.qrPoints.find(q => q.qr_code_value === qrString);

  if (!matchedPoint) {
    try {
      const url = new URL(qrString);
      const loc = url.searchParams.get('loc');
      if (loc) {
        return findNodeInOrgData(orgData, loc);
      }
    } catch {
      // Not a full URL, continue
    }
  }

  if (matchedPoint) {
    return findNodeInOrgData(orgData, matchedPoint.node_id);
  }

  return null;
}

/**
 * Filters cached rooms, nodes, and edges for a specific floor
 */
export function getFloorDataFromOrgData(orgData, floorId) {
  if (!orgData || !floorId) return null;

  const floor = orgData.floors?.find(f => f.id === floorId) || null;
  const rooms = orgData.rooms?.filter(r => r.floor_id === floorId) || [];
  const walls = orgData.walls?.filter(w => w.floor_id === floorId) || [];
  const wallIds = new Set(walls.map(w => w.id));
  const doors = orgData.doors?.filter(d => wallIds.has(d.wall_id)) || [];
  const nodes = orgData.nodes?.filter(n => n.floor_id === floorId) || [];
  const nodeIds = new Set(nodes.map(n => n.id));
  const edges = orgData.edges?.filter(e => nodeIds.has(e.from_node) && nodeIds.has(e.to_node)) || [];

  return {
    floor,
    rooms,
    walls,
    doors,
    nodes,
    edges
  };
}

/**
 * Subscribes to browser online/offline status changes
 */
export function listenNetworkStatus(onChange) {
  if (typeof window === 'undefined') return () => {};

  const handleOnline = () => onChange(true);
  const handleOffline = () => onChange(false);

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
  };
}
