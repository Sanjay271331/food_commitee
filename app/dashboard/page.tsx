// app/dashboard/page.tsx
import { redirect } from 'next/navigation';
import { getParticipantSession } from '@/lib/session';
import { getStore } from '@/lib/store';
import { firstName } from '@/lib/util';
import { DashboardClient } from './DashboardClient';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const sess = await getParticipantSession();
  if (!sess) redirect('/');

  const store = getStore();
  await store.ready;
  if (!store.isReady) redirect('/');

  const data = store.getMe(sess.sub);
  if (!data) redirect('/');

  const fname = firstName(data.participant.memberName);

  return (
    <main
      className="min-h-dvh"
      style={{ background: 'var(--color-page-bg)' }}
    >
      <div className="max-w-[960px] mx-auto px-4 py-6">
        {/* Top bar */}
        <div className="flex items-center justify-between mb-8">
          <span className="pill text-xs font-semibold" style={{ background: '#1C4040', color: '#fff', border: 'none' }}>
            • PARTICIPANT
          </span>
          <DashboardClient action="logout" />
        </div>

        {/* Hero */}
        <div className="mb-8">
          <p className="micro-label mb-1">PARTICIPANT DASHBOARD</p>
          <h1 className="mb-4" style={{ lineHeight: 1.05 }}>
            <span
              className="block text-[#1C4040]"
              style={{ fontSize: 'clamp(36px,8vw,52px)', fontFamily: 'InterVariable, Inter, system-ui, sans-serif', fontWeight: 700 }}
            >
              Welcome,
            </span>
            <span
              className="block text-[#1C4040]"
              style={{ fontSize: 'clamp(36px,8vw,52px)', fontFamily: '"Cormorant Garamond", Georgia, serif', fontWeight: 500, fontStyle: 'italic' }}
            >
              {data.participant.memberName}
            </span>
          </h1>
          <div className="flex flex-wrap gap-2 mb-3">
            <span className="pill bg-white text-[#1C4040] font-semibold">
              Domain ID: {data.participant.domainId}
            </span>
            <span className="pill bg-white text-[#1C4040] font-medium">
              {data.team.name}
            </span>
          </div>
          <span className="pill bg-[#1C4040]/10 text-[#1C4040]">
            • NextGen — Building Tomorrow, Today
          </span>
        </div>

        {/* Two-column grid on desktop */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Team card */}
          <div className="card p-6">
            <div className="flex items-center justify-between mb-4">
              <p className="micro-label">YOUR TEAM</p>
              <span className="pill bg-gray-100 text-gray-700 text-xs font-semibold">
                Domain ID: {data.participant.domainId}
              </span>
            </div>
            <h2 className="font-serif text-3xl text-[#1C4040] mb-1">{data.team.name}</h2>
            <p className="text-[#4A7070] text-sm mb-4">
              You&apos;re signed in as <strong>{data.participant.memberName}</strong> · {data.team.members.length} members
            </p>
            <div className="flex flex-col gap-2">
              {data.team.members.map((m, i) => (
                <div key={i} className="flex items-center gap-3 min-h-[44px]">
                  <div
                    className="w-9 h-9 rounded-full flex items-center justify-center text-white text-sm font-bold flex-shrink-0"
                    style={{ background: '#1C4040', minWidth: 36, minHeight: 36 }}
                  >
                    {m.name.charAt(0).toUpperCase()}
                  </div>
                  <span className="text-sm font-medium flex-1">{m.name}</span>
                  {m.isYou && <span className="pill text-xs" style={{ background: '#1C4040', color: '#fff', border: 'none' }}>You</span>}
                  {m.role === 'Leader' && <span className="pill bg-amber-100 text-amber-800 text-xs">Leader</span>}
                </div>
              ))}
            </div>
          </div>

          {/* Pass card */}
          <div className="card p-6 flex flex-col justify-between">
            <div>
              <p className="micro-label mb-1">FOOD COUPON & VERIFICATION</p>
              <h2 className="text-xl font-semibold text-[#1C4040] mb-4">My QR Pass</h2>
            </div>
            <DashboardClient
              action="barcode"
              barcode={data.barcode}
              name={data.participant.memberName}
              participantId={data.participant.participantId}
              teamName={data.team.name}
              domainId={data.participant.domainId}
            />
          </div>
        </div>
      </div>
    </main>
  );
}
