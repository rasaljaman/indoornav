import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { X } from 'lucide-react';

export default function QRScanner({ onScanSuccess, onClose }) {
  const dialog = useRef(null);
  const onScanRef = useRef(onScanSuccess);
  onScanRef.current = onScanSuccess;
  const [camStatus, setCamStatus] = useState('starting'); // 'starting' | 'active' | 'error'
  const [camError, setCamError] = useState('');

  useEffect(() => {
    const element = dialog.current;
    element?.showModal?.();
    return () => element?.close?.();
  }, []);

  useEffect(() => {
    const readerId = 'qr-direct-reader';
    const html5Qr = new Html5Qrcode(readerId, { verbose: false });
    let active = true;
    let started = false;

    html5Qr
      .start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 240, height: 240 },
          aspectRatio: 1,
        },
        (decodedText) => {
          if (!active) return;
          active = false;
          onScanRef.current?.(decodedText);
        },
        () => {
          // Ignore non-matching frames
        },
      )
      .then(() => {
        if (!active) {
          void html5Qr.stop().catch(() => {});
          return;
        }
        started = true;
        setCamStatus('active');
      })
      .catch((err) => {
        if (!active) return;
        setCamStatus('error');
        const msg = err?.message || String(err || '');
        setCamError(
          /permission|denied|notallowed/i.test(msg)
            ? 'Camera permission was denied. Allow camera access in browser settings or enter a place manually.'
            : 'Camera could not be started on this device. You can select your place manually.',
        );
      });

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
  }, []);

  return (
    <dialog
      ref={dialog}
      className="fixed inset-0 m-0 w-screen h-[100dvh] max-w-none max-h-none bg-[#1A1C1B] text-[#F9F9F6] p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] flex flex-col justify-between border-0 z-50 overflow-hidden"
      aria-labelledby="qr-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="flex items-center justify-between pt-2 max-w-lg w-full mx-auto shrink-0">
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

      <div className="flex flex-col items-center justify-center gap-4 my-auto max-w-sm w-full mx-auto min-h-0">
        <div className="relative w-full aspect-square max-w-[300px] rounded-2xl overflow-hidden border-2 border-[#B8CF88] bg-[#111311] shadow-lg">
          <div id="qr-direct-reader" className="w-full h-full [&_video]:object-cover [&_video]:w-full [&_video]:h-full" />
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
            <div className="absolute inset-0 flex items-center justify-center bg-[#1A1C1B]/95 p-5 text-center text-xs text-[#FFDBD1]">
              {camError}
            </div>
          )}
        </div>
        <p className="font-body text-xs text-center text-[#E2E4D4] px-2">
          Point your camera at a venue QR code to jump to that location.
        </p>
      </div>

      <div className="pt-2 flex justify-center shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] px-6 rounded-full bg-[#F9F9F6] text-[#1A1C1B] border border-[#C6C8B8] font-label text-xs font-semibold hover:bg-white cursor-pointer"
        >
          Enter Place Manually
        </button>
      </div>
    </dialog>
  );
}
