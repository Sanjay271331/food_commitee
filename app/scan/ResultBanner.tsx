'use client';
// app/scan/ResultBanner.tsx
import { useEffect, useRef } from 'react';
import type { VerifyTone } from '@/lib/store';

export interface VerifyResultPayload {
  scanId?: number;
  tone: VerifyTone;
  title: string;
  detail: string;
  participant: { name: string; participantId: string; teamName: string; domainId: string; role: string } | null;
  activeBreak: number | null;
  checkedInAt: string | null;
}

interface Props {
  result: VerifyResultPayload;
  onNext?: () => void;
}

const COLORS = {
  green: { bg: '#DCFCE7', text: '#16A34A', border: '#16A34A' },
  red: { bg: '#FEE2E2', text: '#DC2626', border: '#DC2626' },
  amber: { bg: '#FEF3C7', text: '#D97706', border: '#D97706' },
};

export function ResultBanner({ result, onNext }: Props) {
  const audioCtx = useRef<AudioContext | null>(null);

  useEffect(() => {
    try {
      if (!audioCtx.current) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) audioCtx.current = new AudioCtx();
      }
      const ctx = audioCtx.current;
      if (ctx) {
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        const playTone = (freq: number, duration: number, delay = 0) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.frequency.value = freq;
          osc.type = 'sine';
          gain.gain.setValueAtTime(0.3, ctx.currentTime + delay);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + duration);
          osc.start(ctx.currentTime + delay);
          osc.stop(ctx.currentTime + delay + duration);
        };

        if (result.tone === 'green') {
          playTone(880, 0.1, 0);
          playTone(1320, 0.1, 0.12);
          navigator.vibrate?.(80);
        } else if (result.tone === 'red') {
          playTone(220, 0.3, 0);
          navigator.vibrate?.([100, 60, 100]);
        } else {
          playTone(540, 0.18, 0);
          navigator.vibrate?.(40);
        }
      }
    } catch {}
  }, [result]);

  const c = COLORS[result.tone];

  return (
    <div
      className="rounded-2xl p-6 flex flex-col items-center justify-center text-center"
      style={{
        minHeight: '30vh',
        background: c.bg,
        border: `2px solid ${c.border}`,
      }}
    >
      <p className="text-xs font-bold tracking-widest mb-2" style={{ color: c.text }}>
        {result.title}
      </p>
      {result.participant && (
        <>
          <p className="text-2xl font-bold text-gray-900 mb-1">{result.participant.name}</p>
          <p className="text-sm text-gray-600 mb-2">
            {result.participant.teamName} · Domain ID: {result.participant.domainId}
          </p>
        </>
      )}
      <p className="text-sm font-medium mb-3" style={{ color: c.text }}>
        {result.detail}
      </p>

      {onNext && (
        <button
          onClick={onNext}
          className="mt-2 px-6 py-3 rounded-xl text-sm font-bold text-white shadow-md transition-all hover:opacity-90 active:scale-95 cursor-pointer flex items-center justify-center gap-2 w-full max-w-[260px]"
          style={{
            background: result.tone === 'green' ? '#16A34A' : result.tone === 'red' ? '#DC2626' : '#D97706',
            minHeight: 48,
          }}
        >
          <span>Next (Scan Next QR)</span>
          <span className="text-base">→</span>
        </button>
      )}
    </div>
  );
}
