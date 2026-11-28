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
      style={{ background: 'linear-gradient(135deg, #E8F1F2 0%, #F4F8F8 100%)' }}
    >
      <div className="w-full max-w-[440px]">
        {/* Hero */}
        <div className="mb-8 text-center">
          <h1 className="font-serif text-[44px] sm:text-[56px] leading-[1.05] text-[#243B42] mb-3">
            your moment.
          </h1>
          <p className="text-gray-600 text-sm leading-relaxed">
            Keep your event pass, team details and verification barcode together in one place.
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
          <p className="micro-label mb-2">YOUR EVENT WORKSPACE</p>
          <h2 className="text-2xl font-semibold text-[#243B42] mb-6">Welcome. Let&apos;s get you in.</h2>

          <LoginForm />

          {/* Footer bar */}
          <div className="mt-6 pt-5 border-t border-gray-100 flex items-center justify-between">
            <span className="micro-label">NEXTGEN BUILDATHON 2</span>
            <a href="/scan" className="text-sm text-[#243B42] hover:underline font-medium min-h-[44px] flex items-center">
              Organizer check-in →
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}
