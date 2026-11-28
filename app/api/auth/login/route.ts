// app/api/auth/login/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getStore } from '@/lib/store';
import { setParticipantCookie } from '@/lib/session';
import { rateLimits } from '@/lib/ratelimit';
import { normEmail } from '@/lib/util';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';

  // Per-IP rate limit (generous for shared venue Wi-Fi)
  if (!rateLimits.loginIp.check(ip)) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }

  const body = await req.json().catch(() => ({}));
  const { domainId, gmail, secret } = body as Record<string, string>;

  if (!domainId || !gmail || !secret) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
  }

  const emailKey = normEmail(gmail);

  // Per-Gmail failure limit (5 failures per 10 min; 6th attempt -> 429)
  if (rateLimits.loginGmail.isLimited(emailKey)) {
    return NextResponse.json({ error: 'Too many failed attempts. Try again later.' }, { status: 429 });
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
    rateLimits.loginGmail.increment(emailKey);
    return NextResponse.json({ error: result.error }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  await setParticipantCookie(result.participantId, res, req);
  return res;
}
