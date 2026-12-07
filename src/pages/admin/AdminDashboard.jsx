import BuildingThumbnail from '../../components/ui/BuildingThumbnail';
import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Building2, DoorOpen, Layers, Map, Maximize2, Pencil, Plus, QrCode, Trash2 } from 'lucide-react';
import { fitBoundaryToSite } from '../../lib/compoundBoundary';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabase';
import { fetchAllOrgDataFromSupabase } from '../../lib/offlineCache';
import CompoundMeasurement from '../../components/map/CompoundMeasurement';
import CompoundEditor from '../../components/map/CompoundEditor';
import '../../atlas.css';

export default function AdminDashboard() {
  const { orgId: assignedOrg, isSuperAdmin } = useAuth();
  const [params, updateParams] = useSearchParams();
  const orgId = isSuperAdmin ? params.get('org') : assignedOrg;
  const setParams = (values) => updateParams(isSuperAdmin ? { ...values, org: orgId } : values);
  const [bundle, setBundle] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [editingSite, setEditingSite] = useState(false);
  const refresh = useCallback(async () => {
    const { data: org } = await supabase
      .from('organizations')
      .select('slug')
      .eq('id', orgId)
      .single()
      .throwOnError();
    const data = await fetchAllOrgDataFromSupabase(org.slug, supabase);
    setBundle(data);
  }, [orgId]);
  useEffect(() => {
    if (orgId) refresh().catch((e) => setError(e.message));
  }, [orgId, refresh]);
  async function run(task) {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(
        e.code === 'PGRST116'
          ? 'This place changed in another session. Reload the map before editing it again.'
          : e.message,
      );
    } finally {
      setBusy(false);
    }
  }
  const building = bundle?.buildings.find((b) => b.id === params.get('building'));
  const footprint = bundle?.features.find(
    (f) => f.building_id === building?.id && f.kind === 'building',
  );
  const compound =
    bundle?.compounds.find((c) => c.id === (params.get('compound') || footprint?.compound_id)) ||
    bundle?.compounds[0];
  const floors = bundle?.floors.filter((f) => f.building_id === building?.id) || [];
  function selectBuilding(id) {
    setParams({ ...(compound ? { compound: compound.id } : {}), building: id });
  }
  function addCompound(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (busy || !form.has('width') || !form.has('height')) return;
    run(async () => {
      const { data } = await supabase
        .from('compounds')
        .insert({
          org_id: orgId,
          name: form.get('name').trim(),
          width_m: Number(form.get('width')),
          height_m: Number(form.get('height')),
          ...(form.has('boundary') ? { boundary: JSON.parse(form.get('boundary')) } : {}),
        })
        .select()
        .single()
        .throwOnError();
      await refresh();
      setCreating(false);
      setParams({ compound: data.id });
    });
  }
  function updateCompound(event) {
    event.preventDefault();
    if (!compound || busy) return;
    const form = new FormData(event.currentTarget);
    const width_m = Math.round(Number(form.get('width')));
    const height_m = Math.round(Number(form.get('height')));
    const name = String(form.get('name') || '').trim();
    if (!name || !(width_m >= 10 && width_m <= 20000) || !(height_m >= 10 && height_m <= 20000)) {
      setError('Enter a site name and dimensions between 10 and 20,000 m.');
      return;
    }
    run(async () => {
      const patch = { name, width_m, height_m };
      if (compound.boundary?.length >= 3 && (width_m !== compound.width_m || height_m !== compound.height_m)) {
        patch.boundary = fitBoundaryToSite(compound.boundary, width_m, height_m);
      }
      await supabase
        .from('compounds')
        .update(patch)
        .eq('id', compound.id)
        .throwOnError();
      await refresh();
      setEditingSite(false);
    });
  }
  function fitCurrentBoundary() {
    if (!compound?.boundary?.length || busy) return;
    run(async () => {
      const scaled = fitBoundaryToSite(compound.boundary, compound.width_m, compound.height_m);
      await supabase
        .from('compounds')
        .update({ boundary: scaled })
        .eq('id', compound.id)
        .throwOnError();
      await refresh();
    });
  }
  function addFloor(event) {
    event.preventDefault();
    const form = event.currentTarget,
      data = new FormData(form);
    run(async () => {
      const level = Number(data.get('level'));
      if (floors.some((f) => f.level === level))
        throw Error('This building already has a floor at that level.');
      await supabase
        .from('floors')
        .insert({ building_id: building.id, name: data.get('name').trim(), level })
        .throwOnError();
      await refresh();
      form.reset();
    });
  }
  function remove(table, id, description) {
    if (window.confirm('Delete ' + description + ' and its map data permanently?'))
      run(async () => {
        await supabase.from(table).delete().eq('id', id).select('id').single().throwOnError();
        await refresh();
        if (table === 'buildings') setParams(compound ? { compound: compound.id } : {});
        if (table === 'compounds') {
          setEditingSite(false);
          setParams({});
        }
      });
  }
  const unplaced =
    bundle?.buildings.filter(
      (b) => !bundle.features.some((f) => f.kind === 'building' && f.building_id === b.id),
    ) || [];
  if (isSuperAdmin && !orgId) return <Navigate to="/super-admin" replace />;
  return (
    <main className="atlas atlas-studio">
      <header className="atlas-head">
        <div>
          <p>{bundle?.org.name || 'IndoorNav'} / Map studio</p>
          <h1>{building?.name || 'Site maps'}</h1>
        </div>
        {bundle && (
          <Link className="atlas-button" to={'/' + bundle.org.slug}>
            Visitor map <ArrowUpRight size={16} />
          </Link>
        )}
      </header>
      {bundle && !building && <div className="studio-metrics">
        {[[Building2, 'Buildings', bundle.buildings.length], [Layers, 'Floors', bundle.floors.length],
          [DoorOpen, 'Rooms', bundle.rooms.length], [QrCode, 'QR anchors', bundle.qrPoints.length]].map(([Icon, label, value]) => (
          <div key={label}><span className="symbol"><Icon size={19} /></span><span><strong>{value}</strong><small>{label}</small></span></div>
        ))}
      </div>}
      {error && (
        <div role="alert" className="atlas-alert">
          {error} <button onClick={() => run(refresh)}>Reload</button>
        </div>
      )}
      {!bundle ? (
        <p>{error ? 'Map data is unavailable.' : 'Loading maps…'}</p>
      ) : building ? (
        <>
          <button onClick={() => setParams(compound ? { compound: compound.id } : {})}>
            <ArrowLeft size={16} /> {compound?.name || 'Sites'}
          </button>
          <section className="atlas-card">
            <h2>
              <Layers size={20} /> Floors
            </h2>
            <p>
              Draw rooms and corridors on each floor. Use entrance, stair and lift nodes to connect
              the routes.
            </p>
            <div className="atlas-list">
              {floors.map((f) => (
                <div key={f.id} className="atlas-floor">
                  <strong>
                    L{f.level} · {f.name}
                  </strong>
                  <Link
                    className="atlas-button"
                    to={'/admin/buildings/' + building.id + '/floors/' + f.id + '/editor'}
                  >
                    Edit floor →
                  </Link>
                  <Link
                    className="atlas-button"
                    to={'/admin/buildings/' + building.id + '/floors/' + f.id + '/print-qrs'}
                  >
                    Print QRs
                  </Link>
                  <button className="atlas-danger" disabled={busy} onClick={() => remove('floors', f.id, f.name)}>
                    Delete floor
                  </button>
                </div>
              ))}
            </div>
            <form key={floors.length} onSubmit={addFloor} className="atlas-inline">
              <label>
                Floor name
                <input name="name" required placeholder="First floor" />
              </label>
              <label>
                Level
                <input
                  type="number"
                  name="level"
                  required
                  defaultValue={floors.length ? Math.max(...floors.map((f) => f.level)) + 1 : 0}
                />
              </label>
              <button disabled={busy} className="atlas-primary">
                <Plus size={16} /> Add floor
              </button>
            </form>
            <details>
              <summary>Building settings</summary>
              <button
                className="atlas-danger" disabled={busy}
                onClick={() => remove('buildings', building.id, building.name)}
              >
                Delete building
              </button>
            </details>
          </section>
        </>
      ) : (
        <>
          <div className="atlas-bar">
            {bundle.compounds.length > 0 && (
              <label>
                <Map size={17} />
                <select
                  aria-label="Active site"
                  value={compound?.id}
                  onChange={(e) => {
                    setCreating(false);
                    setEditingSite(false);
                    setParams({ compound: e.target.value });
                  }}
                >
                  {bundle.compounds.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {compound && (
              <>
                <button type="button" onClick={() => { setEditingSite((v) => !v); setCreating(false); }}>
                  <Pencil size={15} /> {compound.width_m} × {compound.height_m} m
                </button>
                <button type="button" onClick={() => { setCreating((v) => !v); setEditingSite(false); }}>
                  <Plus size={16} /> New site
                </button>
                <button
                  type="button"
                  className="atlas-danger"
                  disabled={busy}
                  onClick={() => remove('compounds', compound.id, `site "${compound.name}"`)}
                >
                  <Trash2 size={15} /> Remove site
                </button>
              </>
            )}
          </div>
          {editingSite && compound && (
            <form key={compound.id} onSubmit={updateCompound} className="atlas-card">
              <h2>Edit site size</h2>
              <div className="atlas-inline">
                <label>
                  Site name
                  <input name="name" required maxLength={120} defaultValue={compound.name} />
                </label>
                <label>
                  Width (m)
                  <input type="number" name="width" min="10" max="20000" defaultValue={compound.width_m} required />
                </label>
                <label>
                  Depth (m)
                  <input type="number" name="height" min="10" max="20000" defaultValue={compound.height_m} required />
                </label>
                <button type="submit" className="atlas-primary" disabled={busy}>
                  Save site
                </button>
                {compound.boundary?.length >= 3 && (
                  <button type="button" onClick={fitCurrentBoundary} disabled={busy}>
                    <Maximize2 size={15} /> Fit boundary to {compound.width_m} × {compound.height_m} m
                  </button>
                )}
                <button type="button" onClick={() => setEditingSite(false)} disabled={busy}>
                  Cancel
                </button>
              </div>
            </form>
          )}
          {(creating || !compound) && (
            <form onSubmit={addCompound} className="atlas-card">
              <h2>Create a site</h2>
              <label>Site name
                <input name="name" required maxLength={120} placeholder="Main site" />
              </label>
              <CompoundMeasurement busy={busy} />
            </form>
          )}
          {compound && (
            <CompoundEditor
              key={compound.id}
              compound={compound}
              bundle={bundle}
              onBuilding={selectBuilding}
              run={run}
              refresh={refresh}
              busy={busy}
            />
          )}
          {bundle.buildings.length > 0 && (
            <section className="atlas-card">
              <h2><Building2 size={19} /> Buildings</h2>
              <div className="studio-buildings">
                {bundle.buildings.map(b => {
                  const count = bundle.floors.filter(f => f.building_id === b.id).length;
                  return <button key={b.id} className="venue-building" onClick={() => selectBuilding(b.id)}>
                    <BuildingThumbnail type={bundle.org.type} />
                    <span><strong>{b.name}</strong><small>{count} {count === 1 ? 'floor' : 'floors'}
                      {unplaced.some(place => place.id === b.id) ? ' · Awaiting placement' : ''}</small></span>
                    <ArrowUpRight size={16} />
                  </button>;
                })}
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}
