// scripts/loadtest.mjs
// Node 20+, zero extra deps — uses built-in fetch + fs
// Usage: node scripts/loadtest.mjs [BASE_URL]
// Runs against SHEETS_BACKEND=mock (resets .data/mock-sheet.json if run locally before server or tests current state cleanly)

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join } from 'path';

const BASE = process.argv[2] ?? 'http://localhost:3000';
const ORG_PIN = process.env.ORGANIZER_PIN ?? '123456';
const MOCK_FILE = join(process.cwd(), '.data', 'mock-sheet.json');

const PASS = '\x1b[32mPASS\x1b[0m';
const FAIL = '\x1b[31mFAIL\x1b[0m';

const results = [];

function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? PASS : FAIL} ${name}${detail ? ` — ${detail}` : ''}`);
}

async function post(path, body, cookie = '', extraHeaders = {}) {
  const r = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let json = {};
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, headers: r.headers };
}

async function get(path, cookie = '') {
  const r = await fetch(`${BASE}${path}`, {
    headers: cookie ? { Cookie: cookie } : {},
  });
  const text = await r.text();
  let json = {};
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json };
}

async function waitReady(maxMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    try {
      const { json } = await get('/api/health');
      if (json.ready) return true;
    } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  return false;
}

async function waitFlushed(orgCookie, maxMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const { json } = await get('/api/stats', orgCookie);
    if (json.pendingWrites === 0) {
      await new Promise(r => setTimeout(r, 400));
      return;
    }
    await new Promise(r => setTimeout(r, 300));
  }
}

async function orgLogin() {
  const { status, json, headers } = await post('/api/organizer/login', { pin: ORG_PIN });
  if (status !== 200 || !json.ok) throw new Error(`Organizer login failed (${status}): ${JSON.stringify(json)}`);
  const setCookie = headers.get('set-cookie') ?? '';
  const match = setCookie.match(/ngb_o=([^;]+)/);
  if (!match) throw new Error('Missing ngb_o cookie');
  return `ngb_o=${match[1]}`;
}

async function loginParticipant(domainId, gmail, secret) {
  const start = Date.now();
  const { status, json, headers } = await post('/api/auth/login', { domainId, gmail, secret });
  const latency = Date.now() - start;
  const setCookie = headers.get('set-cookie') ?? '';
  const match = setCookie.match(/ngb_p=([^;]+)/);
  return { status, json, cookie: match ? `ngb_p=${match[1]}` : null, latency };
}

function readMockSheet() {
  if (!existsSync(MOCK_FILE)) return null;
  return JSON.parse(readFileSync(MOCK_FILE, 'utf-8'));
}

function editMockSheet(fn) {
  const sheet = readMockSheet();
  if (!sheet) throw new Error(`.data/mock-sheet.json not found at ${MOCK_FILE}`);
  fn(sheet);
  writeFileSync(MOCK_FILE, JSON.stringify(sheet, null, 2));
}

async function setMockBreaks(orgCookie, values) {
  await waitFlushed(orgCookie);
  editMockSheet(sheet => {
    sheet.tabs['Breaks'] = [
      ['Break 1', 'Break 2', 'Break 3', 'Break 4', 'Break 5', 'Break 6'],
      values.map(v => String(v)),
    ];
  });
  // Throttle safe refresh wait + trigger
  await new Promise(r => setTimeout(r, 3200));
  await post('/api/stats/refresh', {}, orgCookie);
}

// Mirrors mock.ts seedData() exactly (76 participants across 20 teams)
function getDemoParticipants() {
  const teamNames = [
    'Cosmic', 'Nebula', 'Pulsar', 'Quasar', 'Rocket', 'Stellar', 'Titan', 'Umbra',
    'Vector', 'Warp', 'Xenon', 'Yield', 'Zenith', 'Alpha', 'Bravo', 'Charlie',
    'Delta', 'Echo', 'Foxtrot', 'Galaxy',
  ];
  const threeMemTeams = new Set([5, 10, 15, 20]);
  const firstNames = ['Aarav', 'Bhavna', 'Chetan', 'Divya'];
  const lastNames = ['Sharma', 'Patel', 'Verma', 'Gupta', 'Singh', 'Khan'];

  const list = [];
  let pidCounter = 1;
  for (let t = 1; t <= 20; t++) {
    const name = teamNames[t - 1];
    const domainId = `NG${String(t).padStart(2, '0')}`;
    const teamIndex = t - 1;
    const secret = `${name.toUpperCase()}${40 + teamIndex}`;
    const memberCount = threeMemTeams.has(t) ? 3 : 4;
    for (let m = 0; m < memberCount; m++) {
      const pid = `P-${String(pidCounter).padStart(4, '0')}`;
      const first = firstNames[m % firstNames.length];
      const last = lastNames[(teamIndex + m) % lastNames.length];
      list.push({
        participantId: pid,
        domainId,
        teamName: name,
        memberName: `${first} ${last}`,
        gmail: `${first.toLowerCase()}.${last.toLowerCase()}@gmail.com`,
        secret,
      });
      pidCounter++;
    }
  }
  return list;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx];
}

async function main() {
  console.log(`\nNextGen Buildathon 2 — Acceptance Suite against ${BASE}`);
  const ready = await waitReady();
  if (!ready) {
    console.error('Server not ready within 30s');
    process.exit(1);
  }

  const allDemo = getDemoParticipants();
  const batch60 = allDemo.slice(0, 60);
  const orgCookie = await orgLogin();

  // ── Test 1: 60 concurrent logins ──────────────────────────────────────────
  console.log('\n── Test 1: 60 concurrent logins ──');
  const logins1 = await Promise.all(batch60.map(p => loginParticipant(p.domainId, p.gmail, p.secret)));
  const all200_1 = logins1.every(r => r.status === 200);
  const latencies1 = logins1.map(r => r.latency).sort((a, b) => a - b);
  const p95 = percentile(latencies1, 0.95);
  record('T1a: All 60 concurrent logins return 200', all200_1, `${logins1.filter(r => r.status === 200).length}/60 OK`);
  record('T1b: Login p95 latency < 500 ms', p95 < 500, `p95=${p95}ms`);

  const me1 = await Promise.all(logins1.map(r => r.cookie ? get('/api/me', r.cookie) : Promise.resolve({ status: 0, json: {} })));
  const barcodes1 = me1.map(r => r.json.barcode ?? '');
  record('T1c: All 60 /api/me return deterministic barcodes (and no secret)', me1.every(r => r.status === 200 && r.json.barcode && !r.json.participant?.secret));

  await waitFlushed(orgCookie);
  const sheetAfterT1 = readMockSheet();
  const authRows1 = (sheetAfterT1?.tabs['Auth'] ?? []).filter(r => r.some(c => c));
  record('T1d: Auth tab has 61 rows (header + 60 participants) & 0 mock 429s', authRows1.length === 61 && (sheetAfterT1?.errors429 ?? 0) === 0, `rows=${authRows1.length}, 429s=${sheetAfterT1?.errors429 ?? 0}`);

  // ── Test 2: Re-login is idempotent ────────────────────────────────────────
  console.log('\n── Test 2: Re-login is idempotent ──');
  const logins2 = await Promise.all(batch60.map(p => loginParticipant(p.domainId, p.gmail, p.secret)));
  const me2 = await Promise.all(logins2.map(r => r.cookie ? get('/api/me', r.cookie) : Promise.resolve({ status: 0, json: {} })));
  const barcodes2 = me2.map(r => r.json.barcode ?? '');
  const identical = barcodes1.every((b, i) => b && b === barcodes2[i]);
  await waitFlushed(orgCookie);
  const sheetAfterT2 = readMockSheet();
  const authRows2 = (sheetAfterT2?.tabs['Auth'] ?? []).filter(r => r.some(c => c));
  record('T2a: Re-login returns 200 and identical barcodes for all 60', logins2.every(r => r.status === 200) && identical);
  record('T2b: Auth row count unchanged (61 rows)', authRows2.length === 61, `rows=${authRows2.length}`);

  // ── Test 3: Race on one meal ──────────────────────────────────────────────
  console.log('\n── Test 3: Race on one meal (4 organizers × 10 scans) ──');
  await setMockBreaks(orgCookie, [1, 0, 0, 0, 0, 0]);
  const statsT3 = (await get('/api/stats', orgCookie)).json;
  record('T3setup: Break 1 active in store', statsT3.activeBreak === 1, `activeBreak=${statsT3.activeBreak}`);

  const orgCookies4 = await Promise.all([orgLogin(), orgLogin(), orgLogin(), orgLogin()]);
  const raceBarcode = barcodes1[0]; // P-0001
  const racePromises = [];
  for (let o = 0; o < 4; o++) {
    for (let k = 0; k < 10; k++) {
      racePromises.push(post('/api/verify/scan', { barcode: raceBarcode, mode: 'auto' }, orgCookies4[o]));
    }
  }
  const raceRes = await Promise.all(racePromises);
  const verifiedCount = raceRes.filter(r => r.json.tone === 'green' && r.json.title === 'VERIFIED').length;
  const redeemedCount = raceRes.filter(r => r.json.tone === 'red' && r.json.title === 'ALREADY REDEEMED').length;
  await waitFlushed(orgCookie);
  const sheetAfterT3 = readMockSheet();
  const foodRowsT3 = sheetAfterT3?.tabs['Food Status'] ?? [];
  const p1MealCell = foodRowsT3[1]?.[1] ?? ''; // Cosmic header row 0, Break 1 row 1, Member 1 (P-0001) col 1
  record('T3a: Exactly 1 VERIFIED and 39 ALREADY REDEEMED', verifiedCount === 1 && redeemedCount === 39, `VERIFIED=${verifiedCount}, ALREADY_REDEEMED=${redeemedCount}`);
  record('T3b: Sheet holds YES at P-0001 Break 1 cell', p1MealCell === 'YES', `cell="${p1MealCell}"`);

  // ── Test 5: Invalid barcode ───────────────────────────────────────────────
  console.log('\n── Test 5: Invalid barcode ──');
  const t5 = await post('/api/verify/scan', { barcode: 'NGB2-XX-YYY-00000000', mode: 'auto' }, orgCookie);
  record('T5: Invalid barcode → red INVALID', t5.json.tone === 'red' && t5.json.title === 'INVALID', t5.json.detail);

  // ── Test 6: No active break ───────────────────────────────────────────────
  console.log('\n── Test 6: No active break ──');
  await setMockBreaks(orgCookie, [0, 0, 0, 0, 0, 0]);
  const t6 = await post('/api/verify/scan', { barcode: barcodes1[1], mode: 'auto' }, orgCookie); // P-0002
  await waitFlushed(orgCookie);
  const sheetAfterT6 = readMockSheet();
  const p2Break1 = sheetAfterT6?.tabs['Food Status']?.[1]?.[2] ?? '';
  record('T6: No break → green Checked in, no YES written', t6.json.tone === 'green' && t6.json.title === 'VERIFIED' && p2Break1 === '', `${t6.json.detail}, cell="${p2Break1}"`);

  // ── Test 7: Two breaks active ─────────────────────────────────────────────
  console.log('\n── Test 7: Two breaks active ──');
  await setMockBreaks(orgCookie, [1, 1, 0, 0, 0, 0]);
  const t7 = await post('/api/verify/scan', { barcode: barcodes1[2], mode: 'auto' }, orgCookie); // P-0003
  await waitFlushed(orgCookie);
  const sheetAfterT7 = readMockSheet();
  const ciP3 = (sheetAfterT7?.tabs['Check-in Status'] ?? []).find(r => r[0] === 'P-0003');
  const p3Break1 = sheetAfterT7?.tabs['Food Status']?.[1]?.[3] ?? '';
  record('T7: Two breaks active → amber CHECK BREAKS SHEET, check-in ✓, no YES', t7.json.tone === 'amber' && t7.json.title === 'CHECK BREAKS SHEET' && ciP3?.[6] === '✓' && p3Break1 === '', `ci="${ciP3?.[6]}", meal="${p3Break1}"`);

  // ── Test 8: Check-in only mode with Break 1 active ────────────────────────
  console.log('\n── Test 8: Check-in only mode with Break 1 active ──');
  await setMockBreaks(orgCookie, [1, 0, 0, 0, 0, 0]);
  const t8 = await post('/api/verify/scan', { barcode: barcodes1[3], mode: 'checkin' }, orgCookie); // P-0004
  await waitFlushed(orgCookie);
  const sheetAfterT8 = readMockSheet();
  const ciP4 = (sheetAfterT8?.tabs['Check-in Status'] ?? []).find(r => r[0] === 'P-0004');
  const p4Break1 = sheetAfterT8?.tabs['Food Status']?.[1]?.[4] ?? '';
  record('T8: Check-in only mode → green Checked in, ✓ written, no YES', t8.json.tone === 'green' && ciP4?.[6] === '✓' && p4Break1 === '', `ci="${ciP4?.[6]}", meal="${p4Break1}"`);

  // ── Test 9: Manual fallback for participant who never signed in ───────────
  console.log('\n── Test 9: Manual fallback (never signed in) ──');
  const neverLoggedIn = allDemo[69]; // P-0070
  const t9 = await post('/api/verify/scan', { participantId: neverLoggedIn.participantId, mode: 'checkin' }, orgCookie);
  await waitFlushed(orgCookie);
  const sheetAfterT9 = readMockSheet();
  const ciP70 = (sheetAfterT9?.tabs['Check-in Status'] ?? []).find(r => r[0] === neverLoggedIn.participantId);
  record('T9: Manual verify without login → green & writes ✓', t9.json.tone === 'green' && ciP70?.[6] === '✓', `${neverLoggedIn.participantId} ci="${ciP70?.[6]}"`);

  // ── Test 10: Wrong secret → 401, 6th attempt → 429 ────────────────────────
  console.log('\n── Test 10: Wrong secret + rate limit ──');
  const badEmail = 'ratelimit.check@gmail.com';
  const attempts = [];
  for (let i = 0; i < 6; i++) {
    attempts.push(await post('/api/auth/login', { domainId: 'NG01', gmail: badEmail, secret: 'WRONG' }, '', { 'X-Forwarded-For': '192.0.2.10' }));
  }
  const first5Are401 = attempts.slice(0, 5).every(a => a.status === 401);
  const sixthIs429 = attempts[5].status === 429;
  const genericMsg = attempts[0].json.error === "Those details don't match our registration. Check all three fields or visit the help desk.";
  record('T10: Wrong secret 1-5 → 401 generic, 6th → 429', first5Are401 && sixthIs429 && genericMsg, `statuses=[${attempts.map(a => a.status).join(',')}]`);

  // ── Test 11: Organizer concurrency (6 devices) ────────────────────────────
  console.log('\n── Test 11: 6 concurrent organizer sessions ──');
  const orgCookies6 = await Promise.all(Array.from({ length: 6 }, (_, i) =>
    post('/api/organizer/login', { pin: ORG_PIN }, '', { 'X-Forwarded-For': `192.0.2.${20 + i}` }).then(r => {
      const m = (r.headers.get('set-cookie') ?? '').match(/ngb_o=([^;]+)/);
      return m ? `ngb_o=${m[1]}` : '';
    })
  ));
  const orgScans6 = await Promise.all(orgCookies6.map((c, idx) =>
    post('/api/verify/scan', { barcode: barcodes1[10 + idx], mode: 'checkin' }, c)
  ));
  record('T11: 6 organizer sessions all scan 200', orgScans6.every(r => r.status === 200 && r.json.tone === 'green'));

  // ── Test 12: Manual sheet edit picked up automatically (~8-10s) ──────────
  console.log('\n── Test 12: Manual sheet edit (clear YES, wait ~10s auto-refresh) ──');
  const p5Barcode = barcodes1[4]; // P-0005 (Nebula member 1)
  const t12a = await post('/api/verify/scan', { barcode: p5Barcode, mode: 'auto' }, orgCookie);
  await waitFlushed(orgCookie);
  const t12b = await post('/api/verify/scan', { barcode: p5Barcode, mode: 'auto' }, orgCookie);

  // Clear P-0005 YES cell directly in mock-sheet.json (Nebula block starts at row 8, Break 1 = row 9, col 1)
  editMockSheet(sheet => {
    const food = sheet.tabs['Food Status'];
    for (let r = 0; r < food.length; r++) {
      if (food[r]?.[0] === 'Nebula') {
        food[r + 1][1] = '';
        break;
      }
    }
  });
  console.log('  Cleared P-0005 Break 1 YES in mock JSON; waiting 10s for automatic refresh…');
  await new Promise(r => setTimeout(r, 10000));
  const t12c = await post('/api/verify/scan', { barcode: p5Barcode, mode: 'auto' }, orgCookie);
  record('T12: Manual clear YES picked up within ~10s idle', t12a.json.tone === 'green' && t12b.json.title === 'ALREADY REDEEMED' && t12c.json.tone === 'green' && t12c.json.title === 'VERIFIED', `before="${t12b.json.title}", after="${t12c.json.title}"`);

  // ── Test 4: 60s mixed load ────────────────────────────────────────────────
  console.log('\n── Test 4: 60s mixed load (30 logins/min + 4 scanners every 2s) ──');
  const deadline = Date.now() + 60000;
  let errors5xx = 0;
  let totalOps = 0;

  const loginWorker = async () => {
    let i = 0;
    while (Date.now() < deadline) {
      const p = batch60[i++ % batch60.length];
      const res = await loginParticipant(p.domainId, p.gmail, p.secret).catch(() => ({ status: 599 }));
      if (res.status >= 500) errors5xx++;
      totalOps++;
      await new Promise(r => setTimeout(r, 2000));
    }
  };

  const scanWorker = async (cookie) => {
    while (Date.now() < deadline) {
      const bc = barcodes1[Math.floor(Math.random() * barcodes1.length)];
      const res = await post('/api/verify/scan', { barcode: bc, mode: 'auto' }, cookie).catch(() => ({ status: 599 }));
      if (res.status >= 500) errors5xx++;
      totalOps++;
      await new Promise(r => setTimeout(r, 2000));
    }
  };

  await Promise.all([
    loginWorker(),
    scanWorker(orgCookies4[0]),
    scanWorker(orgCookies4[1]),
    scanWorker(orgCookies4[2]),
    scanWorker(orgCookies4[3]),
  ]);

  await waitFlushed(orgCookie);
  const finalStats = (await get('/api/stats?list=1', orgCookie)).json;
  const finalSheet = readMockSheet();
  const ciSheetCount = (finalSheet?.tabs['Check-in Status'] ?? []).slice(1).filter(r => r[6] === '✓').length;
  const foodYesSheetCount = (finalSheet?.tabs['Food Status'] ?? []).reduce((acc, row) => {
    if (/^break\s*[1-6]$/i.test((row[0] ?? '').trim())) {
      return acc + row.slice(1).filter(c => (c ?? '').trim().toUpperCase() === 'YES').length;
    }
    return acc;
  }, 0);
  const foodStatsCount = (finalStats.list ?? []).reduce((acc, p) => acc + p.meals.filter(Boolean).length, 0);
  const mock429s = finalSheet?.errors429 ?? 0;

  record('T4a: Zero 5xx responses & zero 429 errors in 60s load', errors5xx === 0 && mock429s === 0, `ops=${totalOps}, 5xx=${errors5xx}, 429=${mock429s}`);
  record('T4b: /api/stats check-in & meal totals match sheet after flush', finalStats.present === ciSheetCount && foodStatsCount === foodYesSheetCount, `checkin=${finalStats.present}/${ciSheetCount}, meals=${foodStatsCount}/${foodYesSheetCount}`);

  // ── Summary ───────────────────────────────────────────────────────────────
  console.log('\n══════════════════════════════════════════════');
  const passed = results.filter(r => r.ok).length;
  const failed = results.filter(r => !r.ok).length;
  console.log(`Summary: ${PASS} ${passed} / ${results.length}   ${FAIL} ${failed}`);
  if (failed > 0) process.exit(1);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
