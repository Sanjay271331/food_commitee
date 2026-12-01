// app/api/auth/login/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getStore } from '@/lib/store';
import { setParticipantCookie } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const { domainId, gmail, secret } = body as Record<string, string>;

  if (!domainId || !gmail || !secret) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
  }

  const store = getStore();
  await store.ready;

  if (!store.isReady) {
    return NextResponse.json({ error: 'Database not reachable, retrying' }, { status: 503 });
  }

  if (store.hasDataError()) {
    return NextResponse.json({ error: store.dataConfigErrors.join('; ') }, { status: 503 });
  }

  const result = store.login(domainId, gmail, secret);

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  await setParticipantCookie(result.participantId, res, req);
  return res;
}
