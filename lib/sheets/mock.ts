// lib/sheets/mock.ts
import 'server-only';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';
import { sleep, colLetter } from '../util';
import type { SheetsBackend, SheetMeta, BatchGetResult, BatchUpdateEntry } from './backend';

const DATA_DIR = join(process.cwd(), '.data');
const DATA_FILE = join(DATA_DIR, 'mock-sheet.json');

interface MockSheet {
  tabs: { [title: string]: string[][] };
  gridSizes: { [title: string]: { rows: number; cols: number } };
  errors429?: number;
}

// 60 reads + 60 writes per minute quota (sliding 60s window)
class QuotaTracker {
  private readTimes: number[] = [];
  private writeTimes: number[] = [];

  private prune(arr: number[], now: number): number[] {
    return arr.filter(t => now - t < 60000);
  }

  checkRead(n = 1): boolean {
    const now = Date.now();
    this.readTimes = this.prune(this.readTimes, now);
    if (this.readTimes.length + n > 60) return false;
    for (let i = 0; i < n; i++) this.readTimes.push(now);
    return true;
  }

  checkWrite(n = 1): boolean {
    const now = Date.now();
    this.writeTimes = this.prune(this.writeTimes, now);
    if (this.writeTimes.length + n > 60) return false;
    for (let i = 0; i < n; i++) this.writeTimes.push(now);
    return true;
  }
}

function latency(): Promise<void> {
  return sleep(250 + Math.random() * 200);
}

function seedData(): MockSheet {
  const tabs: { [title: string]: string[][] } = {};
  const gridSizes: { [title: string]: { rows: number; cols: number } } = {};

  const dataRows: string[][] = [[
    'Domain ID', 'Participant ID', 'Team Name', 'Team Member Name', 'Role', 'Gmail ID', 'Team Secret Code',
  ]];

  const teamNames = [
    'Cosmic', 'Nebula', 'Pulsar', 'Quasar', 'Rocket', 'Stellar', 'Titan', 'Umbra',
    'Vector', 'Warp', 'Xenon', 'Yield', 'Zenith', 'Alpha', 'Bravo', 'Charlie',
    'Delta', 'Echo', 'Foxtrot', 'Galaxy',
  ];

  const threeMemTeams = new Set([5, 10, 15, 20]);
  let pidCounter = 1;

  for (let t = 1; t <= 20; t++) {
    const name = teamNames[t - 1];
    const domainId = `NG${String(t).padStart(2, '0')}`;
    const teamIndex = t - 1; // 0-based so Team 1 ("Cosmic") -> COSMIC40
    const secret = `${name.toUpperCase()}${40 + teamIndex}`;
    const memberCount = threeMemTeams.has(t) ? 3 : 4;

    const memberFirstNames = ['Aarav', 'Bhavna', 'Chetan', 'Divya'];
    const memberLastNames = ['Sharma', 'Patel', 'Verma', 'Gupta', 'Singh', 'Khan'];

    for (let m = 0; m < memberCount; m++) {
      const pid = `P-${String(pidCounter).padStart(4, '0')}`;
      const first = memberFirstNames[m % memberFirstNames.length];
      const last = memberLastNames[(teamIndex + m) % memberLastNames.length];
      const memberName = `${first} ${last}`;
      const gmail = `${first.toLowerCase()}.${last.toLowerCase()}@gmail.com`;
      const role = m === 0 ? 'Leader' : 'Member';
      dataRows.push([domainId, pid, name, memberName, role, gmail, secret]);
      pidCounter++;
    }
  }

  tabs['Data'] = dataRows;
  gridSizes['Data'] = { rows: 1000, cols: 26 };

  return { tabs, gridSizes, errors429: 0 };
}

function loadSheet(): MockSheet {
  if (!existsSync(DATA_FILE)) {
    mkdirSync(DATA_DIR, { recursive: true });
    const data = seedData();
    writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
    return data;
  }
  const parsed = JSON.parse(readFileSync(DATA_FILE, 'utf-8')) as MockSheet;
  if (parsed.errors429 === undefined) parsed.errors429 = 0;
  return parsed;
}

function saveSheet(data: MockSheet): void {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function colIndex(col: string): number {
  let result = 0;
  for (const c of col) {
    result = result * 26 + (c.charCodeAt(0) - 64);
  }
  return result - 1;
}

function parseRange(range: string): { title: string; startRow: number; startCol: number; endRow?: number; endCol?: number } {
  const m = range.match(/^'?([^'!]+)'?!([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/);
  if (!m) {
    // Tab-only range like 'Data' or 'Check-in Status'
    const clean = range.trim().replace(/^'(.*)'$/, '$1').replace(/''/g, "'");
    return { title: clean, startRow: 0, startCol: 0 };
  }
  const title = m[1].replace(/''/g, "'");
  const startCol = colIndex(m[2]);
  const startRow = parseInt(m[3], 10) - 1;
  const endCol = m[4] ? colIndex(m[4]) : undefined;
  const endRow = m[5] ? parseInt(m[5], 10) - 1 : undefined;
  return { title, startRow, startCol, endRow, endCol };
}

