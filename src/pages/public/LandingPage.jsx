import { Accessibility, ArrowRight, ChevronRight, CirclePlay, Download, Layers, QrCode, Search } from 'lucide-react';
import BuildingThumbnail from '../../components/ui/BuildingThumbnail';
import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { listDownloadedOrganizations } from '../../lib/offlineCache';

const FEATURES = [
  {
    title: 'Scan a QR sign',
    description: 'Scan a QR code, get your position instantly. No GPS needed indoors.',
  },
  {
    title: 'Use a downloaded map',
    description: 'Download a site on your first visit and use its map again in corridors with poor reception.',
  },
  {
    title: 'Routes that avoid stairs',
    description: 'Choose a mapped lift or ramp connection when planning a route between floors.',
  },
  {
    title: 'Find your position',
    description: 'The blue dot shows your position and heading as you walk.',
  },
  {
    title: 'Switch floors',
    description: 'Follow stairs, lifts, or ramps to reach another floor.',
  },
  {
    title: 'Create a map',
    description: 'Admins can draw a floor plan or walk a corridor to mark a route.',
  },
];

export default function LandingPage() {
  const guide = useRef(null);
  const [organizations, setOrganizations] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingOrgs, setLoadingOrgs] = useState(true);

  useEffect(() => {
    loadOrganizations();
  }, []);

  async function loadOrganizations() {
    try {
      if (!navigator.onLine) {
        setOrganizations(await listDownloadedOrganizations());
        return;
      }
      const { data, error } = await supabase
        .from('organizations')
        .select('id, name, type, slug')
        .order('name');

      if (error) throw error;
      setOrganizations(data || []);
    } catch (err) {
      console.warn('Could not load organizations:', err.message);
      setOrganizations(await listDownloadedOrganizations().catch(()=>[]));
    } finally {
      setLoadingOrgs(false);
    }
  }

  const filteredOrgs = organizations.filter(org =>
    org.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <main className="directory">
      <header className="directory-head">
        <div className="directory-intro">
          <h1>Navigate any<br /><span>indoor space.</span></h1>
          <p>Find rooms, follow walking routes, and move between floors with confidence.</p>
          <div className="hero-actions">
            <a href="#organizations" className="btn-primary">Find a building <ArrowRight size={18} /></a>
            <button className="btn-secondary" onClick={() => {
              guide.current.open = true;
              guide.current.scrollIntoView({ block: 'start' });
              guide.current.querySelector('summary').focus({ preventScroll: true });
            }}><CirclePlay size={18} /> How it works</button>
          </div>
        </div>
        <img className="directory-art" src="/indoor-guide.webp" alt="Illustrated floor plan with a blue walking route through connected rooms" fetchPriority="high" />
      </header>
      <ul className="feature-strip" aria-label="Map features">
        {[[QrCode, 'QR navigation'], [Layers, 'Multi-floor'], [Accessibility, 'Accessible routes'], [Download, 'Offline maps']].map(([Icon,label]) =>
          <li key={label}><span><Icon size={21} /></span>{label}</li>
        )}
      </ul>
      <section id="organizations" aria-labelledby="directory-heading">
        <h2 id="directory-heading">Find an organization</h2>
        <label className="search-box">
          <Search size={19} aria-hidden="true" />
          <input type="search" aria-label="Search organizations" placeholder="Search campus, hospital, mall…"
            value={searchQuery} onChange={event => setSearchQuery(event.target.value)} />
        </label>
        <div className="directory-list">
          {loadingOrgs ? (
            <p role="status" className="directory-empty">Loading organizations…</p>
          ) : filteredOrgs.length ? filteredOrgs.map(org => (
            <Link key={org.id} to={`/${org.slug}`} className="directory-row">
              <BuildingThumbnail type={org.type} />
              <span><strong>{org.name}</strong><small>{org.type}</small></span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          )) : (
            <p role="status" className="directory-empty">{searchQuery ? 'No organizations match your search.' : 'No organizations are listed yet.'}</p>
          )}
        </div>
      </section>
      <details ref={guide} id="features" className="directory-help">
        <summary>How indoor maps work</summary>
        <ul>{FEATURES.map(feature => <li key={feature.title}><strong>{feature.title}</strong>{feature.description}</li>)}</ul>
      </details>
    </main>
  );
}
