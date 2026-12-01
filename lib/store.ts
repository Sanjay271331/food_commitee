// lib/store.ts
import 'server-only';
import { CONFIG, validateConfig } from './config';
import {
  normId, normEmail, normSecret, normName, normHeader,
  colLetter, quoteTab, isTruthy, timestamp, makeBarcode, maskSecret, sleep, jitter,
} from './util';
import type { SheetsBackend, BatchUpdateEntry } from './sheets/backend';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface Participant {
  domainId: string;
  participantId: string;
  teamName: string;
  memberName: string;
  role: string;
  gmail: string;
  secret: string;
  altSecrets?: string[];
}

export interface AuthRecord {
  participantId: string;
  barcodeData: string;
  generatedAt: string;
  authRow: number; // 0-based row in Auth tab
}

export interface CheckinRecord {
  participantId: string;
  barcodeData: string;
  checkedIn: boolean;
  checkinTimestamp: string;
  checkinRow: number; // 0-based row in Check-in Status tab
}

export type MealStatus = Map<number, boolean>; // breakNum (1-6) → collected

export interface FoodRecord {
  participantId: string;
  teamName: string;
  col: number;        // 0-based column in Food Status for this member
  meals: MealStatus;  // 1–6
  mealRows: Map<number, number>; // breakNum → 0-based row
}

export type VerifyTone = 'green' | 'red' | 'amber';

export interface VerifyResult {
  tone: VerifyTone;
  title: string;
  detail: string;
  participant: {
    name: string;
    participantId: string;
    teamName: string;
    domainId: string;
    role: string;
  } | null;
  activeBreak: number | null;
  checkedInAt: string | null;
}

export interface StatsEntry {
  participantId: string;
  name: string;
  teamName: string;
  role: string;
  checkedIn: boolean;
  checkedInAt: string;
  meals: boolean[];
}

// ─── Tab names & Canonical Headers ───────────────────────────────────────────

const TABS = {
  DATA: 'Data',
  AUTH: 'Auth',
  CHECKIN: 'Check-in Status',
  BREAKS: 'Breaks',
  FOOD: 'Food Status',
};

const AUTH_HEADERS = [
  'Domain ID', 'Participant ID', 'Team Name', 'Team Member Name',
  'Gmail ID', 'Team Secret Code', 'Barcode Data', 'Generated At',
];

const CHECKIN_HEADERS = [
  'Participant ID', 'Domain ID', 'Team Name', 'Team Member Name',
  'Gmail ID', 'Barcode Data', 'Checked In', 'Check-in Timestamp',
];

// ─── Write queue ─────────────────────────────────────────────────────────────

type QueueKey = string; // "tab|row|col"
interface QueueItem { tab: string; row: number; col: number; value: string }
interface GridInfo { rows: number; cols: number }

interface AuthCols {
  domainId: number;
  participantId: number;
  teamName: number;
  memberName: number;
  gmail: number;
  secret: number;
  barcode: number;
  generatedAt: number;
}

interface CheckinCols {
  participantId: number;
  domainId: number;
  teamName: number;
  memberName: number;
  gmail: number;
  barcode: number;
  checkedIn: number;
  timestamp: number;
}

// ─── Helper ──────────────────────────────────────────────────────────────────

function extractTabTitle(range: string): string | null {
  const m = range.match(/^'?([^'!]+)'?(?:!|$)/);
  if (!m) return null;
  return m[1].replace(/''/g, "'");
}

function findHeaderCol(headerNorms: string[], aliases: string[]): number {
  for (const a of aliases) {
    const i = headerNorms.indexOf(a);
    if (i !== -1) return i;
  }
  return -1;
}

