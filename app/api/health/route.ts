// app/api/health/route.ts
import { NextResponse } from 'next/server';
import { getStore } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const store = getStore();
  return NextResponse.json(store.health());
}
