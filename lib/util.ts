// lib/util.ts
import { createHmac } from 'crypto';
import { CONFIG } from './config';

/** Normalize IDs: trim, uppercase, remove spaces */
export function normId(s: string): string {
  return (s ?? '').trim().toUpperCase().replace(/\s+/g, '');
}

/** Normalize for barcode building (remove all non A-Z0-9) */
export function normIdStrict(s: string): string {
  return (s ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Normalize email */
export function normEmail(s: string): string {
  return (s ?? '').trim().toLowerCase();
}

/** Normalize secret: trim, remove spaces, lowercase for comparison */
export function normSecret(s: string): string {
  return (s ?? '').trim().replace(/\s+/g, '').toLowerCase();
}

/** Normalize name: trim, lowercase, collapse whitespace */
export function normName(s: string): string {
  return (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Normalize header: lowercase, remove non-alphanumeric */
export function normHeader(s: string): string {
  return (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Column letter from 0-based index: 0→A, 25→Z, 26→AA */
export function colLetter(idx: number): string {
  let result = '';
  let n = idx;
  do {
    result = String.fromCharCode(65 + (n % 26)) + result;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return result;
}

/** Wrap a tab name in single quotes for A1 notation */
export function quoteTab(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

/** Truthy cell values */
const TRUTHY = new Set(['✓', '✔', 'true', 'yes', 'y', '1', 'x', 'done']);
export function isTruthy(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  return TRUTHY.has(v.trim().toLowerCase());
}

/** Format timestamp YYYY-MM-DD HH:mm:ss in event timezone */
export function timestamp(): string {
  return new Date().toLocaleString('sv-SE', {
    timeZone: CONFIG.EVENT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).replace('T', ' ');
}

/** Make barcode data: PREFIX-DOMAIN-PID-SIG */
export function makeBarcode(domainId: string, participantId: string): string {
  const domain = normIdStrict(domainId);
  const pid = normIdStrict(participantId);
  const sig = createHmac('sha256', CONFIG.BARCODE_SECRET)
    .update(`${domain}|${pid}`)
    .digest('hex')
    .slice(0, 8)
    .toUpperCase();
  return `${CONFIG.BARCODE_PREFIX}-${domain}-${pid}-${sig}`;
}

/** Extract first name from full name */
export function firstName(fullName: string): string {
  return (fullName ?? '').trim().split(/\s+/)[0] ?? fullName;
}

/** Mask a team secret code: show last 2 chars, mask rest */
export function maskSecret(code: string): string {
  if (!code || code.length <= 2) return '••••';
  return 'CODE ••••' + code.slice(-2);
}

/** Sleep */
export function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

/** Random jitter between 0.8× and 1.2× of ms */
export function jitter(ms: number): number {
  return ms * (0.8 + Math.random() * 0.4);
}
