// app/scan/page.tsx
import { getOrganizerSession } from '@/lib/session';
import { PinGate } from './PinGate';
import { Scanner } from './Scanner';
import { getStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default async function ScanPage() {
  const store = getStore();
  await store.ready;
  const health = store.health();

  const sess = await getOrganizerSession();
  if (!sess) {
    return <PinGate configErrors={health.configErrors} />;
  }

  const stats = store.stats(false);
  return <Scanner initialStats={stats} configErrors={health.configErrors} />;
}
