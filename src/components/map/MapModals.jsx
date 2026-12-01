import { useState } from 'react';
import { X, Ruler, Image as ImageIcon, Check } from 'lucide-react';

/**
 * ScaleCalibrationModal
 * Replaces window.prompt() for setting real-world meters from a measured line.
 */
export function ScaleCalibrationModal({ pixelDistance, onConfirm, onCancel }) {
  const [meters, setMeters] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    const val = parseFloat(meters);
    if (!val || val <= 0) {
      setError('Please enter a valid positive number for real-world meters.');
      return;
    }
    onConfirm(val);
  };

  return (
    <div style={overlayStyle}>
      <div style={modalStyle}>
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Ruler size={18} className="text-blue-700" />
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>Calibrate Map Scale</h3>
          </div>
          <button onClick={onCancel} style={closeBtnStyle}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)', marginBottom: '16px', lineHeight: 1.5 }}>
            You drew a calibration line measuring{' '}
            <span style={{ color: 'var(--color-accent-blue)', fontWeight: 600 }}>{pixelDistance.toFixed(1)} pixels</span>.
            How many real-world <strong>meters</strong> does this line represent?
          </p>

          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              Real-world distance (meters)
            </label>
            <input
              type="number"
              step="any"
              min="0.1"
              autoFocus
              value={meters}
              onChange={(e) => {
                setMeters(e.target.value);
                setError('');
              }}
              placeholder="e.g. 10 or 25.5"
              style={inputStyle}
            />
            {error && <p style={{ color: 'var(--color-error)', fontSize: '0.75rem', marginTop: '4px' }}>{error}</p>}
          </div>

          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
            <button type="button" onClick={onCancel} style={cancelBtnStyle}>
              Cancel
            </button>
            <button type="submit" style={confirmBtnStyle}>
              <Check size={14} style={{ marginRight: '4px' }} />
              Apply Scale
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * BlueprintUploadModal
 * Replaces window.prompt() for entering a blueprint floor plan image URL.
 */
export function BlueprintUploadModal({ currentUrl, onConfirm, onCancel }) {
  const [url, setUrl] = useState(currentUrl?.startsWith('data:') ? '' : currentUrl || '');
  const [error, setError] = useState('');
  async function importImage(event) {
    const file=event.target.files?.[0];
    if (!file) return;
    try {
      if (!['image/png','image/jpeg','image/webp'].includes(file.type)) throw Error('Choose a PNG, JPEG or WebP floor plan.');
      if (file.size>1024*1024) throw Error('Choose a floor plan under 1 MB for offline storage.');
      const reader=new FileReader();
      reader.onerror=()=>setError('The image could not be read.');
      reader.onload=()=>onConfirm(reader.result);
      reader.readAsDataURL(file);
    } catch(err) {setError(err.message);}
  }

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!url.trim()) {
      setError('Please provide a valid image URL');
      return;
    }
    onConfirm(url.trim());
  };

  return (
    <div style={overlayStyle}>
      <div style={modalStyle}>
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ImageIcon size={18} className="text-purple-700" />
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>Set Blueprint Plan</h3>
          </div>
          <button onClick={onCancel} style={closeBtnStyle}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)', marginBottom: '16px', lineHeight: 1.5 }}>
            Trace an existing plan. Choose an image under 1 MB for offline use or enter a public image URL.
          </p>

          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={importImage}/>
            </label>
            <label style={{display:'block',marginTop:12}}>
              Image URL
            </label>
            <input
              type="url"
              autoFocus
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setError('');
              }}
              placeholder="https://example.com/floor1.png"
              style={inputStyle}
            />
            {error && <p style={{ color: 'var(--color-error)', fontSize: '0.75rem', marginTop: '4px' }}>{error}</p>}
          </div>

          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
            {currentUrl && (
              <button
                type="button"
                onClick={() => onConfirm(null)}
                style={{ ...cancelBtnStyle, color: 'var(--color-error)', marginRight: 'auto' }}
              >
                Remove Blueprint
              </button>
            )}
            <button type="button" onClick={onCancel} style={cancelBtnStyle}>
              Cancel
            </button>
            <button type="submit" style={confirmBtnStyle}>
              Load Image
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Modal Styles
const overlayStyle = {
  position: 'fixed',
  inset: 0,
  backgroundColor: 'rgba(32, 42, 55, 0.42)',
  padding: '16px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 100,
};

const modalStyle = {
  width: '100%',
  maxWidth: '420px',
  maxHeight: '90dvh',
  overflowY: 'auto',
  backgroundColor: '#ffffff',
  border: '1px solid var(--color-border)',
  borderRadius: '16px',
  padding: '24px',
  boxShadow: '0 12px 36px #22324729',
  color: 'var(--color-text-primary)',
};

const headerStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  marginBottom: '16px',
};

const closeBtnStyle = {
  background: 'transparent',
  border: 'none',
  color: 'var(--color-text-secondary)',
  cursor: 'pointer',
  padding: '4px',
  borderRadius: '6px',
};

const inputStyle = {
  width: '100%',
  padding: '10px 14px',
  background: 'var(--color-bg-tertiary)',
  border: '1px solid var(--color-border)',
  borderRadius: '8px',
  color: 'var(--color-text-primary)',
  fontSize: '0.9rem',
  boxSizing: 'border-box',
};

const cancelBtnStyle = {
  padding: '8px 16px',
  background: 'var(--color-bg-tertiary)',
  border: '1px solid var(--color-border)',
  borderRadius: '8px',
  color: 'var(--color-text-secondary)',
  cursor: 'pointer',
  fontSize: '0.85rem',
  fontWeight: 500,
};

const confirmBtnStyle = {
  padding: '8px 16px',
  background: '#2563eb',
  border: 'none',
  borderRadius: '8px',
  color: '#ffffff',
  cursor: 'pointer',
  fontSize: '0.85rem',
  fontWeight: 600,
  display: 'flex',
  alignItems: 'center',
};
