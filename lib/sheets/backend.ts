// lib/sheets/backend.ts
import 'server-only';

export interface SheetMeta {
  sheetId: number;
  title: string;
  rowCount: number;
  colCount: number;
}

export interface BatchGetResult {
  [range: string]: string[][];
}

export interface BatchUpdateEntry {
  range: string;
  values: string[][];
}

export interface SheetsBackend {
  meta(): Promise<SheetMeta[]>;
  addTabs(titles: string[]): Promise<void>;
  expand(title: string, rows: number, cols: number): Promise<void>;
  batchGet(ranges: string[]): Promise<BatchGetResult>;
  batchUpdate(entries: BatchUpdateEntry[], valueInputOption?: 'RAW' | 'USER_ENTERED'): Promise<void>;
}
