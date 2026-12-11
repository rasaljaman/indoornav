import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Building2,
  ChevronDown,
  DoorOpen,
  Layers,
  LogOut,
  Maximize2,
  MoreVertical,
  Plus,
  QrCode,
  Ruler,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { fitBoundaryToSite } from '../../lib/compoundBoundary';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabase';
import { fetchAllOrgDataFromSupabase } from '../../lib/offlineCache';
import CompoundMeasurement from '../../components/map/CompoundMeasurement';
import CompoundEditor from '../../components/map/CompoundEditor';
import { BrandLogo } from '../../components/ui/BrandMark';
import '../../atlas.css';

export default function AdminDashboard() {
  const { orgId: assignedOrg, isSuperAdmin, signOut } = useAuth();
  const navigate = useNavigate();
  const [params, updateParams] = useSearchParams();
  const orgId = isSuperAdmin ? params.get('org') : assignedOrg;
  const setParams = (values) => updateParams(isSuperAdmin ? { ...values, org: orgId } : values);

  const [bundle, setBundle] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [editingSite, setEditingSite] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const overflowRef = useRef(null);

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

  useEffect(() => {
    if (!overflowOpen) return undefined;
    function handleOutside(e) {
      if (overflowRef.current && !overflowRef.current.contains(e.target)) {
        setOverflowOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [overflowOpen]);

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
      if (
        compound.boundary?.length >= 3 &&
        (width_m !== compound.width_m || height_m !== compound.height_m)
      ) {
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
      setOverflowOpen(false);
    });
  }

  function addFloor(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    run(async () => {
      const level = Number(data.get('level'));
      if (floors.some((f) => f.level === level)) {
        throw Error('This building already has a floor at that level.');
      }
      await supabase
        .from('floors')
        .insert({ building_id: building.id, name: data.get('name').trim(), level })
        .throwOnError();
      await refresh();
      form.reset();
    });
  }

  function remove(table, id, description) {
    if (window.confirm('Delete ' + description + ' and its map data permanently?')) {
      run(async () => {
        await supabase.from(table).delete().eq('id', id).select('id').single().throwOnError();
        await refresh();
        if (table === 'buildings') setParams(compound ? { compound: compound.id } : {});
        if (table === 'compounds') {
          setEditingSite(false);
          setOverflowOpen(false);
          setParams({});
        }
      });
    }
  }

  async function handleSignOut() {
    setOverflowOpen(false);
    try {
      await signOut();
      navigate('/');
    } catch (err) {
      setError(err.message);
    }
  }

  if (isSuperAdmin && !orgId) return <Navigate to="/super-admin" replace />;

  return (
    <div className="h-[100dvh] w-full bg-light-surface text-light-on-surface font-body flex flex-col overflow-hidden">
      {/* Studio Top Bar */}
      <header className="relative z-30 bg-white border-b border-light-outline-variant px-3 py-2 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Link to="/" aria-label="IndoorNav Directory" className="inline-flex items-center justify-center w-9 h-9 shrink-0">
            <BrandLogo className="w-6 h-7 text-light-primary" />
          </Link>

          {building ? (
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setParams(compound ? { compound: compound.id } : {})}
                className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-full bg-light-surface-container border border-light-outline-variant text-xs font-semibold text-light-on-surface hover:bg-light-surface-container-high cursor-pointer shrink-0"
              >
                <ArrowLeft size={14} /> {compound?.name || 'Site'}
              </button>
              <span className="font-headline text-sm md:text-base font-bold text-light-on-surface truncate">
                {building.name}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 min-w-0">
              {bundle?.compounds?.length > 0 ? (
                <div className="relative inline-flex items-center min-h-[36px] px-3.5 rounded-full bg-light-surface-container border border-light-outline-variant text-xs font-semibold text-light-on-surface max-w-[180px] sm:max-w-xs hover:bg-light-surface-container-high transition-colors">
                  <span className="truncate">{compound?.name || 'Select site'}</span>
                  <ChevronDown
                    size={14}
                    className="ml-1.5 text-light-on-surface-variant shrink-0"
                    aria-hidden="true"
                  />
                  <select
                    aria-label="Active site"
                    value={compound?.id || ''}
                    onChange={(e) => {
                      setCreating(false);
                      setEditingSite(false);
                      setParams({ compound: e.target.value });
                    }}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  >
                    {bundle.compounds.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <span className="font-headline text-sm font-bold text-light-on-surface truncate">
                  {bundle?.org.name || 'Map Studio'}
                </span>
              )}

              {bundle && (
                <div className="hidden md:flex items-center gap-1.5 text-[11px] font-mono text-light-on-surface-variant ml-1">
                  <span className="px-2 py-0.5 rounded-full bg-light-surface-container">
                    {bundle.buildings.length} bldgs
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-light-surface-container">
                    {bundle.floors.length} floors
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-light-surface-container">
                    {bundle.qrPoints.length} QRs
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0" ref={overflowRef}>
          {bundle && (
            <Link
              to={`/${bundle.org.slug}`}
              className="hidden sm:inline-flex items-center gap-1 min-h-[38px] px-3 rounded-full bg-light-surface-container-low border border-light-outline-variant text-xs font-semibold text-light-primary hover:bg-light-surface-container"
            >
              Visitor map <ArrowUpRight size={14} />
            </Link>
          )}

          {!building && (
            <button
              type="button"
              onClick={() => {
                setCreating(true);
                setEditingSite(false);
                setOverflowOpen(false);
              }}
              className="inline-flex items-center gap-1 min-h-[38px] px-3.5 rounded-full bg-light-primary text-white hover:bg-light-primary-container font-label text-xs font-semibold cursor-pointer"
            >
              <Plus size={15} /> Site
            </button>
          )}

          <button
            type="button"
            aria-label="Studio options"
            aria-expanded={overflowOpen}
            onClick={() => setOverflowOpen((prev) => !prev)}
            className="w-9 h-9 rounded-full hover:bg-light-surface-container-low flex items-center justify-center text-light-on-surface cursor-pointer"
          >
            <MoreVertical size={18} />
          </button>

          {/* Overflow Menu */}
          {overflowOpen && (
            <div className="absolute top-12 right-3 z-50 w-64 rounded-2xl bg-white border border-light-outline-variant shadow-xl p-2 flex flex-col gap-1">
              {compound && (
                <>
                  <div className="px-3 py-2 border-b border-light-outline-variant">
                    <span className="block text-[11px] font-semibold text-light-on-surface-variant">
                      {bundle?.org?.name} · Dimensions
                    </span>
                    <span className="font-mono text-xs font-semibold text-light-on-surface tabular-nums">
                      {compound.width_m} m × {compound.height_m} m
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSite(true);
                      setCreating(false);
                      setOverflowOpen(false);
                    }}
                    className="flex items-center gap-2.5 min-h-[40px] px-3 rounded-xl hover:bg-light-surface-container-low text-left text-xs font-semibold text-light-on-surface cursor-pointer"
                  >
                    <Ruler size={16} className="text-light-primary" />
                    Edit site size
                  </button>
                  {compound.boundary?.length >= 3 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={fitCurrentBoundary}
                      className="flex items-center gap-2.5 min-h-[40px] px-3 rounded-xl hover:bg-light-surface-container-low text-left text-xs font-semibold text-light-on-surface cursor-pointer"
                    >
                      <Maximize2 size={16} className="text-light-primary" />
                      Fit boundary to site
                    </button>
                  )}
                </>
              )}

              {bundle && (
                <Link
                  to={`/${bundle.org.slug}`}
                  onClick={() => setOverflowOpen(false)}
                  className="flex items-center gap-2.5 min-h-[40px] px-3 rounded-xl hover:bg-light-surface-container-low text-xs font-semibold text-light-primary"
                >
                  <ArrowUpRight size={16} />
                  Open Visitor Map
                </Link>
              )}

              {isSuperAdmin && (
                <Link
                  to="/super-admin"
                  onClick={() => setOverflowOpen(false)}
                  className="flex items-center gap-2.5 min-h-[40px] px-3 rounded-xl hover:bg-light-surface-container-low text-xs font-semibold text-light-on-surface"
                >
                  <ShieldCheck size={16} className="text-light-secondary" />
                  Super Admin Dashboard
                </Link>
              )}

              {compound && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => remove('compounds', compound.id, `site "${compound.name}"`)}
                  className="flex items-center gap-2.5 min-h-[40px] px-3 rounded-xl hover:bg-light-error-container text-left text-xs font-semibold text-light-error cursor-pointer"
                >
                  <Trash2 size={16} />
                  Remove site
                </button>
              )}

              <button
                type="button"
                onClick={handleSignOut}
                className="flex items-center gap-2.5 min-h-[40px] px-3 rounded-xl hover:bg-light-surface-container-low text-left text-xs font-semibold text-light-on-surface-variant border-t border-light-outline-variant mt-1 pt-1 cursor-pointer"
              >
                <LogOut size={16} />
                Sign Out
              </button>
            </div>
          )}
        </div>
      </header>

      {error && (
        <div role="alert" className="bg-light-error-container text-light-on-error-container px-4 py-2 text-xs font-medium flex items-center justify-between gap-2 shrink-0">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => run(refresh)}
            className="px-2.5 py-1 rounded-lg bg-white text-light-error font-semibold cursor-pointer"
          >
            Reload
          </button>
        </div>
      )}

      {/* MAIN STUDIO CONTENT */}
      {!bundle ? (
        <main className="flex-1 flex items-center justify-center p-6 text-sm text-light-on-surface-variant">
          {error ? 'Map data is unavailable.' : 'Loading Map Studio…'}
        </main>
      ) : building ? (
        /* BUILDING FLOORS MANAGEMENT VIEW */
        <main className="flex-1 overflow-y-auto px-4 py-5">
          <div className="max-w-3xl mx-auto flex flex-col gap-4">
            {/* Compact Stats Row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                { icon: Building2, label: 'Buildings', value: bundle.buildings.length },
                { icon: Layers, label: 'Building Floors', value: floors.length },
                {
                  icon: DoorOpen,
                  label: 'Spaces',
                  value: bundle.rooms.filter((r) => floors.some((f) => f.id === r.floor_id)).length,
                },
                {
                  icon: QrCode,
                  label: 'QR Anchors',
                  value: bundle.qrPoints.filter((q) =>
                    bundle.nodes.some((n) => n.id === q.node_id && floors.some((f) => f.id === n.floor_id)),
                  ).length,
                },
              ].map(({ icon: Icon, label, value }) => (
                <div
                  key={label}
                  className="p-3 rounded-2xl bg-white border border-light-outline-variant flex items-center gap-3"
                >
                  <span className="w-9 h-9 rounded-xl bg-light-surface-container flex items-center justify-center text-light-primary shrink-0">
                    <Icon size={18} />
                  </span>
                  <div className="min-w-0">
                    <strong className="block font-headline text-base font-bold text-light-on-surface tabular-nums">
                      {value}
                    </strong>
                    <span className="block text-[11px] text-light-on-surface-variant truncate">{label}</span>
                  </div>
                </div>
              ))}
            </div>

            <section className="rounded-2xl bg-white border border-light-outline-variant p-4 md:p-5 flex flex-col gap-4">
              <div>
                <h1 className="font-headline text-lg font-bold text-light-on-surface flex items-center gap-2">
                  <Layers size={19} className="text-light-primary" /> {building.name} · Floors
                </h1>
                <p className="text-xs text-light-on-surface-variant mt-0.5">
                  Draw rooms, walls, and corridors on each floor. Connect entrance, stairs, and lift nodes for multi-floor routing.
                </p>
              </div>

              <div className="flex flex-col gap-2">
                {floors.length ? (
                  floors.map((f) => (
                    <div
                      key={f.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant"
                    >
                      <span className="font-mono text-sm font-medium text-light-on-surface">
                        L{f.level} · {f.name}
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Link
                          to={`/admin/buildings/${building.id}/floors/${f.id}/editor`}
                          className="min-h-[36px] px-3.5 inline-flex items-center rounded-lg bg-light-primary text-white hover:bg-light-primary-container font-label text-xs font-semibold"
                        >
                          Floor Editor
                        </Link>
                        <Link
                          to={`/admin/buildings/${building.id}/floors/${f.id}/print-qrs`}
                          className="min-h-[36px] px-3 inline-flex items-center rounded-lg bg-white border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container font-label text-xs font-semibold"
                        >
                          QR Print
                        </Link>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => remove('floors', f.id, f.name)}
                          className="min-h-[36px] px-2.5 inline-flex items-center rounded-lg bg-light-error-container text-light-on-error-container text-xs font-semibold cursor-pointer"
                          title="Delete floor"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-light-on-surface-variant">No floors added yet.</p>
                )}
              </div>

              <form key={floors.length} onSubmit={addFloor} className="grid grid-cols-1 sm:grid-cols-[1fr_100px_auto] gap-2.5 pt-2 border-t border-light-outline-variant">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-xs font-semibold text-light-on-surface">Floor name</span>
                  <input
                    name="name"
                    required
                    placeholder="First floor"
                    className="w-full min-h-[42px] px-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant text-sm"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-xs font-semibold text-light-on-surface">Level</span>
                  <input
                    type="number"
                    name="level"
                    required
                    defaultValue={floors.length ? Math.max(...floors.map((f) => f.level)) + 1 : 0}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant font-mono text-sm"
                  />
                </label>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full sm:w-auto min-h-[42px] px-4 rounded-xl bg-light-primary text-white hover:bg-light-primary-container font-label text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus size={15} /> Add floor
                  </button>
                </div>
              </form>

              <details className="pt-2 border-t border-light-outline-variant text-xs">
                <summary className="cursor-pointer font-semibold text-light-on-surface-variant">
                  Building settings
                </summary>
                <div className="pt-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => remove('buildings', building.id, building.name)}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-light-error-container text-light-on-error-container font-semibold cursor-pointer"
                  >
                    <Trash2 size={14} /> Delete building permanently
                  </button>
                </div>
              </details>
            </section>
          </div>
        </main>
      ) : compound ? (
        /* SITE EDITOR CANVAS WORKSPACE */
        <CompoundEditor
          key={compound.id}
          compound={compound}
          bundle={bundle}
          onBuilding={selectBuilding}
          run={run}
          refresh={refresh}
          busy={busy}
        />
      ) : (
        /* EMPTY SITE WORKSPACE -> CREATE SITE */
        <main className="flex-1 overflow-y-auto px-4 py-6 flex items-center justify-center">
          <form
            onSubmit={addCompound}
            className="w-full max-w-md rounded-2xl bg-white border border-light-outline-variant p-5 flex flex-col gap-4 shadow-sm"
          >
            <div>
              <h1 className="font-headline text-lg font-bold text-light-on-surface">Create a Site</h1>
              <p className="text-xs text-light-on-surface-variant mt-0.5">
                Start by naming your site and choosing how to define its dimensions or outline.
              </p>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-label text-xs font-semibold text-light-on-surface">Site name</span>
              <input
                name="name"
                required
                maxLength={120}
                placeholder="North Campus"
                className="w-full min-h-[44px] px-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant text-sm"
              />
            </label>
            <CompoundMeasurement busy={busy} />
          </form>
        </main>
      )}

      {/* MODAL / SHEET: CREATE NEW SITE */}
      {creating && compound && (
        <div className="fixed inset-0 z-50 bg-black/35 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={addCompound}
            className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white border border-light-outline-variant p-5 shadow-2xl max-h-[90dvh] overflow-y-auto flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-base font-bold text-light-on-surface">Create a Site</h2>
              <button
                type="button"
                aria-label="Close create site"
                onClick={() => setCreating(false)}
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-light-surface-container-low cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-label text-xs font-semibold text-light-on-surface">Site name</span>
              <input
                name="name"
                required
                maxLength={120}
                placeholder="Main site"
                className="w-full min-h-[44px] px-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant text-sm"
              />
            </label>
            <CompoundMeasurement busy={busy} />
          </form>
        </div>
      )}

      {/* MODAL / SHEET: EDIT SITE SIZE */}
      {editingSite && compound && (
        <div className="fixed inset-0 z-50 bg-black/35 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            key={compound.id}
            onSubmit={updateCompound}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-light-outline-variant p-5 shadow-2xl flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-base font-bold text-light-on-surface">Edit site size</h2>
              <button
                type="button"
                aria-label="Close edit site"
                onClick={() => setEditingSite(false)}
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-light-surface-container-low cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <label className="flex flex-col gap-1">
              <span className="font-label text-xs font-semibold text-light-on-surface">Site name</span>
              <input
                name="name"
                required
                maxLength={120}
                defaultValue={compound.name}
                className="w-full min-h-[44px] px-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant text-sm"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-xs font-semibold text-light-on-surface">Width (m)</span>
                <input
                  type="number"
                  name="width"
                  min="10"
                  max="20000"
                  defaultValue={compound.width_m}
                  required
                  className="w-full min-h-[44px] px-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant font-mono text-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-xs font-semibold text-light-on-surface">Depth (m)</span>
                <input
                  type="number"
                  name="height"
                  min="10"
                  max="20000"
                  defaultValue={compound.height_m}
                  required
                  className="w-full min-h-[44px] px-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant font-mono text-sm"
                />
              </label>
            </div>

            {compound.boundary?.length >= 3 && (
              <button
                type="button"
                onClick={fitCurrentBoundary}
                disabled={busy}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant text-xs font-semibold text-light-primary cursor-pointer"
              >
                <Maximize2 size={14} /> Fit boundary to {compound.width_m} × {compound.height_m} m
              </button>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingSite(false)}
                disabled={busy}
                className="min-h-[42px] rounded-xl bg-white border border-light-outline-variant text-xs font-semibold text-light-on-surface cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[42px] rounded-xl bg-light-primary text-white hover:bg-light-primary-container text-xs font-semibold cursor-pointer"
              >
                Save site
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