export class MockSheetsBackend implements SheetsBackend {
  private quota = new QuotaTracker();

  private record429(): never {
    const data = loadSheet();
    data.errors429 = (data.errors429 ?? 0) + 1;
    saveSheet(data);
    throw Object.assign(new Error('Quota exceeded (429)'), { code: 429, status: 429 });
  }

  async meta(): Promise<SheetMeta[]> {
    await latency();
    if (!this.quota.checkRead()) this.record429();
    const data = loadSheet();
    return Object.keys(data.tabs).map((title, i) => ({
      sheetId: i,
      title,
      rowCount: data.gridSizes[title]?.rows ?? 1000,
      colCount: data.gridSizes[title]?.cols ?? 26,
    }));
  }

  async addTabs(titles: string[]): Promise<void> {
    if (titles.length === 0) return;
    await latency();
    if (!this.quota.checkWrite()) this.record429();
    const data = loadSheet();
    for (const title of titles) {
      if (!data.tabs[title]) {
        data.tabs[title] = [];
        data.gridSizes[title] = { rows: 1000, cols: 26 };
      }
    }
    saveSheet(data);
  }

  async expand(title: string, rows: number, cols: number): Promise<void> {
    await latency();
    if (!this.quota.checkRead() || !this.quota.checkWrite()) this.record429();
    const data = loadSheet();
    if (!data.gridSizes[title]) data.gridSizes[title] = { rows: 1000, cols: 26 };
    const g = data.gridSizes[title];
    if (rows > g.rows) g.rows = rows + 500;
    if (cols > g.cols) g.cols = cols + 10;
    saveSheet(data);
  }

  async batchGet(ranges: string[]): Promise<BatchGetResult> {
    if (ranges.length === 0) return {};
    await latency();
    if (!this.quota.checkRead()) this.record429();
    const data = loadSheet();
    const result: BatchGetResult = {};
    for (const range of ranges) {
      const { title, startRow, startCol, endRow, endCol } = parseRange(range);
      const tab = data.tabs[title] ?? [];
      const grid = data.gridSizes[title] ?? { rows: 1000, cols: 26 };
      const rows: string[][] = [];
      const maxRow = endRow !== undefined ? Math.min(endRow, tab.length - 1) : tab.length - 1;
      for (let r = startRow; r <= maxRow; r++) {
        const row = tab[r] ?? [];
        const maxCol = endCol !== undefined ? endCol : row.length - 1;
        rows.push(row.slice(startCol, maxCol + 1));
      }
      const key = `${title.includes(' ') ? `'${title}'` : title}!A1:${colLetter(grid.cols - 1)}${grid.rows}`;
      result[key] = rows;
    }
    return result;
  }

  async batchUpdate(entries: BatchUpdateEntry[], _valueInputOption: 'RAW' | 'USER_ENTERED' = 'RAW'): Promise<void> {
    if (entries.length === 0) return;
    await latency();
    if (!this.quota.checkWrite()) this.record429();
    const data = loadSheet();
    for (const entry of entries) {
      const { title, startRow, startCol } = parseRange(entry.range);
      if (!data.tabs[title]) {
        data.tabs[title] = [];
        data.gridSizes[title] = { rows: 1000, cols: 26 };
      }
      const grid = data.gridSizes[title] ?? { rows: 1000, cols: 26 };
      const neededRows = startRow + entry.values.length;
      const maxWidth = entry.values.reduce((m, r) => Math.max(m, r.length), 0);
      const neededCols = startCol + maxWidth;
      if (neededRows > grid.rows || neededCols > grid.cols) {
        throw Object.assign(
          new Error(`Range ${entry.range} exceeds grid limits (${grid.rows}x${grid.cols})`),
          { code: 400, status: 400 }
        );
      }

      const tab = data.tabs[title];
      for (let r = 0; r < entry.values.length; r++) {
        const rowIdx = startRow + r;
        while (tab.length <= rowIdx) tab.push([]);
        const row = tab[rowIdx];
        for (let c = 0; c < entry.values[r].length; c++) {
          const colIdx = startCol + c;
          while (row.length <= colIdx) row.push('');
          row[colIdx] = entry.values[r][c];
        }
      }
    }
    saveSheet(data);
  }
}