function normTeamKey(name: string): string {
  return (name ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

// ─── Store ───────────────────────────────────────────────────────────────────

class NGB2Store {
  // Boot & Health
  private _ready: Promise<void>;
  private _resolveReady!: () => void;
  private bootStarted = false;
  public isReady = false;
  public lastError: string | null = null;
  public envConfigErrors: string[] = [];
  public dataConfigErrors: string[] = [];
  public warnings: string[] = [];

  // Backend
  private backend!: SheetsBackend;

  // Participants (from Data)
  public participants: Participant[] = [];
  private byPid = new Map<string, Participant>();
  private byGmail = new Map<string, Participant[]>();
  private byTeam = new Map<string, Participant[]>(); // normTeamKey → members in Data order

  // Auth
  private authByPid = new Map<string, AuthRecord>();
  private authByCode = new Map<string, string>(); // normalized barcode → participantId
  private authHeaderLen = 0;
  private authHasHeaders = false;
  private authMissingHeaders: string[] = [];
  private authCols: AuthCols = {
    domainId: 0, participantId: 1, teamName: 2, memberName: 3,
    gmail: 4, secret: 5, barcode: 6, generatedAt: 7,
  };
  private authNextRow = 1; // 0-based

  // Check-in
  private checkinByPid = new Map<string, CheckinRecord>();
  private checkinHeaderLen = 0;
  private checkinHasHeaders = false;
  private checkinMissingHeaders: string[] = [];
  private checkinCols: CheckinCols = {
    participantId: 0, domainId: 1, teamName: 2, memberName: 3,
    gmail: 4, barcode: 5, checkedIn: 6, timestamp: 7,
  };
  private checkinNextRow = 1; // 0-based

  // Breaks
  public activeBreak: number | null = null;
  public breakConflict = false;
  public breakCount = 0;
  private breaksEmpty = false;
  public sheetOrganizerPin: string | null = null;
  private hasOrganizerPinInBreaks = false;

  public getOrganizerPin(): string {
    return (this.sheetOrganizerPin && this.sheetOrganizerPin.trim()) || CONFIG.ORGANIZER_PIN || '123456';
  }

  // Food
  private foodByPid = new Map<string, FoodRecord>();
  private foodTeams = new Map<string, {
    teamName: string;
    headerRow: number; // 0-based
    memberCols: Map<string, number>; // normPid → 0-based col
    mealRows: Map<number, number>;   // breakNum → 0-based row
    nextCol: number;
  }>();
  private foodNextBlockRow = 0; // 0-based

  // Grid sizes
  private gridSizes = new Map<string, GridInfo>();

  // Write queue
  private queue = new Map<QueueKey, QueueItem>();
  private seq = 0;
  private flushRunning = false;
  private inFlightWrites = 0;
  private flushBackoffMs = 800;
  private nextFlushAt = 0;
  public pendingWrites = 0;
  public lastFlushAt: Date | null = null;
  public lastSyncAt: Date | null = null;

  // Refresh throttling
  private lastRefreshThrottle = 0;
  private wideAutoSecretWrites: BatchUpdateEntry[] = [];

  // Loops
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  private flushTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this._ready = new Promise<void>(res => {
      this._resolveReady = res;
    });
  }

  get ready(): Promise<void> {
    return this._ready;
  }

  hasDataError(): boolean {
    return this.dataConfigErrors.length > 0;
  }

  // ─── Boot ─────────────────────────────────────────────────────────────────

  async boot(backend: SheetsBackend): Promise<void> {
    if (this.bootStarted) return;
    this.bootStarted = true;
    this.backend = backend;

    // Validate env config on boot without crashing
    this.envConfigErrors = validateConfig().map(e => `${e.field}: ${e.message}`);

    let delay = 1000;
    let firstAttemptDone = false;

    for (let attempt = 0; ; attempt++) {
      try {
        await this._init();
        this.isReady = true;
        this.lastError = null;
        if (!firstAttemptDone) {
          firstAttemptDone = true;
          this._resolveReady();
        }
        this._startLoops();
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.lastError = msg;
        console.error(`[store] Boot attempt ${attempt + 1} failed:`, msg);
        // Resolve initial ready promise after first attempt fails so API routes return 503 instead of hanging
        if (!firstAttemptDone) {
          firstAttemptDone = true;
          this._resolveReady();
        }
        await sleep(jitter(delay));
        delay = Math.min(delay * 2, 30000);
      }
    }
  }

  private async _init(): Promise<void> {
    // 1. One spreadsheets.get call for tab metadata
    const existingMeta = await this.backend.meta();
    const existingTitles = new Set(existingMeta.map(m => m.title));
    for (const m of existingMeta) {
      this.gridSizes.set(m.title, { rows: m.rowCount, cols: m.colCount });
    }

    // 2. Create missing tabs in a single batchUpdate call
    const needed = Object.values(TABS).filter(t => !existingTitles.has(t));
    if (needed.length > 0) {
      await this.backend.addTabs(needed);
      for (const t of needed) {
        this.gridSizes.set(t, { rows: 1000, cols: 26 });
      }
    }

    // 3. One batchGet call for all 5 tabs and parse them
    await this._readAll();

    // 4. Reconcile missing headers, Check-in rows, Breaks defaults, Food blocks
    await this._reconcile();
  }

  private async _readAll(): Promise<void> {
    const ranges = Object.values(TABS).map(t => quoteTab(t));
    const result = await this.backend.batchGet(ranges);
    for (const [range, rows] of Object.entries(result)) {
      const title = extractTabTitle(range);
      if (title) this._parseTab(title, rows);
    }
    this.lastSyncAt = new Date();
  }

  private _parseTab(title: string, rows: string[][]): void {
    switch (title) {
      case TABS.DATA: this._parseData(rows); break;
      case TABS.AUTH: this._parseAuth(rows); break;
      case TABS.CHECKIN: this._parseCheckin(rows); break;
      case TABS.BREAKS: this._parseBreaks(rows); break;
      case TABS.FOOD: this._parseFood(rows); break;
    }
  }

  private _parseData(rows: string[][]): void {
    this.dataConfigErrors = [];
    this.warnings = [];

    if (rows.length === 0 || !rows[0]?.some(c => c?.trim())) {
      this.dataConfigErrors.push('Data tab is empty or missing headers');
      return;
    }

    const headerRow = rows[0].map(normHeader);
    const isWideFormat =
      findHeaderCol(headerRow, ['teammembername', 'membername', 'participantname']) === -1 &&
      findHeaderCol(headerRow, ['teamleadersname', 'leadersname', 'leadername', 'teamleadername']) !== -1 &&
      findHeaderCol(headerRow, ['leadersemail', 'leaderemail', 'leadersgmail', 'leadergmail']) !== -1;

    if (isWideFormat) {
      this._parseWideData(rows, headerRow);
      return;
    }

    const cols = {
      domainId: findHeaderCol(headerRow, ['domainid', 'domain']),
      participantId: findHeaderCol(headerRow, ['participantid', 'pid', 'id']),
      teamName: findHeaderCol(headerRow, ['teamname', 'team']),
      memberName: findHeaderCol(headerRow, ['teammembername', 'name', 'membername', 'participantname']),
      role: findHeaderCol(headerRow, ['role']),
      gmail: findHeaderCol(headerRow, ['gmailid', 'gmail', 'email', 'emailid']),
      secret: findHeaderCol(headerRow, ['teamsecretcode', 'secret', 'teamcode']),
    };

    const missing: string[] = [];
    if (cols.domainId === -1) missing.push('Domain ID');
    if (cols.participantId === -1) missing.push('Participant ID');
    if (cols.teamName === -1) missing.push('Team Name');
    if (cols.memberName === -1) missing.push('Team Member Name');
    if (cols.gmail === -1) missing.push('Gmail ID');
    if (cols.secret === -1) missing.push('Team Secret Code');

    if (missing.length > 0) {
      this.dataConfigErrors.push(`Data tab missing required columns: ${missing.join(', ')}`);
      return;
    }

    this._resetDataMaps();
    const teamDomains = new Map<string, string>();

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i] ?? [];
      const domainId = (row[cols.domainId] ?? '').trim();
      const participantId = (row[cols.participantId] ?? '').trim();
      const teamName = (row[cols.teamName] ?? '').trim();
      const memberName = (row[cols.memberName] ?? '').trim();
      const role = (cols.role !== -1 ? (row[cols.role] ?? '').trim() : '') || 'Member';
      const gmail = (row[cols.gmail] ?? '').trim();
      const secret = (row[cols.secret] ?? '').trim();

      if (!domainId && !participantId && !gmail && !memberName) continue;
      if (!domainId || !participantId || !gmail || !teamName || !memberName || !secret) {
        this.warnings.push(`Row ${i + 1} in Data tab has missing required fields`);
        continue;
      }

      this._addParsedParticipant({ domainId, participantId, teamName, memberName, role, gmail, secret }, i + 1, teamDomains);
    }
  }

  private _resetDataMaps(): void {
    this.participants = [];
    this.byPid.clear();
    this.byGmail.clear();
    this.byTeam.clear();
  }

  private _addParsedParticipant(p: Participant, sheetRow1: number, teamDomains: Map<string, string>): void {
    const pidKey = normId(p.participantId);
    if (this.byPid.has(pidKey)) {
      this.warnings.push(`Duplicate Participant ID ${p.participantId} at row ${sheetRow1}, keeping first`);
      return;
    }

    const teamKey = normTeamKey(p.teamName);
    if (teamDomains.has(teamKey)) {
      if (teamDomains.get(teamKey) !== normId(p.domainId)) {
        this.warnings.push(`Team "${p.teamName}" appears with different Domain IDs`);
      }
    } else {
      teamDomains.set(teamKey, normId(p.domainId));
    }

    this.participants.push(p);
    this.byPid.set(pidKey, p);

    const emailKey = normEmail(p.gmail);
    if (!this.byGmail.has(emailKey)) this.byGmail.set(emailKey, []);
    this.byGmail.get(emailKey)!.push(p);

    if (!this.byTeam.has(teamKey)) this.byTeam.set(teamKey, []);
    this.byTeam.get(teamKey)!.push(p);
  }

  private _parseWideData(rows: string[][], headerRow: string[]): void {
    const isEmptySlot = (v: string) => {
      const t = (v ?? '').trim().toLowerCase();
      return !t || t === '-' || t === 'na' || t === 'n/a' || t === 'none' || t === 'nil';
    };

    const domainCol = findHeaderCol(headerRow, ['domainid', 'domain']);
    const teamCol = findHeaderCol(headerRow, ['teamname', 'team']);
    const secretCol = findHeaderCol(headerRow, [
      'teamsecretcode',
      'teamsecret',
      'secretcode',
      'teamcode',
      'secret',
    ]);
    const leaderNameCol = findHeaderCol(headerRow, ['teamleadersname', 'leadersname', 'leadername', 'teamleadername']);
    const leaderEmailCol = findHeaderCol(headerRow, ['leadersemail', 'leaderemail', 'leadersgmail', 'leadergmail']);
    const leaderPhoneCol = findHeaderCol(headerRow, [
      'leadersphonenumber', 'leadersphone', 'leaderphonenumber', 'leaderphone',
      'leadercontact', 'phonenumber', 'phone'
    ]);

    const missing: string[] = [];
    if (domainCol === -1) missing.push('Domain ID');
    if (teamCol === -1) missing.push('Team Name');
    if (leaderNameCol === -1) missing.push("TEAM LEADER'S NAME");
    if (leaderEmailCol === -1) missing.push("LEADER'S EMAIL");

    if (missing.length > 0) {
      this.dataConfigErrors.push(`Wide Data tab missing required columns: ${missing.join(', ')}`);
      return;
    }

    const memberSlots = [
      {
        role: 'Leader',
        nameCol: leaderNameCol,
        emailCol: leaderEmailCol,
        phoneCol: leaderPhoneCol,
        label: 'Leader',
      },
      {
        role: 'Member',
        nameCol: findHeaderCol(headerRow, ['teammember2', 'teammember2name', 'member2', 'member2name']),
        emailCol: findHeaderCol(headerRow, ['teammember2email', 'teammember2gmail', 'member2email', 'member2gmail']),
        phoneCol: findHeaderCol(headerRow, ['teammember2phonenumber', 'teammember2phone', 'member2phone', 'member2phonenumber']),
        label: 'Member 2',
      },
      {
        role: 'Member',
        nameCol: findHeaderCol(headerRow, ['teammember3', 'teammember3name', 'member3', 'member3name']),
        emailCol: findHeaderCol(headerRow, ['teammember3email', 'teammember3gmail', 'member3email', 'member3gmail']),
        phoneCol: findHeaderCol(headerRow, ['teammember3phonenumber', 'teammember3phone', 'member3phone', 'member3phonenumber']),
        label: 'Member 3',
      },
      {
        role: 'Member',
        nameCol: findHeaderCol(headerRow, ['teammember4', 'teammember4name', 'member4', 'member4name']),
        emailCol: findHeaderCol(headerRow, ['teammember4email', 'teammember4gmail', 'member4email', 'member4gmail']),
        phoneCol: findHeaderCol(headerRow, ['teammember4phonenumber', 'teammember4phone', 'member4phone', 'member4phonenumber']),
        label: 'Member 4',
      },
    ];

    this._resetDataMaps();
    const teamDomains = new Map<string, string>();
    let pidCounter = 1;
    this.wideAutoSecretWrites = [];

    const autoSecretCol = secretCol !== -1 ? secretCol : headerRow.length;
    if (secretCol === -1) {
      this.wideAutoSecretWrites.push({
        range: `${quoteTab(TABS.DATA)}!${colLetter(autoSecretCol)}1`,
        values: [['Team Secret Code']],
      });
    }

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i] ?? [];
      const domainId = (row[domainCol] ?? '').trim();
      const teamName = (row[teamCol] ?? '').trim();
      const leaderPhone = leaderPhoneCol !== -1 ? (row[leaderPhoneCol] ?? '').trim() : '';
      if (!domainId && !teamName) continue;
      if (!domainId || !teamName) {
        this.warnings.push(`Row ${i + 1} in wide Data tab missing Domain ID or Team Name`);
        continue;
      }

      const explicitSecret = secretCol !== -1 ? (row[secretCol] ?? '').trim() : '';
      const fallbackSecret = (teamName.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase() || 'TEAM') + String(100 + i);
      const primarySecret = explicitSecret || leaderPhone || fallbackSecret;

      if (secretCol === -1) {
        this.wideAutoSecretWrites.push({
          range: `${quoteTab(TABS.DATA)}!${colLetter(autoSecretCol)}${i + 1}`,
          values: [[primarySecret]],
        });
      }

      const altSecrets = new Set<string>();
      if (explicitSecret) altSecrets.add(explicitSecret);
      if (leaderPhone) {
        altSecrets.add(leaderPhone);
        const digits = leaderPhone.replace(/\D/g, '');
        if (digits) altSecrets.add(digits);
        if (digits.length > 10) altSecrets.add(digits.slice(-10));
      }
      altSecrets.add(fallbackSecret);

      for (const slot of memberSlots) {
        if (slot.nameCol === -1 || slot.emailCol === -1) continue;
        const memberName = (row[slot.nameCol] ?? '').trim();
        const gmail = (row[slot.emailCol] ?? '').trim();
        const memberPhone = slot.phoneCol !== -1 ? (row[slot.phoneCol] ?? '').trim() : '';

        if (isEmptySlot(memberName) && isEmptySlot(gmail)) continue;
        if (isEmptySlot(memberName) || isEmptySlot(gmail)) {
          this.warnings.push(`Row ${i + 1} (${teamName}) ${slot.label} has incomplete name/email`);
          continue;
        }

        const slotAlts = new Set(altSecrets);
        if (memberPhone) {
          slotAlts.add(memberPhone);
          const digits = memberPhone.replace(/\D/g, '');
          if (digits) slotAlts.add(digits);
          if (digits.length > 10) slotAlts.add(digits.slice(-10));
        }

        const participantId = `P-${String(pidCounter++).padStart(4, '0')}`;
        this._addParsedParticipant(
          {
            domainId,
            participantId,
            teamName,
            memberName,
            role: slot.role,
            gmail,
            secret: primarySecret,
            altSecrets: Array.from(slotAlts),
          },
          i + 1,
          teamDomains
        );
      }
    }
  }

  private _parseAuth(rows: string[][]): void {
    this.authByPid.clear();
    this.authByCode.clear();
    this.authMissingHeaders = [];

    if (rows.length === 0 || !rows[0]?.some(c => c?.trim())) {
      this.authHasHeaders = false;
      this.authHeaderLen = 0;
      this.authCols = {
        domainId: 0, participantId: 1, teamName: 2, memberName: 3,
        gmail: 4, secret: 5, barcode: 6, generatedAt: 7,
      };
      this.authNextRow = 1;
      return;
    }

    this.authHasHeaders = true;
    const rawHeader = rows[0];
    this.authHeaderLen = rawHeader.length;
    const headerRow = rawHeader.map(normHeader);

    const defs: { key: keyof AuthCols; canonical: string; aliases: string[] }[] = [
      { key: 'domainId', canonical: 'Domain ID', aliases: ['domainid', 'domain'] },
      { key: 'participantId', canonical: 'Participant ID', aliases: ['participantid', 'pid', 'id'] },
      { key: 'teamName', canonical: 'Team Name', aliases: ['teamname', 'team'] },
      { key: 'memberName', canonical: 'Team Member Name', aliases: ['teammembername', 'name', 'membername', 'participantname'] },
      { key: 'gmail', canonical: 'Gmail ID', aliases: ['gmailid', 'gmail', 'email', 'emailid'] },
      { key: 'secret', canonical: 'Team Secret Code', aliases: ['teamsecretcode', 'secret', 'teamcode'] },
      { key: 'barcode', canonical: 'Barcode Data', aliases: ['barcodedata', 'barcode'] },
      { key: 'generatedAt', canonical: 'Generated At', aliases: ['generatedat'] },
    ];

    let nextIdx = rawHeader.length;
    for (const def of defs) {
      const idx = findHeaderCol(headerRow, def.aliases);
      if (idx !== -1) {
        this.authCols[def.key] = idx;
      } else {
        this.authCols[def.key] = nextIdx++;
        this.authMissingHeaders.push(def.canonical);
      }
    }

    let lastRow = 0;
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i] ?? [];
      if (row.some(c => c?.trim())) lastRow = i;
      const pid = this.authCols.participantId < row.length ? (row[this.authCols.participantId] ?? '').trim() : '';
      if (!pid) continue;
      const barcode = this.authCols.barcode < row.length ? (row[this.authCols.barcode] ?? '').trim() : '';
      const generatedAt = this.authCols.generatedAt < row.length ? (row[this.authCols.generatedAt] ?? '').trim() : '';
      const rec: AuthRecord = { participantId: pid, barcodeData: barcode, generatedAt, authRow: i };
      this.authByPid.set(normId(pid), rec);
      if (barcode) this.authByCode.set(barcode.trim().toUpperCase(), pid);
    }
    this.authNextRow = Math.max(1, lastRow + 1);
  }

  private _parseCheckin(rows: string[][]): void {
    this.checkinByPid.clear();
    this.checkinMissingHeaders = [];

    if (rows.length === 0 || !rows[0]?.some(c => c?.trim())) {
      this.checkinHasHeaders = false;
      this.checkinHeaderLen = 0;
      this.checkinCols = {
        participantId: 0, domainId: 1, teamName: 2, memberName: 3,
        gmail: 4, barcode: 5, checkedIn: 6, timestamp: 7,
      };
      this.checkinNextRow = 1;
      return;
    }

    this.checkinHasHeaders = true;
    const rawHeader = rows[0];
    this.checkinHeaderLen = rawHeader.length;
    const headerRow = rawHeader.map(normHeader);

    const defs: { key: keyof CheckinCols; canonical: string; aliases: string[] }[] = [
      { key: 'participantId', canonical: 'Participant ID', aliases: ['participantid', 'pid', 'id'] },
      { key: 'domainId', canonical: 'Domain ID', aliases: ['domainid', 'domain'] },
      { key: 'teamName', canonical: 'Team Name', aliases: ['teamname', 'team'] },
      { key: 'memberName', canonical: 'Team Member Name', aliases: ['teammembername', 'name', 'membername', 'participantname'] },
      { key: 'gmail', canonical: 'Gmail ID', aliases: ['gmailid', 'gmail', 'email', 'emailid'] },
      { key: 'barcode', canonical: 'Barcode Data', aliases: ['barcodedata', 'barcode'] },
      { key: 'checkedIn', canonical: 'Checked In', aliases: ['checkedin'] },
      { key: 'timestamp', canonical: 'Check-in Timestamp', aliases: ['checkintimestamp', 'checkintiemstamp', 'timestamp'] },
    ];

    let nextIdx = rawHeader.length;
    for (const def of defs) {
      const idx = findHeaderCol(headerRow, def.aliases);
      if (idx !== -1) {
        this.checkinCols[def.key] = idx;
      } else {
        this.checkinCols[def.key] = nextIdx++;
        this.checkinMissingHeaders.push(def.canonical);
      }
    }

    let lastRow = 0;
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i] ?? [];
      if (row.some(c => c?.trim())) lastRow = i;
      const pid = this.checkinCols.participantId < row.length ? (row[this.checkinCols.participantId] ?? '').trim() : '';
      if (!pid) continue;
      const barcodeData = this.checkinCols.barcode < row.length ? (row[this.checkinCols.barcode] ?? '').trim() : '';
      const checkedIn = isTruthy(this.checkinCols.checkedIn < row.length ? row[this.checkinCols.checkedIn] ?? '' : '');
      const checkinTimestamp = this.checkinCols.timestamp < row.length ? (row[this.checkinCols.timestamp] ?? '').trim() : '';
      this.checkinByPid.set(normId(pid), {
        participantId: pid,
        barcodeData,
        checkedIn,
        checkinTimestamp,
        checkinRow: i,
      });
    }
    this.checkinNextRow = Math.max(1, lastRow + 1);
  }

  private _parseBreaks(rows: string[][]): void {
    const prevActive = this.activeBreak;
    const prevConflict = this.breakConflict;
    let nextActive: number | null = null;
    let nextConflict = false;

    this.breaksEmpty = rows.length === 0 || rows.every(r => r.every(c => !c?.trim()));
    if (rows.length === 0) {
      this.activeBreak = null;
      this.breakConflict = false;
      if (prevActive !== null || prevConflict) this.breakCount = 0;
      return;
    }

    // Look for Organizer PIN in the Breaks tab
    this.hasOrganizerPinInBreaks = false;
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < (rows[r]?.length ?? 0); c++) {
        const rawCell = (rows[r][c] ?? '').trim().toLowerCase();
        if (
          rawCell === 'organizer pin' ||
          rawCell === 'organizer pin:' ||
          rawCell === 'organizer password' ||
          rawCell === 'organizer password:' ||
          rawCell === 'admin pin' ||
          rawCell === 'pin' ||
          rawCell === 'password'
        ) {
          this.hasOrganizerPinInBreaks = true;
          const nextVal = (rows[r]?.[c + 1] ?? '').trim();
          const belowVal = (rows[r + 1]?.[c] ?? '').trim();
          const found = nextVal || belowVal;
          if (found) {
            this.sheetOrganizerPin = found;
          }
        }
      }
    }

    const breakCells: { r: number; c: number; n: number }[] = [];
    const rowCounts = new Map<number, number>();
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < (rows[r]?.length ?? 0); c++) {
        const cell = (rows[r][c] ?? '').trim();
        const m = cell.match(/^break\s*([1-6])$/i);
        if (m) {
          breakCells.push({ r, c, n: parseInt(m[1], 10) });
          rowCounts.set(r, (rowCounts.get(r) ?? 0) + 1);
        }
      }
    }

    if (breakCells.length > 0) {
      // Horizontal if two or more break labels share a row, otherwise vertical
      const isHorizontal = [...rowCounts.values()].some(cnt => cnt >= 2);
      const activeBreaks: number[] = [];

      for (const { r, c, n } of breakCells) {
        const val = (isHorizontal ? (rows[r + 1]?.[c] ?? '') : (rows[r]?.[c + 1] ?? '')).trim();
        if (val === '1' || val.toUpperCase() === 'TRUE') {
          activeBreaks.push(n);
        }
      }

      if (activeBreaks.length === 1) {
        nextActive = activeBreaks[0];
      } else if (activeBreaks.length > 1) {
        nextConflict = true;
      }
    }

    this.activeBreak = nextActive;
    this.breakConflict = nextConflict;

    // Reset break scan counter to 0 whenever a break is activated, switched, deactivated, or reactivated
    if (nextActive !== prevActive || nextConflict !== prevConflict) {
      this.breakCount = 0;
    }
  }

  private _parseFood(rows: string[][]): void {
    this.foodByPid.clear();
    this.foodTeams.clear();

    let lastNonEmptyRow = -1;
    for (let i = 0; i < rows.length; i++) {
      if ((rows[i] ?? []).some(c => c?.trim())) lastNonEmptyRow = i;
    }
    this.foodNextBlockRow = lastNonEmptyRow === -1 ? 0 : lastNonEmptyRow + 2;

    if (rows.length === 0 || this.participants.length === 0) return;

    let r = 0;
    while (r < rows.length) {
      const row = rows[r] ?? [];
      const cellA = (row[0] ?? '').trim();
      if (!cellA) { r++; continue; }

      const teamKey = normTeamKey(cellA);
      const members = this.byTeam.get(teamKey);
      if (!members || members.length === 0) { r++; continue; }

      const headerRow = r;
      const memberCols = new Map<string, number>(); // normPid → 0-based col
      const usedPids = new Set<string>();
      let maxCol = 0;

      for (let c = 1; c < row.length; c++) {
        const cellName = normName(row[c] ?? '');
        if (!cellName) continue;
        maxCol = Math.max(maxCol, c);
        for (const m of members) {
          const mPid = normId(m.participantId);
          if (usedPids.has(mPid)) continue;
          if (normName(m.memberName) === cellName) {
            memberCols.set(mPid, c);
            usedPids.add(mPid);
            break;
          }
        }
      }

      // Positional recovery: if an organizer cleared a member's name in row 1, recover their slot by team index
      members.forEach((m, idx) => {
        const mPid = normId(m.participantId);
        if (!usedPids.has(mPid)) {
          const defaultCol = idx + 1;
          const currentCell = normName(row[defaultCol] ?? '');
          if (!currentCell) {
            memberCols.set(mPid, defaultCol);
            usedPids.add(mPid);
            maxCol = Math.max(maxCol, defaultCol);
          }
        }
      });

      const mealRows = new Map<number, number>();
      let maxBlockRow = r;
      for (let dr = 1; dr <= 6; dr++) {
        const br = rows[r + dr] ?? [];
        const label = (br[0] ?? '').trim().toLowerCase().replace(/\s+/g, '');
        const m = label.match(/^break([1-6])$/);
        if (m) {
          mealRows.set(parseInt(m[1], 10), r + dr);
          maxBlockRow = r + dr;
        }
      }
      // Fallback positional rows if labels missing
      for (let bn = 1; bn <= 6; bn++) {
        if (!mealRows.has(bn)) mealRows.set(bn, r + bn);
      }

      const nextCol = Math.max(maxCol + 1, 1);
      this.foodTeams.set(teamKey, {
        teamName: members[0].teamName,
        headerRow,
        memberCols,
        mealRows,
        nextCol,
      });

      // Only register members whose columns actually exist in the sheet header
      for (const member of members) {
        const pid = normId(member.participantId);
        const col = memberCols.get(pid);
        if (col === undefined) continue;
        const meals = new Map<number, boolean>();
        for (const [bn, mr] of mealRows) {
          const val = (rows[mr]?.[col] ?? '').trim();
          meals.set(bn, isTruthy(val));
        }
        this.foodByPid.set(pid, {
          participantId: member.participantId,
          teamName: member.teamName,
          col,
          meals,
          mealRows,
        });
      }

      r = Math.max(maxBlockRow + 1, r + 1);
    }
  }

  // ─── Reconcile ────────────────────────────────────────────────────────────

  private async _reconcile(): Promise<void> {
    if (this.dataConfigErrors.length > 0) return;

    const writes: BatchUpdateEntry[] = [];

    // 0. Auto-append Team Secret Code to wide Data tab if missing
    if (this.wideAutoSecretWrites.length > 0) {
      writes.push(...this.wideAutoSecretWrites);
      this.wideAutoSecretWrites = [];
    }

    // 1. Auth headers
    if (!this.authHasHeaders && this.participants.length > 0) {
      writes.push({
        range: `${quoteTab(TABS.AUTH)}!A1`,
        values: [AUTH_HEADERS],
      });
      this.authHasHeaders = true;
      this.authHeaderLen = AUTH_HEADERS.length;
    } else if (this.authMissingHeaders.length > 0) {
      writes.push({
        range: `${quoteTab(TABS.AUTH)}!${colLetter(this.authHeaderLen)}1`,
        values: [this.authMissingHeaders],
      });
      this.authHeaderLen += this.authMissingHeaders.length;
      this.authMissingHeaders = [];
    }

    // 2. Check-in Status headers + pre-populated rows
    if (!this.checkinHasHeaders && this.participants.length > 0) {
      writes.push({
        range: `${quoteTab(TABS.CHECKIN)}!A1`,
        values: [CHECKIN_HEADERS],
      });
      this.checkinHasHeaders = true;
      this.checkinHeaderLen = CHECKIN_HEADERS.length;
    } else if (this.checkinMissingHeaders.length > 0) {
      writes.push({
        range: `${quoteTab(TABS.CHECKIN)}!${colLetter(this.checkinHeaderLen)}1`,
        values: [this.checkinMissingHeaders],
      });
      this.checkinHeaderLen += this.checkinMissingHeaders.length;
      this.checkinMissingHeaders = [];
    }

    for (const p of this.participants) {
      const pid = normId(p.participantId);
      const authBarcode = this.authByPid.get(pid)?.barcodeData ?? '';
      const existing = this.checkinByPid.get(pid);

      if (!existing) {
        const row = this.checkinNextRow++;
        this.checkinByPid.set(pid, {
          participantId: p.participantId,
          barcodeData: authBarcode,
          checkedIn: false,
          checkinTimestamp: '',
          checkinRow: row,
        });
        const rowVals: string[] = [];
        const maxCol = Math.max(...Object.values(this.checkinCols));
        for (let c = 0; c <= maxCol; c++) rowVals.push('');
        rowVals[this.checkinCols.participantId] = p.participantId;
        rowVals[this.checkinCols.domainId] = p.domainId;
        rowVals[this.checkinCols.teamName] = p.teamName;
        rowVals[this.checkinCols.memberName] = p.memberName;
        rowVals[this.checkinCols.gmail] = p.gmail;
        rowVals[this.checkinCols.barcode] = authBarcode;
        writes.push({
          range: `${quoteTab(TABS.CHECKIN)}!A${row + 1}`,
          values: [rowVals],
        });
      } else if (authBarcode && !existing.barcodeData) {
        existing.barcodeData = authBarcode;
        writes.push({
          range: `${quoteTab(TABS.CHECKIN)}!${colLetter(this.checkinCols.barcode)}${existing.checkinRow + 1}`,
          values: [[authBarcode]],
        });
      }
    }

    // 3. Breaks default layout & Organizer PIN row
    if (this.breaksEmpty) {
      writes.push({
        range: `${quoteTab(TABS.BREAKS)}!A1`,
        values: [
          ['Break 1', 'Break 2', 'Break 3', 'Break 4', 'Break 5', 'Break 6'],
          ['0', '0', '0', '0', '0', '0'],
          ['', '', '', '', '', ''],
          ['Organizer PIN', CONFIG.ORGANIZER_PIN || '123456'],
        ],
      });
      this.breaksEmpty = false;
      this.hasOrganizerPinInBreaks = true;
    } else if (!this.hasOrganizerPinInBreaks) {
      writes.push({
        range: `${quoteTab(TABS.BREAKS)}!A4:B4`,
        values: [['Organizer PIN', CONFIG.ORGANIZER_PIN || '123456']],
      });
      this.hasOrganizerPinInBreaks = true;
    }

    // 4. Food Status blocks and missing member columns
    writes.push(...this._ensureFoodBlocks());

    if (writes.length > 0) {
      await this._ensureCapacityForEntries(writes);
      await this.backend.batchUpdate(writes, 'RAW');
    }
  }

  private _ensureFoodBlocks(): BatchUpdateEntry[] {
    const writes: BatchUpdateEntry[] = [];

    for (const p of this.participants) {
      const pid = normId(p.participantId);
      if (this.foodByPid.has(pid)) continue;

      const teamKey = normTeamKey(p.teamName);
      const team = this.foodTeams.get(teamKey);

      if (team) {
        // Use recovered position or assign next free column
        const col = team.memberCols.get(pid) ?? team.nextCol++;
        team.memberCols.set(pid, col);
        const meals = new Map<number, boolean>();
        for (let bn = 1; bn <= 6; bn++) meals.set(bn, false);
        this.foodByPid.set(pid, {
          participantId: p.participantId,
          teamName: p.teamName,
          col,
          meals,
          mealRows: team.mealRows,
        });
        writes.push({
          range: `${quoteTab(TABS.FOOD)}!${colLetter(col)}${team.headerRow + 1}`,
          values: [[p.memberName]],
        });
      } else {
        // Create a brand new 7-row block (+1 blank spacer) for all members of this team in Data order
        const startRow = this.foodNextBlockRow; // 0-based
        this.foodNextBlockRow = startRow + 8;

        const members = this.byTeam.get(teamKey) ?? [p];
        const header = [p.teamName, ...members.map(m => m.memberName)];
        const breakRows = Array.from({ length: 6 }, (_, i) => [
          `Break ${i + 1}`, ...members.map(() => ''),
        ]);

        const memberCols = new Map<string, number>();
        const mealRows = new Map<number, number>();
        for (let bn = 1; bn <= 6; bn++) mealRows.set(bn, startRow + bn);

        members.forEach((m, idx) => {
          const mPid = normId(m.participantId);
          const col = idx + 1;
          memberCols.set(mPid, col);
          const meals = new Map<number, boolean>();
          for (let bn = 1; bn <= 6; bn++) meals.set(bn, false);
          this.foodByPid.set(mPid, {
            participantId: m.participantId,
            teamName: m.teamName,
            col,
            meals,
            mealRows,
          });
        });

        this.foodTeams.set(teamKey, {
          teamName: p.teamName,
          headerRow: startRow,
          memberCols,
          mealRows,
          nextCol: members.length + 1,
        });

        writes.push({
          range: `${quoteTab(TABS.FOOD)}!A${startRow + 1}`,
          values: [header, ...breakRows],
        });
      }
    }

    return writes;
  }

  // ─── Grid Capacity ────────────────────────────────────────────────────────

  private async _ensureCapacityForEntries(entries: BatchUpdateEntry[]): Promise<void> {
    const needed = new Map<string, { rows: number; cols: number }>();

    for (const entry of entries) {
      const m = entry.range.match(/^'?([^'!]+)'?!([A-Z]+)(\d+)/);
      if (!m) continue;
      const tab = m[1].replace(/''/g, "'");
      let startCol = 0;
      for (const ch of m[2]) startCol = startCol * 26 + (ch.charCodeAt(0) - 64);
      const startRow = parseInt(m[3], 10); // 1-based
      const rowsNeeded = startRow + entry.values.length - 1;
      const maxWidth = entry.values.reduce((mx, r) => Math.max(mx, r.length), 1);
      const colsNeeded = startCol + maxWidth - 1;

      const cur = needed.get(tab) ?? { rows: 0, cols: 0 };
      needed.set(tab, {
        rows: Math.max(cur.rows, rowsNeeded),
        cols: Math.max(cur.cols, colsNeeded),
      });
    }

    for (const [tab, req] of needed) {
      const grid = this.gridSizes.get(tab) ?? { rows: 1000, cols: 26 };
      if (req.rows > grid.rows || req.cols > grid.cols) {
        await this.backend.expand(tab, req.rows, req.cols);
        this.gridSizes.set(tab, {
          rows: req.rows > grid.rows ? req.rows + 500 : grid.rows,
          cols: req.cols > grid.cols ? req.cols + 10 : grid.cols,
        });
      }
    }
  }

  // ─── Loops ────────────────────────────────────────────────────────────────

  private _startLoops(): void {
    if (!this.refreshTimer) {
      this.refreshTimer = setInterval(() => this._refresh().catch(console.error), CONFIG.SHEET_REFRESH_MS);
    }
    if (!this.flushTimer) {
      this.flushTimer = setInterval(() => this._flush().catch(console.error), CONFIG.SHEET_FLUSH_MS);
    }
  }

  public async stopLoops(timeoutMs = 10000): Promise<void> {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    const deadline = Date.now() + timeoutMs;
    while ((this.queue.size > 0 || this.flushRunning) && Date.now() < deadline) {
      if (!this.flushRunning) {
        await this._flush(true);
      } else {
        await sleep(100);
      }
    }
  }

  private async _refresh(): Promise<void> {
    const seqBefore = this.seq;
    const queueEmpty = this.queue.size === 0 && !this.flushRunning;

    const appOwnedTabs = [TABS.AUTH, TABS.CHECKIN, TABS.FOOD];
    const orgOwnedTabs = [TABS.DATA, TABS.BREAKS];

    const ranges = [...orgOwnedTabs, ...(queueEmpty ? appOwnedTabs : [])].map(quoteTab);

    try {
      const result = await this.backend.batchGet(ranges);
      const seqAfter = this.seq;
      const stable = queueEmpty && !this.flushRunning && seqBefore === seqAfter && this.queue.size === 0;

      // Always parse Data before Food Status so Food Status uses updated Data teams
      const parsed = new Map<string, string[][]>();
      for (const [range, rows] of Object.entries(result)) {
        const title = extractTabTitle(range);
        if (title) parsed.set(title, rows);
      }

      if (parsed.has(TABS.DATA)) this._parseTab(TABS.DATA, parsed.get(TABS.DATA)!);
      if (parsed.has(TABS.BREAKS)) this._parseTab(TABS.BREAKS, parsed.get(TABS.BREAKS)!);

      if (stable) {
        if (parsed.has(TABS.AUTH)) this._parseTab(TABS.AUTH, parsed.get(TABS.AUTH)!);
        if (parsed.has(TABS.CHECKIN)) this._parseTab(TABS.CHECKIN, parsed.get(TABS.CHECKIN)!);
        if (parsed.has(TABS.FOOD)) this._parseTab(TABS.FOOD, parsed.get(TABS.FOOD)!);
      }

      this.lastSyncAt = new Date();
      this.lastError = null;
      await this._reconcile();
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
    }
  }

  private async _flush(force = false): Promise<void> {
    if (this.flushRunning || this.queue.size === 0) return;
    if (!force && Date.now() < this.nextFlushAt) return;

    this.flushRunning = true;

    const snapshot = new Map(this.queue);
    this.queue.clear();
    this.inFlightWrites = snapshot.size;
    this.pendingWrites = this.queue.size + this.inFlightWrites;

    try {
      // Group items by tab+row, then merge horizontally adjacent cells into row ranges
      const byTabRow = new Map<string, QueueItem[]>();
      for (const item of snapshot.values()) {
        const key = `${item.tab}|${item.row}`;
        if (!byTabRow.has(key)) byTabRow.set(key, []);
        byTabRow.get(key)!.push(item);
      }

      const entries: BatchUpdateEntry[] = [];
      for (const items of byTabRow.values()) {
        items.sort((a, b) => a.col - b.col);
        let start = items[0];
        let prev = items[0];
        let rowValues: string[] = [start.value];

        for (let i = 1; i <= items.length; i++) {
          const cur = items[i];
          if (cur && cur.col === prev.col + 1) {
            rowValues.push(cur.value);
            prev = cur;
          } else {
            entries.push({
              range: `${quoteTab(start.tab)}!${colLetter(start.col)}${start.row + 1}`,
              values: [rowValues],
            });
            if (cur) {
              start = cur;
              prev = cur;
              rowValues = [cur.value];
            }
          }
        }
      }

      await this._ensureCapacityForEntries(entries);
      await this.backend.batchUpdate(entries, 'RAW');
      this.lastFlushAt = new Date();
      this.flushBackoffMs = 800;
      this.nextFlushAt = 0;
      this.lastError = null;
    } catch (err) {
      // Put back items that haven't been rewritten since snapshot
      for (const [key, item] of snapshot) {
        if (!this.queue.has(key)) {
          this.queue.set(key, item);
        }
      }
      this.nextFlushAt = Date.now() + jitter(this.flushBackoffMs);
      this.flushBackoffMs = Math.min(this.flushBackoffMs * 2, 30000);
      this.lastError = err instanceof Error ? err.message : String(err);
    } finally {
      this.flushRunning = false;
      this.inFlightWrites = 0;
      this.pendingWrites = this.queue.size;
    }
  }

  // ─── Enqueue ──────────────────────────────────────────────────────────────

  private enqueue(tab: string, row: number, col: number, value: string): void {
    const key: QueueKey = `${tab}|${row}|${col}`;
    this.queue.set(key, { tab, row, col, value });
    this.seq++;
    this.pendingWrites = this.queue.size + this.inFlightWrites;
  }

  // ─── Business Logic ───────────────────────────────────────────────────────

  /** Synchronous participant login: reads & mutates RAM with zero awaits */
  login(domainId: string, gmail: string, secret: string): {
    ok: true; participantId: string;
  } | { ok: false; error: string } {
    const emailKey = normEmail(gmail);
    const rows = this.byGmail.get(emailKey) ?? [];
    const inputClean = normSecret(secret);
    const inputDigits = secret.replace(/\D/g, '');

    const matchSecret = (p: Participant): boolean => {
      if (normSecret(p.secret) === inputClean) return true;
      const secDigits = p.secret.replace(/\D/g, '');
      if (inputDigits.length >= 10 && secDigits.length >= 10 && secDigits.endsWith(inputDigits.slice(-10))) return true;
      if (p.altSecrets) {
        for (const alt of p.altSecrets) {
          if (normSecret(alt) === inputClean) return true;
          const altDigits = alt.replace(/\D/g, '');
          if (inputDigits.length >= 10 && altDigits.length >= 10 && altDigits.endsWith(inputDigits.slice(-10))) return true;
        }
      }
      return false;
    };

    const p = rows.find(
      r => normId(r.domainId) === normId(domainId) && matchSecret(r)
    );
    if (!p) {
      return {
        ok: false,
        error: "Those details don't match our registration. Check all three fields or visit the help desk.",
      };
    }

    const pid = normId(p.participantId);
    const existingAuth = this.authByPid.get(pid);

    if (!existingAuth || !existingAuth.barcodeData) {
      const barcode = makeBarcode(p.domainId, p.participantId);
      const generatedAt = timestamp();
      const authRow = existingAuth ? existingAuth.authRow : this.authNextRow++;

      const rec: AuthRecord = { participantId: p.participantId, barcodeData: barcode, generatedAt, authRow };
      this.authByPid.set(pid, rec);
      this.authByCode.set(barcode.trim().toUpperCase(), p.participantId);

      this.enqueue(TABS.AUTH, authRow, this.authCols.domainId, p.domainId);
      this.enqueue(TABS.AUTH, authRow, this.authCols.participantId, p.participantId);
      this.enqueue(TABS.AUTH, authRow, this.authCols.teamName, p.teamName);
      this.enqueue(TABS.AUTH, authRow, this.authCols.memberName, p.memberName);
      this.enqueue(TABS.AUTH, authRow, this.authCols.gmail, p.gmail);
      this.enqueue(TABS.AUTH, authRow, this.authCols.secret, p.secret);
      this.enqueue(TABS.AUTH, authRow, this.authCols.barcode, barcode);
      this.enqueue(TABS.AUTH, authRow, this.authCols.generatedAt, generatedAt);

      this._ensureSingleParticipant(p);
      const checkin = this.checkinByPid.get(pid);
      if (checkin) {
        checkin.barcodeData = barcode;
        this.enqueue(TABS.CHECKIN, checkin.checkinRow, this.checkinCols.barcode, barcode);
      }
    }

    return { ok: true, participantId: p.participantId };
  }

  /** Synchronous verify: zero awaits between read and write */
  verify(input: {
    barcode?: string;
    participantId?: string;
    mode: 'auto' | 'checkin';
  }): VerifyResult {
    // 1. Resolve participant
    let p: Participant | undefined;

    if (input.barcode) {
      const norm = input.barcode.trim().toUpperCase();
      const pid = this.authByCode.get(norm);
      if (!pid) {
        return { tone: 'red', title: 'INVALID', detail: 'Pass not recognised', participant: null, activeBreak: this.activeBreak, checkedInAt: null };
      }
      p = this.byPid.get(normId(pid));
      if (!p) {
        return { tone: 'red', title: 'INVALID', detail: 'Pass not recognised', participant: null, activeBreak: this.activeBreak, checkedInAt: null };
      }
    } else if (input.participantId) {
      p = this.byPid.get(normId(input.participantId));
      if (!p) {
        return { tone: 'red', title: 'INVALID', detail: 'Participant not found', participant: null, activeBreak: this.activeBreak, checkedInAt: null };
      }
    } else {
      return { tone: 'red', title: 'INVALID', detail: 'Pass not recognised', participant: null, activeBreak: this.activeBreak, checkedInAt: null };
    }

    // 2. Ensure Check-in row and Food slot exist
    const pid = normId(p.participantId);
    this._ensureSingleParticipant(p);

    // 3. Check-in
    const checkin = this.checkinByPid.get(pid)!;
    let checkinResult: 'new' | 'already' = 'already';
    let checkedInAt: string | null = checkin.checkinTimestamp || null;

    if (!checkin.checkedIn) {
      const ts = timestamp();
      checkin.checkedIn = true;
      checkin.checkinTimestamp = ts;
      checkedInAt = ts;
      this.enqueue(TABS.CHECKIN, checkin.checkinRow, this.checkinCols.checkedIn, '✓');
      this.enqueue(TABS.CHECKIN, checkin.checkinRow, this.checkinCols.timestamp, ts);
      checkinResult = 'new';
    }

    // 4. Meal (only if mode == "auto")
    type MealResult = 'redeemed' | 'already' | 'none' | 'conflict' | 'skipped';
    let mealResult: MealResult = 'skipped';

    if (input.mode === 'auto') {
      if (this.breakConflict) {
        mealResult = 'conflict';
      } else if (this.activeBreak === null) {
        mealResult = 'none';
      } else {
        const bn = this.activeBreak;
        const food = this.foodByPid.get(pid);
        if (food) {
          if (food.meals.get(bn)) {
            mealResult = 'already';
          } else {
            food.meals.set(bn, true);
            const mealRow = food.mealRows.get(bn);
            if (mealRow !== undefined && food.col >= 0) {
              this.enqueue(TABS.FOOD, mealRow, food.col, 'YES');
            }
            mealResult = 'redeemed';
            this.breakCount++;
          }
        } else {
          mealResult = 'none';
        }
      }
    }

    const pInfo = {
      name: p.memberName,
      participantId: p.participantId,
      teamName: p.teamName,
      domainId: p.domainId,
      role: p.role,
    };

    // 5. Result mapping (top to bottom per §5.2)
    if (mealResult === 'already') {
      return {
        tone: 'red',
        title: 'ALREADY REDEEMED',
        detail: `Meal already collected${checkinResult === 'new' ? ' — Checked in now' : ''}`,
        participant: pInfo,
        activeBreak: this.activeBreak,
        checkedInAt,
      };
    }
    if (mealResult === 'redeemed') {
      return {
        tone: 'green',
        title: 'VERIFIED',
        detail: 'Meal — OK to serve',
        participant: pInfo,
        activeBreak: this.activeBreak,
        checkedInAt,
      };
    }
    if (mealResult === 'conflict') {
      return {
        tone: 'amber',
        title: 'CHECK BREAKS SHEET',
        detail: 'Multiple breaks active — meal not recorded',
        participant: pInfo,
        activeBreak: this.activeBreak,
        checkedInAt,
      };
    }
    if (checkinResult === 'new') {
      return {
        tone: 'green',
        title: 'VERIFIED',
        detail: mealResult === 'none' ? 'Checked in — No break active' : 'Checked in',
        participant: pInfo,
        activeBreak: this.activeBreak,
        checkedInAt,
      };
    }
    return {
      tone: 'amber',
      title: 'ALREADY CHECKED IN',
      detail: checkin.checkinTimestamp
        ? `Checked in at ${checkin.checkinTimestamp.slice(11, 16)}`
        : 'Already checked in',
      participant: pInfo,
      activeBreak: this.activeBreak,
      checkedInAt,
    };
  }

  private _ensureSingleParticipant(p: Participant): void {
    const pid = normId(p.participantId);

    // Ensure checkin row
    if (!this.checkinByPid.has(pid)) {
      const row = this.checkinNextRow++;
      const barcodeData = this.authByPid.get(pid)?.barcodeData ?? '';
      this.checkinByPid.set(pid, {
        participantId: p.participantId,
        barcodeData,
        checkedIn: false,
        checkinTimestamp: '',
        checkinRow: row,
      });
      this.enqueue(TABS.CHECKIN, row, this.checkinCols.participantId, p.participantId);
      this.enqueue(TABS.CHECKIN, row, this.checkinCols.domainId, p.domainId);
      this.enqueue(TABS.CHECKIN, row, this.checkinCols.teamName, p.teamName);
      this.enqueue(TABS.CHECKIN, row, this.checkinCols.memberName, p.memberName);
      this.enqueue(TABS.CHECKIN, row, this.checkinCols.gmail, p.gmail);
      if (barcodeData) {
        this.enqueue(TABS.CHECKIN, row, this.checkinCols.barcode, barcodeData);
      }
    }

    // Ensure food slot (and team block if missing)
    if (!this.foodByPid.has(pid)) {
      const teamKey = normTeamKey(p.teamName);
      const team = this.foodTeams.get(teamKey);

      if (team) {
        const col = team.nextCol++;
        team.memberCols.set(pid, col);
        const meals = new Map<number, boolean>();
        for (let bn = 1; bn <= 6; bn++) meals.set(bn, false);
        this.foodByPid.set(pid, {
          participantId: p.participantId,
          teamName: p.teamName,
          col,
          meals,
          mealRows: team.mealRows,
        });
        this.enqueue(TABS.FOOD, team.headerRow, col, p.memberName);
      } else {
        const startRow = this.foodNextBlockRow;
        this.foodNextBlockRow = startRow + 8;

        const members = this.byTeam.get(teamKey) ?? [p];
        const memberCols = new Map<string, number>();
        const mealRows = new Map<number, number>();
        for (let bn = 1; bn <= 6; bn++) mealRows.set(bn, startRow + bn);

        this.enqueue(TABS.FOOD, startRow, 0, p.teamName);
        for (let bn = 1; bn <= 6; bn++) {
          this.enqueue(TABS.FOOD, startRow + bn, 0, `Break ${bn}`);
        }

        members.forEach((m, idx) => {
          const mPid = normId(m.participantId);
          const col = idx + 1;
          memberCols.set(mPid, col);
          const meals = new Map<number, boolean>();
          for (let bn = 1; bn <= 6; bn++) meals.set(bn, false);
          this.foodByPid.set(mPid, {
            participantId: m.participantId,
            teamName: m.teamName,
            col,
            meals,
            mealRows,
          });
          this.enqueue(TABS.FOOD, startRow, col, m.memberName);
        });

        this.foodTeams.set(teamKey, {
          teamName: p.teamName,
          headerRow: startRow,
          memberCols,
          mealRows,
          nextCol: members.length + 1,
        });
      }
    }
  }

  /** Lookup */
  lookup(q: string): {
    participantId: string;
    name: string;
    teamName: string;
    domainId: string;
    checkedIn: boolean;
  }[] {
    const normQ = q.trim();
    if (!normQ) return [];

    // Exact PID match
    const exact = this.byPid.get(normId(normQ));
    if (exact) {
      const pid = normId(exact.participantId);
      const ci = this.checkinByPid.get(pid);
      return [{
        participantId: exact.participantId,
        name: exact.memberName,
        teamName: exact.teamName,
        domainId: exact.domainId,
        checkedIn: ci?.checkedIn ?? false,
      }];
    }

    const qLower = normQ.toLowerCase();
    const results: ReturnType<typeof this.lookup> = [];
    for (const p of this.participants) {
      if (
        p.memberName.toLowerCase().includes(qLower) ||
        p.teamName.toLowerCase().includes(qLower) ||
        p.gmail.toLowerCase().includes(qLower)
      ) {
        const pid = normId(p.participantId);
        const ci = this.checkinByPid.get(pid);
        results.push({
          participantId: p.participantId,
          name: p.memberName,
          teamName: p.teamName,
          domainId: p.domainId,
          checkedIn: ci?.checkedIn ?? false,
        });
        if (results.length >= 8) break;
      }
    }
    return results;
  }

  /** Stats (organizer endpoints never return Gmail IDs or secrets) */
  stats(withList = false): {
    present: number;
    total: number;
    breakCount: number;
    activeBreak: number | null;
    breakConflict: boolean;
    lastSyncAt: string | null;
    pendingWrites: number;
    list?: StatsEntry[];
  } {
    let present = 0;
    for (const r of this.checkinByPid.values()) {
      if (r.checkedIn) present++;
    }

    const base = {
      present,
      total: this.participants.length,
      breakCount: this.breakCount,
      activeBreak: this.activeBreak,
      breakConflict: this.breakConflict,
      lastSyncAt: this.lastSyncAt?.toISOString() ?? null,
      pendingWrites: this.pendingWrites,
    };

    if (!withList) return base;

    const list: StatsEntry[] = this.participants.map(p => {
      const pid = normId(p.participantId);
      const ci = this.checkinByPid.get(pid);
      const food = this.foodByPid.get(pid);
      return {
        participantId: p.participantId,
        name: p.memberName,
        teamName: p.teamName,
        role: p.role,
        checkedIn: ci?.checkedIn ?? false,
        checkedInAt: ci?.checkinTimestamp ?? '',
        meals: Array.from({ length: 6 }, (_, i) => food?.meals.get(i + 1) ?? false),
      };
    });

    return { ...base, list };
  }

  /** Participant info for /api/me and /dashboard (never returns unmasked secret) */
  getMe(participantId: string): {
    participant: Omit<Participant, 'secret'>;
    team: { name: string; maskedCode: string; members: { name: string; role: string; isYou: boolean }[] };
    barcode: string;
  } | null {
    const pidKey = normId(participantId);
    const p = this.byPid.get(pidKey);
    if (!p) return null;
    const auth = this.authByPid.get(pidKey);
    if (!auth) return null;

    const teamKey = normTeamKey(p.teamName);
    const members = (this.byTeam.get(teamKey) ?? [p]).map(m => ({
      name: m.memberName,
      role: m.role,
      isYou: normId(m.participantId) === pidKey,
    }));

    return {
      participant: {
        domainId: p.domainId,
        participantId: p.participantId,
        teamName: p.teamName,
        memberName: p.memberName,
        role: p.role,
        gmail: p.gmail,
      },
      team: {
        name: p.teamName,
        maskedCode: maskSecret(p.secret),
        members,
      },
      barcode: auth.barcodeData,
    };
  }

  /** Force refresh (throttled to once every 3s for the whole server) */
  async forceRefresh(): Promise<boolean> {
    const now = Date.now();
    if (now - this.lastRefreshThrottle < 3000) return false;
    this.lastRefreshThrottle = now;
    await this._refresh();
    return true;
  }

  /** Health report (no personal data) */
  health(): {
    ok: boolean;
    ready: boolean;
    lastSyncAt: string | null;
    lastFlushAt: string | null;
    pendingWrites: number;
    lastError: string | null;
    configErrors: string[];
    warnings: string[];
  } {
    const configErrors = [...this.envConfigErrors, ...this.dataConfigErrors];
    return {
      ok: this.isReady && configErrors.length === 0,
      ready: this.isReady,
      lastSyncAt: this.lastSyncAt?.toISOString() ?? null,
      lastFlushAt: this.lastFlushAt?.toISOString() ?? null,
      pendingWrites: this.pendingWrites,
      lastError: this.lastError,
      configErrors,
      warnings: this.warnings,
    };
  }
}

// ─── Singleton ────────────────────────────────────────────────────────────────

declare global {
  // eslint-disable-next-line no-var
  var __ngbStore: NGB2Store | undefined;
}

export function getStore(): NGB2Store {
  if (!globalThis.__ngbStore) {
    globalThis.__ngbStore = new NGB2Store();
  }
  return globalThis.__ngbStore;
}

export { NGB2Store };
