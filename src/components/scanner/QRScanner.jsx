import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { X, RefreshCw } from 'lucide-react';

export default function QRScanner({ onScanSuccess, onClose }) {
  const onScanRef = useRef(onScanSuccess);
  onScanRef.current = onScanSuccess;
  const [camStatus, setCamStatus] = useState('starting'); // 'starting' | 'active' | 'error'
  const [camError, setCamError] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    const readerId = 'qr-direct-reader';
    const html5Qr = new Html5Qrcode(readerId, { verbose: false });
    let active = true;
    let started = false;

    const startCamera = async () => {
      setCamStatus('starting');
      setCamError('');

      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setCamStatus('error');
        setCamError('Camera access requires HTTPS. Please enter your place manually.');
        return;
      }

      // Explicitly request camera permission first so the browser shows the native
      // Allow / Allow this time / Don't allow prompt immediately on open.
      let tempStream = null;
      try {
        try {
          tempStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'user' } },
            audio: false,
          });
        } catch (firstErr) {
          if (firstErr?.name === 'OverconstrainedError' || firstErr?.name === 'NotFoundError') {
            tempStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } else {
            throw firstErr;
          }
        }
      } catch (err) {
        if (!active) return;
        setCamStatus('error');
        const msg = err?.name || err?.message || String(err || '');
        setCamError(
          /NotAllowedError|PermissionDeniedError|permission|denied/i.test(msg)
            ? 'Camera permission was denied. Tap "Try Again" or allow camera access in browser settings.'
            : 'Camera could not be started on this device. You can select your place manually.',
        );
        return;
      } finally {
        if (tempStream) {
          tempStream.getTracks().forEach((track) => track.stop());
        }
      }

      if (!active) return;

      const config = {
        fps: 10,
        qrbox: { width: 220, height: 220 },
        aspectRatio: 1,
      };

      const onDecoded = (decodedText) => {
        if (!active) return;
        active = false;
        onScanRef.current?.(decodedText);
      };

      const onFrameError = () => {
        // Ignore non-matching frames
      };

      try {
        await html5Qr.start({ facingMode: 'user' }, config, onDecoded, onFrameError);
        if (!active) {
          await html5Qr.stop().catch(() => {});
          return;
        }
        started = true;
        setCamStatus('active');
      } catch (startErr) {
        // Fallback: enumerate cameras and prefer front-facing if available
        try {
          const cameras = await Html5Qrcode.getCameras();
          if (!active) return;
          if (cameras && cameras.length > 0) {
            const frontCam =
              cameras.find((cam) => /front|user|facetime/i.test(cam.label || '')) || cameras[0];
            await html5Qr.start(frontCam.id, config, onDecoded, onFrameError);
            if (!active) {
              await html5Qr.stop().catch(() => {});
              return;
            }
            started = true;
            setCamStatus('active');
            return;
          }
        } catch {
          // Fall through to error state below
        }

        if (!active) return;
        setCamStatus('error');
        const msg = startErr?.name || startErr?.message || String(startErr || '');
        setCamError(
          /NotAllowedError|PermissionDeniedError|permission|denied/i.test(msg)
            ? 'Camera permission was denied. Tap "Try Again" or allow camera access in browser settings.'
            : 'Camera could not be started on this device. You can select your place manually.',
        );
      }
    };

    void startCamera();

    return () => {
      active = false;
      if (started) {
        html5Qr
          .stop()
          .then(() => html5Qr.clear())
          .catch(() => {});
      } else {
        try {
          html5Qr.clear();
        } catch {
          // Scanner was not initialized
        }
      }
    };
  }, [retryCount]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-title"
      className="fixed inset-0 z-50 bg-[#1A1C1B] text-[#F9F9F6] px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] flex flex-col justify-between overflow-y-auto"
    >
      <header className="flex items-center justify-between max-w-lg w-full mx-auto shrink-0">
        <h2 id="qr-title" className="font-headline text-lg font-semibold text-[#F9F9F6]">
          QR Code Scanner
        </h2>
        <button
          type="button"
          onClick={onClose}
          autoFocus
          aria-label="Close scanner"
          className="w-11 h-11 rounded-full bg-white/95 text-[#1A1C1B] flex items-center justify-center hover:bg-white transition-colors cursor-pointer shrink-0"
        >
          <X size={20} />
        </button>
      </header>

      <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-3 py-3 max-w-sm w-full mx-auto">
        <div className="relative w-full aspect-square max-w-[270px] sm:max-w-[300px] max-h-[52vh] rounded-2xl overflow-hidden border-2 border-[#B8CF88] bg-[#111311] shadow-lg">
          <div
            id="qr-direct-reader"
            className="w-full h-full [&_video]:object-cover [&_video]:w-full [&_video]:h-full [&_video]:scale-x-[-1]"
          />
          {/* Clean IndoorNav corner brackets */}
          <div className="pointer-events-none absolute inset-4">
            <span className="absolute top-0 left-0 w-6 h-6 border-t-3 border-l-3 border-[#B8CF88] rounded-tl-md" />
            <span className="absolute top-0 right-0 w-6 h-6 border-t-3 border-r-3 border-[#B8CF88] rounded-tr-md" />
            <span className="absolute bottom-0 left-0 w-6 h-6 border-b-3 border-l-3 border-[#B8CF88] rounded-bl-md" />
            <span className="absolute bottom-0 right-0 w-6 h-6 border-b-3 border-r-3 border-[#B8CF88] rounded-br-md" />
          </div>
          {camStatus === 'starting' && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#1A1C1B]/80 text-xs text-[#E2E4D4]">
              Opening camera…
            </div>
          )}
          {camStatus === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#1A1C1B]/95 p-5 text-center text-xs text-[#FFDBD1]">
              <p>{camError}</p>
              <button
                type="button"
                onClick={() => setRetryCount((c) => c + 1)}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full bg-[#B8CF88] text-[#1A1C1B] font-label text-xs font-semibold hover:bg-[#c7dc9a] cursor-pointer"
              >
                <RefreshCw size={14} />
                Try Again
              </button>
            </div>
          )}
        </div>
        <p className="font-body text-xs text-center text-[#E2E4D4] px-2">
          Point your front camera at a venue QR code to jump to that location.
        </p>
      </div>

      <div className="pt-2 pb-2 flex justify-center shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] px-6 rounded-full bg-[#F9F9F6] text-[#1A1C1B] border border-[#C6C8B8] font-label text-xs font-semibold hover:bg-white cursor-pointer"
        >
          Enter Place Manually
        </button>
      </div>
    </div>
  );
}
