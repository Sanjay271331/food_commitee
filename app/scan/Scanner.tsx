'use client';
// app/scan/Scanner.tsx
import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { CameraScanner } from './CameraScanner';
import { ResultBanner, VerifyResultPayload } from './ResultBanner';

interface Stats {
  present: number;
  total: number;
  breakCount: number;
  activeBreak: number | null;
  breakConflict: boolean;
  lastSyncAt: string | null;
  pendingWrites: number;
}

interface Props {
  initialStats: Stats;
  configErrors?: string[];
}

const DEBOUNCE_MS = 5000;
const HOLD_MS = 1200;
const BANNER_MS = 3000;

export function Scanner({ initialStats, configErrors = [] }: Props) {
  const router = useRouter();
  const [stats, setStats] = useState<Stats>(initialStats);
  const mode = 'auto';
  const [paused, setPaused] = useState(false);
  const [result, setResult] = useState<VerifyResultPayload | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [manualLoading, setManualLoading] = useState(false);
  const [lookupResults, setLookupResults] = useState<{ participantId: string; name: string; teamName: string }[] | null>(null);

  const lastCodeRef = useRef<string>('');
  const lastCodeTimeRef = useRef<number>(0);
  const holdUntilRef = useRef<number>(0);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const scanCounterRef = useRef(0);

  const fetchStats = useCallback(async () => {
    try {
      const res = await fetch('/api/stats');
      if (res.ok) setStats(await res.json());
    } catch {}
  }, []);

  const handleNext = useCallback(() => {
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    setResult(null);
    holdUntilRef.current = 0;
    lastCodeRef.current = '';
  }, []);

  useEffect(() => {
    const t = setInterval(fetchStats, 5000);
    return () => clearInterval(t);
  }, [fetchStats]);

  const showBanner = useCallback((payload: VerifyResultPayload) => {
    scanCounterRef.current += 1;
    setResult({ ...payload, scanId: scanCounterRef.current });
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = setTimeout(() => {
      setResult(null);
    }, BANNER_MS);
  }, []);

  const scan = useCallback(async (payload: { barcode?: string; participantId?: string }) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;

    try {
      const res = await fetch('/api/verify/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, mode }),
      });

      if (res.status === 401) {
        router.refresh();
        return;
      }

      if (!res.ok) {
        showBanner({
          tone: 'amber',
          title: 'NETWORK ERROR',
          detail: 'Network problem — scan again',
          participant: null,
          activeBreak: null,
          checkedInAt: null,
        });
      } else {
        const data = await res.json();
        showBanner(data);
      }
    } catch {
      showBanner({
        tone: 'amber',
        title: 'NETWORK ERROR',
        detail: 'Network problem — scan again',
        participant: null,
        activeBreak: null,
        checkedInAt: null,
      });
    } finally {
      holdUntilRef.current = Date.now() + HOLD_MS;
      inFlightRef.current = false;
    }

    fetchStats();
  }, [mode, fetchStats, showBanner, router]);

  const handleDetect = useCallback((rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;
    const now = Date.now();
    if (inFlightRef.current) return;
    if (now < holdUntilRef.current) return;
    if (code === lastCodeRef.current && now - lastCodeTimeRef.current < DEBOUNCE_MS) return;

    lastCodeRef.current = code;
    lastCodeTimeRef.current = now;
    scan({ barcode: code });
  }, [scan]);

  const handleManualVerify = async () => {
    if (!manualInput.trim()) return;
    setManualLoading(true);
    setLookupResults(null);
    try {
      const res = await fetch(`/api/verify/lookup?q=${encodeURIComponent(manualInput)}`);
      if (res.status === 401) {
        router.refresh();
        return;
      }
      const data = await res.json();
      const results = data.results ?? [];
      if (results.length === 1) {
        await scan({ participantId: results[0].participantId });
        setManualInput('');
      } else if (results.length > 1) {
        setLookupResults(results);
      } else {
        showBanner({
          tone: 'red',
          title: 'INVALID',
          detail: 'Participant not found',
          participant: null,
          activeBreak: null,
          checkedInAt: null,
        });
      }
    } catch {
      showBanner({
        tone: 'amber',
        title: 'NETWORK ERROR',
        detail: 'Network problem — scan again',
        participant: null,
        activeBreak: null,
        checkedInAt: null,
      });
    }
    setManualLoading(false);
  };

  const handleLogout = async () => {
    await fetch('/api/organizer/logout', { method: 'POST' });
    router.refresh();
  };

  const handleRefresh = async () => {
    await fetch('/api/stats/refresh', { method: 'POST' });
    fetchStats();
  };

  const isLive = stats.lastSyncAt && (Date.now() - new Date(stats.lastSyncAt).getTime()) < 30000;

  return (
    <main
      className="min-h-dvh"
      style={{ background: 'var(--color-page-bg)' }}
    >
      <div className="max-w-[440px] mx-auto px-4 py-4 flex flex-col gap-4">
        {/* Top bar */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="font-bold text-[#1C4040] text-sm tracking-wide">NEXTGEN SCANNER</span>
            <span
              className="w-2 h-2 rounded-full inline-block"
              style={{ background: isLive ? '#16A34A' : '#D97706' }}
            />
            <span className="text-xs" style={{ color: isLive ? '#16A34A' : '#D97706' }}>
              {isLive ? 'Live' : 'Syncing'}
            </span>
          </div>
          <button
            onClick={handleLogout}
            className="text-sm text-[#4A7070] hover:text-[#1C4040] font-medium px-2"
            style={{ minHeight: 44 }}
          >
            Log out
          </button>
        </div>

        {/* Config errors */}
        {configErrors.length > 0 && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
            <strong>Configuration error:</strong> {configErrors.join('; ')}
          </div>
        )}

        {/* Breaks conflict banner */}
        {stats.breakConflict && (
          <div className="p-3 rounded-xl bg-amber-100 border border-amber-300 text-amber-900 text-sm font-medium">
            ⚠ Breaks sheet has 2+ active breaks — fix it
          </div>
        )}

        {/* Status bar */}
        <div className="card p-4 flex flex-wrap gap-3 items-center">
          <div className="flex flex-col">
            {stats.activeBreak && !stats.breakConflict ? (
              <>
                <span className="text-sm font-semibold text-[#1C4040]">
                  Count: {stats.breakCount} / {stats.total}
                </span>
                <span className="text-xs text-[#4A7070]">
                  Present: {stats.present} / {stats.total}
                </span>
              </>
            ) : (
              <span className="text-sm font-semibold text-[#1C4040]">
                Present: {stats.present} / {stats.total}
              </span>
            )}
          </div>
          {stats.breakConflict ? (
            <span className="pill bg-amber-100 text-amber-800 text-xs">Breaks conflict</span>
          ) : stats.activeBreak ? (
            <span className="pill bg-green-100 text-green-800 text-xs">Break is active</span>
          ) : (
            <span className="pill bg-gray-100 text-gray-600 text-xs">No break active</span>
          )}
          {stats.pendingWrites > 0 && (
            <span className="pill bg-blue-100 text-blue-800 text-xs">{stats.pendingWrites} pending</span>
          )}
          <div className="flex gap-1 ml-auto items-center">
            <button
              onClick={handleRefresh}
              title="Refresh sheet"
              aria-label="Refresh sheet"
              style={{ minHeight: 44, minWidth: 44, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              className="rounded-lg hover:bg-gray-100 p-2 text-[#1C4040]"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
              </svg>
            </button>
          </div>
        </div>

        {/* Camera */}
        <div className="card p-4">
          <CameraScanner onDetect={handleDetect} paused={paused} />
          <div className="flex justify-between items-center mt-2">
            <button
              onClick={() => setPaused(v => !v)}
              className="text-sm text-[#1C4040] font-medium px-2"
              style={{ minHeight: 44 }}
            >
              {paused ? '▶ Resume' : '⏸ Pause'}
            </button>
            <span className="text-xs text-gray-500">
              {paused ? 'Scanner paused' : 'Point camera at QR code'}
            </span>
          </div>
        </div>

        {/* Result banner */}
        {result && <ResultBanner result={result} onNext={handleNext} />}

        {/* Manual verification */}
        <div className="card p-4">
          <p className="micro-label mb-3">MANUAL VERIFICATION</p>
          <div className="flex gap-2">
            <input
              aria-label="Search by name"
              className="field-input flex-1"
              placeholder="Search by participant name"
              value={manualInput}
              onChange={e => { setManualInput(e.target.value); setLookupResults(null); }}
              onKeyDown={e => e.key === 'Enter' && handleManualVerify()}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
            />
            <button
              onClick={handleManualVerify}
              disabled={manualLoading}
              className="btn-primary"
              style={{ width: 'auto', minWidth: 88, minHeight: 48 }}
            >
              {manualLoading ? '…' : 'Verify'}
            </button>
          </div>

          {lookupResults && lookupResults.length > 1 && (
            <div className="mt-3 flex flex-col gap-2">
              <p className="text-xs text-gray-500">Multiple matches — select one:</p>
              {lookupResults.map(p => (
                <button
                  key={p.participantId}
                  onClick={() => { setLookupResults(null); setManualInput(''); scan({ participantId: p.participantId }); }}
                  className="text-left p-3 rounded-xl border border-gray-200 hover:border-[#243B42] transition-colors"
                  style={{ minHeight: 44 }}
                >
                  <span className="font-medium text-sm">{p.name}</span>
                  <span className="text-xs text-gray-500 ml-2">{p.teamName}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
