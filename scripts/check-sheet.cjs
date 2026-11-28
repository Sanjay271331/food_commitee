const { auth, sheets } = require('@googleapis/sheets');
const fs = require('fs');

const env = Object.fromEntries(
  fs.readFileSync('.env', 'utf8')
    .split(/\r?\n/)
    .filter(l => l && !l.startsWith('#') && l.includes('='))
    .map(l => {
      const idx = l.indexOf('=');
      let val = l.slice(idx + 1).trim();
      if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
      return [l.slice(0, idx).trim(), val];
    })
);

async function inspect() {
  const jwt = new auth.JWT({
    email: env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const client = sheets({ version: 'v4', auth: jwt });
  const spreadsheetId = env.GOOGLE_SHEET_ID;
  const res = await client.spreadsheets.values.batchGet({
    spreadsheetId,
    ranges: ['Data!A1:Z5', 'Breaks!A1:H5', 'Auth!A1:E2', 'Check-in Status!A1:E2', 'Food Status!A1:H2'],
  });
  for (const vr of res.data.valueRanges || []) {
    console.log(vr.range, JSON.stringify(vr.values || []));
  }
}
inspect().catch(console.error);
