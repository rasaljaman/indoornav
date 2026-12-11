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
    const scanner = new Html5QrcodeScanner(
      'reader',
      {
        fps: 10,
        qrbox: { width: 250, height: 250 },
        supportedScanTypes: [Html5QrcodeScanType.SCAN_TYPE_CAMERA],
        rememberLastUsedCamera: true,
      },
      false,
    );

    let finished = false;

    scanner.render(
      (decodedText) => {
        if (finished) return;
        finished = true;
        onScanSuccess(decodedText);
      },
      () => {
        // Continuous non-match frames
      },
    );

    return () => {
      finished = true;
      scanner.clear().catch((e) => console.error('Failed to clear scanner', e));
    };
  }, [onScanSuccess]);

  return (
    <dialog
      ref={dialog}
      className="fixed inset-0 m-0 w-screen h-screen max-w-none max-h-none bg-[#2F312F] text-[#F1F1EE] p-4 flex flex-col justify-between border-0 z-50"
      aria-labelledby="qr-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="flex items-center justify-between pt-2 max-w-lg w-full mx-auto">
        <h2 id="qr-title" className="font-headline text-lg font-semibold text-[#F1F1EE]">
          QR Anchor Scanner
        </h2>
        <button
          type="button"
          onClick={onClose}
          autoFocus
          aria-label="Close scanner"
          className="w-11 h-11 rounded-full bg-[#E2E3E0] text-[#1A1C1B] flex items-center justify-center hover:bg-white transition-colors cursor-pointer"
        >
          <X size={20} />
        </button>
      </header>

      <div className="flex flex-col items-center gap-5 my-auto max-w-sm w-full mx-auto">
        <div
          id="reader"
          className="w-full rounded-2xl overflow-hidden border-2 border-[#B8CF88] bg-[#1A1C1B]"
        />
        <p className="font-body text-sm text-center text-[#E2E3E0]">
          Scan a physical QR anchor to set your starting point indoors.
        </p>
      </div>

      <div className="pb-4 flex justify-center">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] px-6 rounded-full bg-white text-[#1A1C1B] font-label text-sm font-semibold hover:bg-light-surface-container-low cursor-pointer"
        >
          Enter Place Manually
        </button>
      </div>
    </dialog>
  );
}
