// app/page.tsx
import { redirect } from 'next/navigation';
import { getParticipantSession } from '@/lib/session';
import { LoginForm } from './LoginForm';
import { getStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const store = getStore();
  await store.ready;

  const sess = await getParticipantSession();
  if (sess && store.isReady && store.getMe(sess.sub)) {
    redirect('/dashboard');
  }

  const health = store.health();

  return (
    <main
      className="min-h-dvh flex flex-col items-center justify-center p-4"
      style={{ background: 'var(--color-page-bg)' }}
    >
      <div className="w-full max-w-[440px]">
        {/* Top bar */}
        <div className="flex items-center justify-between mb-10">
          <span className="font-bold text-[#1C4040] text-sm tracking-wide">NEXTGEN BUILDATHON</span>
          <a
            href="/scan"
            className="pill text-xs font-semibold"
            style={{ background: '#1C4040', color: '#fff', border: 'none' }}
          >
            Participant portal
          </a>
        </div>

        {/* Hero */}
        <div className="mb-8">
          <p className="micro-label mb-2">STEP INTO</p>
          <h1 className="font-serif leading-[1.05] text-[#1C4040] mb-1" style={{ fontSize: 'clamp(36px,8vw,52px)' }}>
            Your Next-Gen
          </h1>
          <h1 className="font-serif leading-[1.05] italic mb-4" style={{ fontSize: 'clamp(36px,8vw,52px)', color: '#2D6B6B' }}>
            Experience.
          </h1>
          <p className="text-[#4A7070] text-sm leading-relaxed">
            Your team details, credentials and event pass,<br />all in one place.
          </p>
        </div>

        {/* Config errors */}
        {health.configErrors.length > 0 && (
          <div className="mb-4 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
            <strong>Configuration error:</strong>
            <ul className="mt-1 list-disc list-inside">
              {health.configErrors.map((e, i) => <li key={i}>{e}</li>)}
            </ul>
          </div>
        )}

        {/* Card */}
        <div className="card p-6 sm:p-8">
          <p className="micro-label mb-2">WELCOME</p>
          <h2 className="text-2xl font-semibold text-[#1C4040] mb-6" style={{ fontFamily: 'Instrument Serif, Georgia, serif' }}>Let&apos;s get you in.</h2>

          <LoginForm />

          {/* Footer bar */}
          <div className="mt-6 pt-5 border-t flex items-center justify-between" style={{ borderColor: 'rgba(28,64,64,0.10)' }}>
            <span className="micro-label">NEXTGEN BUILDATHON 2</span>
            <a href="/scan" className="text-sm font-semibold hover:underline min-h-[44px] flex items-center" style={{ color: '#1C4040' }}>
              Organizer check-in →
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}
