import { ChevronRight, Search } from 'lucide-react';
import OrganizationIcon from '../../components/ui/OrganizationIcon';
import { useState, useEffect } from 'react';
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
        <img className="directory-art" src="/campus-plan.svg" alt="" />
        <div className="directory-intro">
          <h1>Find your map</h1>
          <p>Choose your campus, hospital, or mall to find buildings, rooms, and walking directions.</p>
          <label className="search-box">
            <Search size={19} aria-hidden="true" />
            <input type="search" aria-label="Search organizations" placeholder="Search organizations..."
              value={searchQuery} onChange={event => setSearchQuery(event.target.value)} />
          </label>
        </div>
      </header>
      <section id="organizations" aria-labelledby="directory-heading">
        <h2 id="directory-heading">Organizations</h2>
        <div className="directory-list">
          {loadingOrgs ? (
            <p role="status" className="directory-empty">Loading organizations…</p>
          ) : filteredOrgs.length ? filteredOrgs.map(org => (
            <Link key={org.id} to={`/${org.slug}`} className="directory-row">
              <OrganizationIcon type={org.type} />
              <span><strong>{org.name}</strong><small>{org.type}</small></span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          )) : (
            <p role="status" className="directory-empty">{searchQuery ? 'No organizations match your search.' : 'No organizations are listed yet.'}</p>
          )}
        </div>
      </section>
      <details id="features" className="directory-help">
        <summary>How indoor maps work</summary>
        <ul>{FEATURES.map(feature => <li key={feature.title}><strong>{feature.title}</strong>{feature.description}</li>)}</ul>
      </details>
    </main>
  );
}
