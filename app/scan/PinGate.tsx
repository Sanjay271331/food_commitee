'use client';
// app/scan/PinGate.tsx
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { PasswordField } from '@/components/PasswordField';
import { Button } from '@/components/Button';

interface Props {
  configErrors?: string[];
}

export function PinGate({ configErrors = [] }: Props) {
  const router = useRouter();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/organizer/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json();
      if (res.ok) {
        router.refresh();
      } else {
        setError(data.error ?? 'Incorrect PIN');
      }
    } catch {
      setError('Network error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main
      className="min-h-dvh flex flex-col items-center justify-center p-4"
      style={{ background: 'linear-gradient(135deg, #E8F1F2 0%, #F4F8F8 100%)' }}
    >
      <div className="w-full max-w-[440px]">
        {/* Top bar */}
        <div className="flex items-center justify-between mb-8">
          <span className="font-semibold text-[#243B42] text-sm">NEXTGEN BUILDATHON</span>
          <span className="pill bg-[#243B42] text-white border-transparent text-xs">Organizer Desk</span>
        </div>

        {configErrors.length > 0 && (
          <div className="mb-4 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
            <strong>Configuration error:</strong>
            <ul className="mt-1 list-disc list-inside">
              {configErrors.map((e, i) => <li key={i}>{e}</li>)}
            </ul>
          </div>
        )}

        <div className="card p-8">
          <p className="micro-label mb-2">BARCODE VERIFICATION SCANNER</p>
          <h1 className="text-2xl font-semibold text-[#243B42] mb-6">Organizer access</h1>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <PasswordField
              label="Organizer PIN"
              value={pin}
              onChange={e => { setPin(e.target.value); setError(''); }}
              placeholder="Enter PIN"
              required
            />

            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
                {error}
              </div>
            )}

            <Button type="submit" loading={loading}>
              Unlock Scanner
            </Button>
          </form>

          <div className="mt-4 text-center">
            <a href="/" className="text-sm text-gray-500 hover:text-[#243B42] inline-flex items-center min-h-[44px]">
              ← Back to Participant Sign in
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}
