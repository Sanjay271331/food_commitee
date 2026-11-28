// app/api/verify/scan/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getOrganizerSession } from '@/lib/session';
import { getStore } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const sess = await getOrganizerSession();
  if (!sess) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const { barcode, participantId, mode } = body as {
    barcode?: string;
    participantId?: string;
    mode?: 'auto' | 'checkin';
  };

  if (mode !== 'auto' && mode !== 'checkin') {
    return NextResponse.json({ error: 'mode must be "auto" or "checkin"' }, { status: 400 });
  }

  const store = getStore();
  await store.ready;
  if (!store.isReady) {
    return NextResponse.json({ error: 'Database not reachable, retrying' }, { status: 503 });
  }

  const result = store.verify({ barcode, participantId, mode });
  return NextResponse.json(result);
}
