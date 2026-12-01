import { useEffect, useRef } from 'react';
import { Html5QrcodeScanner, Html5QrcodeScanType } from 'html5-qrcode';
import { X } from 'lucide-react';

export default function QRScanner({ onScanSuccess, onClose }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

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
    <dialog ref={dialog} className="qr-screen" aria-labelledby="qr-title"
      onCancel={event => { event.preventDefault(); onClose(); }}>
      <header>
        <button onClick={onClose} autoFocus aria-label="Close scanner"><X size={22} /></button>
        <h2 id="qr-title">Scan location QR</h2>
      </header>
      <div className="qr-body">
        <div id="reader" className="qr-reader" />
        <p>Align the QR sign inside the frame to find your location.</p>
      </div>
    </dialog>
  );
}
