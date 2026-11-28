// app/api/organizer/logout/route.ts
import { NextResponse } from 'next/server';
import { getOrganizerSession } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  const sess = await getOrganizerSession();
  if (!sess) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set('ngb_o', '', { maxAge: 0, path: '/' });
  return res;
}
