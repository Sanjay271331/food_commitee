// lib/sheets/google.ts
import 'server-only';
import { sheets as googleSheets, auth as googleAuth } from '@googleapis/sheets';
import { CONFIG } from '../config';
import { sleep, jitter } from '../util';
import type { SheetsBackend, SheetMeta, BatchGetResult, BatchUpdateEntry } from './backend';

function getAuth() {
  return new googleAuth.JWT({
    email: CONFIG.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: CONFIG.GOOGLE_PRIVATE_KEY,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
  let delay = 800;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err: unknown) {
      const e = err as { code?: number; status?: number; response?: { status?: number }; message?: string };
      const status = e.code ?? e.status ?? e.response?.status ?? 0;
      if (status === 400 || status === 403) throw err;
      if (i === attempts - 1) throw err;
      const wait = jitter(delay);
      delay = Math.min(delay * 2, 30000);
      await sleep(wait);
    }
  }
  throw new Error('unreachable');
}

export class GoogleSheetsBackend implements SheetsBackend {
  private sheets = googleSheets({ version: 'v4', auth: getAuth() });
  private spreadsheetId = CONFIG.GOOGLE_SHEET_ID;

  async meta(): Promise<SheetMeta[]> {
    return withRetry(async () => {
      const res = await this.sheets.spreadsheets.get({
        spreadsheetId: this.spreadsheetId,
        fields: 'sheets(properties(sheetId,title,gridProperties))',
      });
      return (res.data.sheets ?? []).map(s => ({
        sheetId: s.properties?.sheetId ?? 0,
        title: s.properties?.title ?? '',
        rowCount: s.properties?.gridProperties?.rowCount ?? 1000,
        colCount: s.properties?.gridProperties?.columnCount ?? 26,
      }));
    });
  }

  async addTabs(titles: string[]): Promise<void> {
    if (titles.length === 0) return;
    return withRetry(async () => {
      await this.sheets.spreadsheets.batchUpdate({
        spreadsheetId: this.spreadsheetId,
        requestBody: {
          requests: titles.map(title => ({
            addSheet: { properties: { title } },
          })),
        },
      });
    });
  }

  async expand(title: string, rows: number, cols: number): Promise<void> {
    return withRetry(async () => {
      const metaRes = await this.sheets.spreadsheets.get({
        spreadsheetId: this.spreadsheetId,
        fields: 'sheets(properties(sheetId,title,gridProperties))',
      });
      const sheet = (metaRes.data.sheets ?? []).find(s => s.properties?.title === title);
      const sheetId = sheet?.properties?.sheetId;
      if (sheetId === undefined || sheetId === null) return;
      const curRows = sheet?.properties?.gridProperties?.rowCount ?? 1000;
      const curCols = sheet?.properties?.gridProperties?.columnCount ?? 26;
      const requests: object[] = [];
      if (rows > curRows) {
        requests.push({
          appendDimension: {
            sheetId,
            dimension: 'ROWS',
            length: rows - curRows + 500,
          },
        });
      }
      if (cols > curCols) {
        requests.push({
          appendDimension: {
            sheetId,
            dimension: 'COLUMNS',
            length: cols - curCols + 10,
          },
        });
      }
      if (requests.length > 0) {
        await this.sheets.spreadsheets.batchUpdate({
          spreadsheetId: this.spreadsheetId,
          requestBody: { requests },
        });
      }
    });
  }

  async batchGet(ranges: string[]): Promise<BatchGetResult> {
    if (ranges.length === 0) return {};
    return withRetry(async () => {
      const res = await this.sheets.spreadsheets.values.batchGet({
        spreadsheetId: this.spreadsheetId,
        ranges,
        valueRenderOption: 'FORMATTED_VALUE',
      });
      const result: BatchGetResult = {};
      for (const vr of res.data.valueRanges ?? []) {
        result[vr.range ?? ''] = (vr.values as string[][]) ?? [];
      }
      return result;
    });
  }

  async batchUpdate(entries: BatchUpdateEntry[], valueInputOption: 'RAW' | 'USER_ENTERED' = 'RAW'): Promise<void> {
    if (entries.length === 0) return;
    return withRetry(async () => {
      await this.sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: this.spreadsheetId,
        requestBody: {
          valueInputOption,
          data: entries.map(e => ({ range: e.range, values: e.values })),
        },
      });
    });
  }
}
