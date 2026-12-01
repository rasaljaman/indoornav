import { useEffect } from 'react';
import { Html5QrcodeScanner, Html5QrcodeScanType } from 'html5-qrcode';
import { X } from 'lucide-react';

export default function QRScanner({ onScanSuccess, onClose }) {
  useEffect(() => {
    // Initialize Scanner
    const scanner = new Html5QrcodeScanner(
      "reader",
      { 
        fps: 10, 
        qrbox: { width: 250, height: 250 },
        supportedScanTypes: [Html5QrcodeScanType.SCAN_TYPE_CAMERA],
        rememberLastUsedCamera: true,
      },
      false
    );

    let finished = false;

    scanner.render(
      (decodedText) => {
        if (finished) return;
        finished = true;
        onScanSuccess(decodedText);
      },
      () => {
        // Ignoring scan errors, as they fire continuously when no QR is in frame
      }
    );

    return () => {
      finished = true;
      scanner.clear().catch(e => console.error("Failed to clear scanner", e));
    };
  }, [onScanSuccess]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex flex-col items-center justify-center">
      <button 
        onClick={onClose}
        aria-label="Close scanner" className="absolute top-4 right-4 p-2 bg-white rounded-full"
      >
        <X size={24} />
      </button>

      <div className="w-[calc(100%-2rem)] max-w-md max-h-[80dvh] overflow-auto bg-white rounded-2xl p-6 shadow-xl">
        <h2 className="text-text-primary text-center text-xl font-semibold mb-4">
          Scan location QR
        </h2>
        <div className="bg-white rounded-xl overflow-hidden border border-border">
          <div id="reader" className="w-full"></div>
        </div>
        <p className="text-text-secondary text-center mt-6 text-sm">
          Point your camera at an IndoorNav QR code on the wall to locate yourself.
        </p>
      </div>

      <style>{`
        #reader { border: none !important; }
        #reader__dashboard_section_csr span { color: #333 !important; }
        #reader__dashboard_section_swaplink { color: #0b57d0 !important; text-decoration: none; }
        #reader button {
          background: #0b57d0;
          color: white;
          border: none;
          padding: 8px 16px;
          border-radius: 6px;
          cursor: pointer;
          margin: 10px 0;
        }
      `}</style>
    </div>
  );
}
