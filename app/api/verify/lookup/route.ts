// app/api/verify/lookup/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getOrganizerSession } from '@/lib/session';
import { getStore } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const sess = await getOrganizerSession();
  if (!sess) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const q = req.nextUrl.searchParams.get('q') ?? '';
  const store = getStore();
  await store.ready;
  if (!store.isReady) {
    return NextResponse.json({ error: 'Database not reachable, retrying' }, { status: 503 });
  }

  const results = store.lookup(q);
  return NextResponse.json({ results });
}
