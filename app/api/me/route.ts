// app/api/me/route.ts
import { NextResponse } from 'next/server';
import { getParticipantSession } from '@/lib/session';
import { getStore } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const sess = await getParticipantSession();
  if (!sess) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const store = getStore();
  await store.ready;
  if (!store.isReady) {
    return NextResponse.json({ error: 'Database not reachable, retrying' }, { status: 503 });
  }

  const data = store.getMe(sess.sub);
  if (!data) return NextResponse.json({ error: 'Participant not found' }, { status: 404 });

  return NextResponse.json(data);
}
