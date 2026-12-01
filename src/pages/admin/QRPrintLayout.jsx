import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowLeft, Printer, Loader2 } from 'lucide-react';

export default function QRPrintLayout() {
  const { buildingId, floorId } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [qrPoints, setQrPoints] = useState([]);
  const [visitorAddress,setVisitorAddress]=useState(import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin);
  const [error,setError]=useState('');
  let base;
  try {
    const url=new URL(visitorAddress);
    if(['https:','http:'].includes(url.protocol)) base=url.origin;
  } catch { /* Incomplete address while typing. */ }
  const [floorName, setFloorName] = useState('');

  useEffect(() => {
    async function loadData() {
      try {
        const { data: floor } = await supabase
          .from('floors')
          .select('name,building_id')
          .eq('id', floorId)
          .single().throwOnError();
        if (floor.building_id !== buildingId) throw Error('The floor belongs to another building.');
        setFloorName(floor.name);

        // Fetch nodes for this floor that have QRs
        const { data: nodes } = await supabase
          .from('nodes')
          .select('id,label,type,x,y')
          .eq('floor_id', floorId).throwOnError();
        
        if (nodes && nodes.length > 0) {
          const nodeIds = nodes.map(n => n.id);
          const { data: qrs } = await supabase
            .from('qr_points')
            .select('*')
            .in('node_id', nodeIds).throwOnError();
          if (qrs) setQrPoints(qrs.map(q=>({...q,node:nodes.find(n=>n.id===q.node_id)})));
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [floorId,buildingId]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="animate-spin" />
      </div>
    );
  }

  return (
    <div className="bg-white text-black min-h-screen">
      {/* Non-printable header */}
      <div className="print:hidden p-4 border-b border-border flex flex-wrap gap-3 justify-between items-center bg-white text-text-primary">
        <button onClick={() => navigate(-1)} className="btn-secondary">
          <ArrowLeft size={20} /> Back
        </button>
        <h1 className="font-semibold text-lg">Print QR Anchors - {floorName}</h1>
        <button 
          disabled={!base || !qrPoints.length} onClick={() => window.print()}
          className="btn-primary"
        >
          <Printer size={20} /> Print (A4)
        </button>
      </div>

      <div className="print:hidden p-4 max-w-5xl mx-auto">
        <label>Visitor app address <input aria-label="Visitor app address" className="input-field mt-1 mb-2 max-w-lg" type="url" value={visitorAddress} onChange={e=>setVisitorAddress(e.target.value)}/></label>
        {!base ? <p>Enter the full address of the visitor app.</p> : ['localhost','127.0.0.1'].includes(new URL(base).hostname) && <p>For signs that open on visitors’ phones, enter the published IndoorNav address before printing.</p>}
        {error && <p role="alert">{error}</p>}
        {!error && !qrPoints.length && <p>Assign QR anchors to waypoints in the floor editor and save the floor first.</p>}
      </div>
      {/* Printable Grid */}
      <div className="p-8 print:p-0">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 print:grid-cols-3 gap-8 print:gap-4 max-w-5xl mx-auto">
          {qrPoints.filter(()=>base).map(qr => (
            <div key={qr.id} className="border-2 border-dashed border-gray-300 p-6 flex flex-col items-center justify-center rounded-xl text-center page-break-inside-avoid">
              <h2 className="text-xl font-bold mb-4 font-sans text-gray-800">{floorName}</h2>
              <div className="bg-white p-2 rounded shadow-sm">
                <QRCodeSVG 
                  value={new URL(new URL(qr.qr_code_value, window.location.origin).pathname + '?loc=' + encodeURIComponent(qr.node_id),base).href}
                  size={150}
                  level="H"
                  includeMargin={true}
                />
              </div>
              <p className="mt-4 text-sm text-gray-500 font-mono break-all max-w-[200px]">
                {qr.node?.label || qr.node?.type} · {Math.round(qr.node?.x)}, {Math.round(qr.node?.y)}
              </p>
              <p className="text-xs text-gray-400 mt-2">Scan to pinpoint your location</p>
            </div>
          ))}
          {qrPoints.length === 0 && (
            <div className="col-span-full text-center text-gray-500 py-12">
              No QR codes assigned for this floor yet. Add them in the Map Editor!
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
