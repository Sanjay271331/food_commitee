// lib/session.ts
import 'server-only';
import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'crypto';
import { CONFIG } from './config';

const secret = () => new TextEncoder().encode(CONFIG.JWT_SECRET || 'fallback-dev-secret-32-chars-!!');

export interface ParticipantPayload {
  typ: 'p';
  sub: string; // participantId
}

export interface OrganizerPayload {
  typ: 'o';
  sid: string;
}

export type SessionPayload = ParticipantPayload | OrganizerPayload;

export async function signToken(payload: SessionPayload, expiresIn: string): Promise<string> {
  return new SignJWT(payload as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(await secret());
}

export async function verifyToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, await secret());
    return payload as unknown as SessionPayload;
  } catch {
    return null;
  }
}

function isSecure(req?: NextRequest): boolean {
  if (!req) return process.env.NODE_ENV === 'production';
  const proto = req.headers.get('x-forwarded-proto') ?? '';
  return proto === 'https' || req.url.startsWith('https://');
}

export async function setParticipantCookie(participantId: string, res: NextResponse, req?: NextRequest): Promise<void> {
  const token = await signToken({ typ: 'p', sub: participantId }, '7d');
  res.cookies.set('ngb_p', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure(req),
    maxAge: 60 * 60 * 24 * 7,
    path: '/',
  });
}

export async function setOrganizerCookie(res: NextResponse, req?: NextRequest): Promise<void> {
  const sid = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const token = await signToken({ typ: 'o', sid }, '14h');
  res.cookies.set('ngb_o', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure(req),
    maxAge: 60 * 60 * 14,
    path: '/',
  });
}

export async function getParticipantSession(): Promise<ParticipantPayload | null> {
  const store = await cookies();
  const token = store.get('ngb_p')?.value;
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload || payload.typ !== 'p') return null;
  return payload as ParticipantPayload;
}

export async function getOrganizerSession(): Promise<OrganizerPayload | null> {
  const store = await cookies();
  const token = store.get('ngb_o')?.value;
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload || payload.typ !== 'o') return null;
  return payload as OrganizerPayload;
}

export async function requireParticipant(): Promise<ParticipantPayload> {
  const sess = await getParticipantSession();
  if (!sess) throw new Response('Unauthorized', { status: 401 });
  return sess;
}

export async function requireOrganizer(): Promise<OrganizerPayload> {
  const sess = await getOrganizerSession();
  if (!sess) throw new Response('Unauthorized', { status: 401 });
  return sess;
}

/** Compare organizer PIN using timing-safe compare (supports PIN from Google Sheet or env) */
export function checkPin(provided: string, overridePin?: string | null): boolean {
  const expected = (overridePin && overridePin.trim()) || CONFIG.ORGANIZER_PIN;
  if (!expected) return false;
  const a = createHash('sha256').update(provided.trim()).digest();
  const b = createHash('sha256').update(expected.trim()).digest();
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
