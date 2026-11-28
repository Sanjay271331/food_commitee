const fs = require('fs');
const raw = fs.readFileSync('.env', 'utf8');

const keyMatch = raw.match(/GOOGLE_PRIVATE_KEY="([\s\S]+?)"\n/);
const key = keyMatch ? keyMatch[1].replace(/\\n/g, '\n') : '';
const emailMatch = raw.match(/GOOGLE_SERVICE_ACCOUNT_EMAIL=([^\r\n]+)/);
const sheetMatch = raw.match(/GOOGLE_SHEET_ID=([^\r\n]+)/);

const email = emailMatch ? emailMatch[1].trim() : '';
const sheetId = sheetMatch ? sheetMatch[1].trim() : '';

if (!key || !key.includes('BEGIN PRIVATE KEY') || !email || !sheetId) {
  console.log('ERROR: Missing Google env vars in .env');
  process.exit(1);
}

console.log('Key parsed OK, length:', key.length);

const { sheets: googleSheets, auth: googleAuth } = require('@googleapis/sheets');

const jwt = new googleAuth.JWT({
  email: email,
  key: key,
  scopes: ['https://www.googleapis.com/auth/spreadsheets']
});

jwt.authorize(function(err) {
  if (err) {
    console.log('STEP 1 FAIL - JWT auth failed:', err.message);
    return;
  }
  console.log('STEP 1 OK - Authenticated with Google');

  const sheets = googleSheets({ version: 'v4', auth: jwt });

  sheets.spreadsheets.get({
    spreadsheetId: sheetId,
    fields: 'properties.title,sheets(properties.title)'
  }).then(function(r) {
    console.log('STEP 2 OK - Sheet access granted!');
    console.log('Sheet title:', r.data.properties.title);
    var tabs = r.data.sheets.map(function(s) { return s.properties.title; });
    console.log('Tabs:', tabs.join(', '));
  }).catch(function(e) {
    console.log('STEP 2 FAIL - Sheet access error (code ' + e.code + '):', e.message);
  });
});
