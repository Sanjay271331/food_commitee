// app/api/organizer/login/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { setOrganizerCookie, checkPin } from '@/lib/session';
import { rateLimits } from '@/lib/ratelimit';
import { getStore } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';

  if (rateLimits.orgPin.isLimited(ip)) {
    return NextResponse.json({ error: 'Too many failed attempts. Try again later.' }, { status: 429 });
  }

  const body = await req.json().catch(() => ({}));
  const { pin } = body as { pin?: string };

  if (!pin) {
    return NextResponse.json({ error: 'PIN required' }, { status: 400 });
  }

  const store = getStore();
  const activePin = store.getOrganizerPin();

  if (!checkPin(pin, activePin)) {
    rateLimits.orgPin.increment(ip);
    return NextResponse.json({ error: 'Incorrect PIN' }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  await setOrganizerCookie(res, req);
  return res;
}
