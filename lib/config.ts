// lib/config.ts
export interface ConfigError {
  field: string;
  message: string;
}

function env(key: string, def?: string): string {
  return process.env[key] ?? def ?? '';
}

export const CONFIG = {
  SHEETS_BACKEND: env('SHEETS_BACKEND', 'mock') as 'google' | 'mock',
  GOOGLE_SHEET_ID: env('GOOGLE_SHEET_ID'),
  GOOGLE_SERVICE_ACCOUNT_EMAIL: env('GOOGLE_SERVICE_ACCOUNT_EMAIL'),
  GOOGLE_PRIVATE_KEY: env('GOOGLE_PRIVATE_KEY', '').replace(/\\n/g, '\n'),
  ORGANIZER_PIN: env('ORGANIZER_PIN'),
  JWT_SECRET: env('JWT_SECRET'),
  BARCODE_SECRET: env('BARCODE_SECRET'),
  EVENT_TIMEZONE: env('EVENT_TIMEZONE', 'Asia/Kolkata'),
  BARCODE_PREFIX: env('BARCODE_PREFIX', 'NGB2'),
  SHEET_REFRESH_MS: parseInt(env('SHEET_REFRESH_MS', '5000'), 10),
  SHEET_FLUSH_MS: parseInt(env('SHEET_FLUSH_MS', '1200'), 10),
};

export function validateConfig(): ConfigError[] {
  const errors: ConfigError[] = [];

  if (CONFIG.SHEETS_BACKEND !== 'google' && CONFIG.SHEETS_BACKEND !== 'mock') {
    errors.push({ field: 'SHEETS_BACKEND', message: 'Must be "google" or "mock"' });
  }

  if (CONFIG.SHEETS_BACKEND === 'google') {
    if (!CONFIG.GOOGLE_SHEET_ID)
      errors.push({ field: 'GOOGLE_SHEET_ID', message: 'Required when SHEETS_BACKEND=google' });
    if (!CONFIG.GOOGLE_SERVICE_ACCOUNT_EMAIL)
      errors.push({ field: 'GOOGLE_SERVICE_ACCOUNT_EMAIL', message: 'Required when SHEETS_BACKEND=google' });
    if (!CONFIG.GOOGLE_PRIVATE_KEY || !CONFIG.GOOGLE_PRIVATE_KEY.includes('BEGIN PRIVATE KEY'))
      errors.push({ field: 'GOOGLE_PRIVATE_KEY', message: 'Must be a valid PEM private key' });
  }

  if (!CONFIG.ORGANIZER_PIN || CONFIG.ORGANIZER_PIN.length < 4 || CONFIG.ORGANIZER_PIN === 'CHANGE_ME_MIN_6_DIGITS')
    errors.push({ field: 'ORGANIZER_PIN', message: 'Must be configured (6+ digits recommended)' });

  if (!CONFIG.JWT_SECRET || CONFIG.JWT_SECRET.length < 32)
    errors.push({ field: 'JWT_SECRET', message: 'Must be at least 32 random characters' });

  if (!CONFIG.BARCODE_SECRET || CONFIG.BARCODE_SECRET.length < 32)
    errors.push({ field: 'BARCODE_SECRET', message: 'Must be at least 32 random characters' });

  if (!Number.isFinite(CONFIG.SHEET_REFRESH_MS) || CONFIG.SHEET_REFRESH_MS < 1000)
    errors.push({ field: 'SHEET_REFRESH_MS', message: 'Must be a positive integer >= 1000' });

  if (!Number.isFinite(CONFIG.SHEET_FLUSH_MS) || CONFIG.SHEET_FLUSH_MS < 200)
    errors.push({ field: 'SHEET_FLUSH_MS', message: 'Must be a positive integer >= 200' });

  try {
    Intl.DateTimeFormat(undefined, { timeZone: CONFIG.EVENT_TIMEZONE });
  } catch {
    errors.push({ field: 'EVENT_TIMEZONE', message: `Invalid timezone: ${CONFIG.EVENT_TIMEZONE}` });
  }

  return errors;
}
