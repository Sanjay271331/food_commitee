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
      style={{ background: 'linear-gradient(135deg, #F7E6DC 0%, #FAF3EE 100%)' }}
    >
      <div className="max-w-[960px] mx-auto px-4 py-6">
        {/* Top bar */}
        <div className="flex items-center justify-between mb-8">
          <span className="pill bg-[#243B42] text-white border-transparent text-xs">
            • PARTICIPANT
          </span>
          <DashboardClient action="logout" />
        </div>

        {/* Hero */}
        <div className="mb-8">
          <p className="micro-label mb-1">PARTICIPANT DASHBOARD</p>
          <h1 className="font-serif text-[44px] sm:text-[56px] leading-[1.05] text-[#243B42] mb-4">
            Welcome, {fname}.
          </h1>
          <div className="flex flex-wrap gap-2 mb-3">
            <span className="pill bg-white text-gray-700 font-medium">
              Domain: {data.participant.domainId}
            </span>
            <span className="pill bg-white text-gray-700 font-medium">
              {data.team.name}
            </span>
          </div>
          <span className="pill bg-[#243B42]/10 text-[#243B42]">
            • NextGen — Building Tomorrow, Today
          </span>
        </div>

        {/* Two-column grid on desktop */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Team card */}
          <div className="card p-6">
            <div className="flex items-center justify-between mb-4">
              <p className="micro-label">YOUR TEAM</p>
              <span className="pill bg-gray-100 text-gray-600 text-xs">
                {data.team.maskedCode}
              </span>
            </div>
            <h2 className="font-serif text-3xl text-[#243B42] mb-1">{data.team.name}</h2>
            <p className="text-gray-500 text-sm mb-4">
              You&apos;re signed in as <strong>{data.participant.memberName}</strong> · {data.team.members.length} members
            </p>
            <div className="flex flex-col gap-2">
              {data.team.members.map((m, i) => (
                <div key={i} className="flex items-center gap-3 min-h-[44px]">
                  <div
                    className="w-9 h-9 rounded-full flex items-center justify-center text-white text-sm font-bold flex-shrink-0"
                    style={{ background: '#243B42', minWidth: 36, minHeight: 36 }}
                  >
                    {m.name.charAt(0).toUpperCase()}
                  </div>
                  <span className="text-sm font-medium flex-1">{m.name}</span>
                  {m.isYou && <span className="pill bg-[#243B42] text-white text-xs border-transparent">You</span>}
                  {m.role === 'Leader' && <span className="pill bg-amber-100 text-amber-800 text-xs">Leader</span>}
                </div>
              ))}
            </div>
          </div>

          {/* Pass card */}
          <div className="card p-6 flex flex-col justify-between">
            <div>
              <p className="micro-label mb-1">CHECK-IN & VERIFICATION</p>
              <h2 className="text-xl font-semibold text-[#243B42] mb-1">My Barcode</h2>
              <p className="text-gray-500 text-sm mb-5">
                Use your barcode for check-in, meals and event verification.
              </p>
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
