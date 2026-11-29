'use client';
// app/dashboard/DashboardClient.tsx
import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/Button';
import { BarcodeSheet } from './BarcodeSheet';

interface Props {
  action: 'logout' | 'barcode';
  barcode?: string;
  name?: string;
  participantId?: string;
  teamName?: string;
  domainId?: string;
}

export function DashboardClient({ action, barcode, name, participantId, teamName, domainId }: Props) {
  const router = useRouter();
  const [showBarcode, setShowBarcode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const handleLogout = async () => {
    setLoading(true);
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/');
  };

  const handleDirectDownload = async () => {
    if (!barcode || !name || !participantId) return;
    try {
      setDownloading(true);
      const { downloadPassAsJpeg } = await import('@/lib/downloadPass');
      await downloadPassAsJpeg({ barcode, name, participantId, teamName, domainId });
    } finally {
      setDownloading(false);
    }
  };

  if (action === 'logout') {
    return (
      <Button variant="outline" onClick={handleLogout} loading={loading} className="text-sm text-[#1C4040] border-[#1C4040]/30 hover:border-[#1C4040]">
        Log out
      </Button>
    );
  }

  return (
    <>
      <div className="flex flex-col sm:flex-row gap-3 w-full">
        <Button onClick={() => setShowBarcode(true)} className="flex-1">
          View QR Code
        </Button>
        <Button
          variant="outline"
          onClick={handleDirectDownload}
          loading={downloading}
          className="flex-1 flex items-center justify-center gap-2 text-sm text-[#1C4040] border-[#1C4040]/30 hover:border-[#1C4040]"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
          Download Photo (JPEG)
        </Button>
      </div>
      {showBarcode && barcode && (
        <BarcodeSheet
          barcode={barcode}
          name={name ?? ''}
          participantId={participantId ?? ''}
          teamName={teamName}
          domainId={domainId}
          onClose={() => setShowBarcode(false)}
        />
      )}
    </>
  );
}
