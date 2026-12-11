import { useState } from 'react';
import { X, Ruler, Image as ImageIcon, Check } from 'lucide-react';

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
    <div className="fixed inset-0 z-50 bg-black/40 p-4 flex items-center justify-center">
      <div className="w-full max-w-md rounded-2xl bg-white border border-light-outline-variant p-6 shadow-2xl text-light-on-surface">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Ruler size={18} className="text-light-primary" />
            <h3 className="font-headline text-base font-bold m-0">Calibrate Map Scale</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="w-8 h-8 rounded-full flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <p className="text-sm text-light-on-surface-variant leading-relaxed">
            You drew a calibration line measuring{' '}
            <span className="font-mono font-semibold text-light-primary">
              {pixelDistance.toFixed(1)} px
            </span>
            . How many real-world <strong>metres</strong> does this line represent?
          </p>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-semibold text-light-on-surface">
              Real-world distance (metres)
            </span>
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
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant font-mono text-sm focus:border-light-primary focus:outline-none"
            />
            {error && <p className="text-xs text-light-error">{error}</p>}
          </label>

          <div className="flex gap-2 justify-end pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[40px] px-4 rounded-xl bg-light-surface-container-low border border-light-outline-variant text-xs font-semibold text-light-on-surface-variant cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[40px] px-4 rounded-xl bg-light-primary text-white hover:bg-light-primary-container text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Check size={14} /> Apply Scale
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function BlueprintUploadModal({ currentUrl, onConfirm, onCancel }) {
  const [url, setUrl] = useState(currentUrl?.startsWith('data:') ? '' : currentUrl || '');
  const [error, setError] = useState('');

  async function importImage(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
        throw Error('Choose a PNG, JPEG or WebP floor plan.');
      }
      if (file.size > 1024 * 1024) {
        throw Error('Choose a floor plan under 1 MB for offline storage.');
      }
      const reader = new FileReader();
      reader.onerror = () => setError('The image could not be read.');
      reader.onload = () => onConfirm(reader.result);
      reader.readAsDataURL(file);
    } catch (err) {
      setError(err.message);
    }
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
    <div className="fixed inset-0 z-50 bg-black/40 p-4 flex items-center justify-center">
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-white border border-light-outline-variant p-6 shadow-2xl text-light-on-surface">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <ImageIcon size={18} className="text-light-secondary" />
            <h3 className="font-headline text-base font-bold m-0">Set Blueprint Plan</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="w-8 h-8 rounded-full flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <p className="text-sm text-light-on-surface-variant leading-relaxed">
            Trace an existing plan. Choose an image under 1 MB for offline use or enter a public image URL.
          </p>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-semibold text-light-on-surface">Upload file</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={importImage}
              className="text-xs file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-light-primary file:text-white file:text-xs file:font-semibold cursor-pointer"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-semibold text-light-on-surface">Image URL</span>
            <input
              type="url"
              autoFocus
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setError('');
              }}
              placeholder="https://example.com/floor1.png"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant text-sm focus:border-light-primary focus:outline-none"
            />
            {error && <p className="text-xs text-light-error">{error}</p>}
          </label>

          <div className="flex flex-wrap gap-2 justify-end pt-1">
            {currentUrl && (
              <button
                type="button"
                onClick={() => onConfirm(null)}
                className="mr-auto min-h-[40px] px-3 rounded-xl bg-light-error-container text-light-on-error-container text-xs font-semibold cursor-pointer"
              >
                Remove Blueprint
              </button>
            )}
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[40px] px-4 rounded-xl bg-light-surface-container-low border border-light-outline-variant text-xs font-semibold text-light-on-surface-variant cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[40px] px-4 rounded-xl bg-light-primary text-white hover:bg-light-primary-container text-xs font-semibold cursor-pointer"
            >
              Load Image
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
