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
}

export function DashboardClient({ action, barcode, name, participantId }: Props) {
  const router = useRouter();
  const [showBarcode, setShowBarcode] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleLogout = async () => {
    setLoading(true);
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/');
  };

  if (action === 'logout') {
    return (
      <Button variant="outline" onClick={handleLogout} loading={loading} className="text-sm text-[#243B42]">
        Log out
      </Button>
    );
  }

  return (
    <>
      <Button onClick={() => setShowBarcode(true)}>
        View Barcode
      </Button>
      {showBarcode && barcode && (
        <BarcodeSheet
          barcode={barcode}
          name={name ?? ''}
          participantId={participantId ?? ''}
          onClose={() => setShowBarcode(false)}
        />
      )}
    </>
  );
}
