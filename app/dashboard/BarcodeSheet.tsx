'use client';
// app/dashboard/BarcodeSheet.tsx
import { useEffect, useRef, useState } from 'react';
import { downloadPassAsJpeg } from '@/lib/downloadPass';

interface Props {
  barcode: string;
  name: string;
  participantId: string;
  teamName?: string;
  domainId?: string;
  onClose: () => void;
}

export function BarcodeSheet({ barcode, name, participantId, teamName, domainId, onClose }: Props) {
  const barcodeRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  const handleDownload = async () => {
    try {
      setDownloading(true);
      await downloadPassAsJpeg({ barcode, name, participantId, teamName, domainId });
    } finally {
      setDownloading(false);
    }
  };

  // Request Screen Wake Lock while open and release on close
  useEffect(() => {
    let active = true;
    if ('wakeLock' in navigator) {
      navigator.wakeLock.request('screen')
        .then(lock => {
          if (active) wakeLockRef.current = lock;
          else lock.release().catch(() => {});
        })
        .catch(() => {});
    }
    return () => {
      active = false;
      wakeLockRef.current?.release().catch(() => {});
    };
  }, []);

  // Render Code128 SVG (fills ~90% of screen width, height 120px, quiet zone >= 10 modules, displayValue: false)
  useEffect(() => {
    if (!barcodeRef.current) return;
    import('jsbarcode').then(({ default: JsBarcode }) => {
      if (!barcodeRef.current) return;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      barcodeRef.current.innerHTML = '';
      barcodeRef.current.appendChild(svg);
      JsBarcode(svg, barcode, {
        format: 'CODE128',
        height: 120,
        displayValue: false,
        margin: 20, // 10 modules at width=2
        width: 2.2,
      });
      svg.style.width = '100%';
      svg.style.height = 'auto';
      svg.style.maxHeight = '180px';
    }).catch(() => {});
  }, [barcode]);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-white"
      style={{ padding: '20px' }}
    >
      <button
        onClick={onClose}
        className="absolute top-4 right-4 p-2 rounded-full hover:bg-gray-100 text-gray-700"
        aria-label="Close"
        style={{ minHeight: 44, minWidth: 44, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
      </button>

      <div className="w-[90vw] max-w-[440px] flex flex-col items-center gap-6">
        <div className="text-center">
          <p className="micro-label mb-1">CHECK-IN & VERIFICATION</p>
          <h2 className="text-2xl font-semibold text-[#243B42]">{name}</h2>
          <p className="text-gray-500 text-sm font-medium">
            {teamName ? `${teamName}` : ''}{domainId ? ` · Domain ID: ${domainId}` : ''}
          </p>
        </div>

        <div ref={barcodeRef} className="w-full flex items-center justify-center bg-white py-2" />

        <p className="text-xs text-gray-500 font-mono break-all text-center">{barcode}</p>

        <p className="text-sm text-amber-600 font-medium">☀ Turn your screen brightness up</p>

        <button
          onClick={handleDownload}
          disabled={downloading}
          className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#243B42] text-white font-semibold text-sm shadow hover:bg-[#1a2b30] active:scale-[0.98] transition-all disabled:opacity-50 cursor-pointer"
          style={{ minHeight: 48 }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
          {downloading ? 'Generating Photo…' : 'Save to Gallery (JPEG Photo)'}
        </button>
      </div>
    </div>
  );
}
