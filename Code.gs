// Code.gs — Optional Google Apps Script helper for organizers
// Paste into Extensions > Apps Script inside your Google Sheet

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Event Controls')
    .addItem('Change Organizer PIN / Password...', 'changeOrganizerPin')
    .addSeparator()
    .addItem('Convert Wide Registration (1 Team/Row) to Data Tab', 'convertWideToData')
    .addItem('Initialize Data Tab Headers', 'initDataHeaders')
    .addSeparator()
    .addItem('Activate Break 1 (turn off others)', 'activateBreak1')
    .addItem('Activate Break 2 (turn off others)', 'activateBreak2')
    .addItem('Activate Break 3 (turn off others)', 'activateBreak3')
    .addItem('Activate Break 4 (turn off others)', 'activateBreak4')
    .addItem('Activate Break 5 (turn off others)', 'activateBreak5')
    .addItem('Activate Break 6 (turn off others)', 'activateBreak6')
    .addSeparator()
    .addItem('Clear All Breaks', 'clearAllBreaks')
    .addSeparator()
    .addItem('Clear Meal for Participant (by ID)...', 'clearMealForParticipant')
    .addToUi();
}

function changeOrganizerPin() {
  var ui = SpreadsheetApp.getUi();
  var prompt = ui.prompt('Change Organizer PIN', 'Enter the new Organizer PIN / Password (e.g. 123456):', ui.ButtonSet.OK_CANCEL);
  if (prompt.getSelectedButton() === ui.Button.OK) {
    var newPin = prompt.getResponseText().trim();
    if (!newPin || newPin.length < 4) {
      ui.alert('PIN must be at least 4 characters.');
      return;
    }
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName('Breaks');
    if (!sheet) {
      sheet = ss.insertSheet('Breaks');
    }
    sheet.getRange('A4').setValue('Organizer PIN');
    sheet.getRange('B4').setValue(newPin);
    ui.alert('Organizer PIN updated to: ' + newPin + '\n\nThe scanner will automatically accept this new PIN within ~5 seconds.');
  }
}

function initDataHeaders() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Data');
  if (!sheet) {
    sheet = ss.insertSheet('Data');
  }
  var firstRow = sheet.getRange(1, 1, 1, 7).getValues()[0];
  var hasContent = firstRow.some(function(c) { return String(c).trim() !== ''; });
  if (hasContent) {
    SpreadsheetApp.getUi().alert('Row 1 of Data already has content. No changes made.');
    return;
  }
  sheet.getRange(1, 1, 1, 7).setValues([[
    'Domain ID',
    'Participant ID',
    'Team Name',
    'Team Member Name',
    'Role',
    'Gmail ID',
    'Team Secret Code'
  ]]);
  SpreadsheetApp.getUi().alert('Data tab headers created! Add participant rows starting at Row 2.');
}

/**
 * Converts wide 1-team-per-row registration data:
 *   Domain ID | TEAM NAME | TEAM LEADER'S NAME | LEADER'S EMAIL | LEADER'SPHONENUMBER | TEAM LEADER COLLEGE |
 *   TEAM MEMBER 2..4 (Name, Email, Phone Number, College) [+ optional Team Secret Code]
 * into the normalized tall `Data` tab (one participant per row) with Participant IDs & Team Secret Codes.
 *
 * Looks in `Raw Data` first, then `Form Responses 1`, then `Data` (backing up `Data` -> `Raw Data` first).
 */
function convertWideToData() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  var sourceSheet = ss.getSheetByName('Raw Data') || ss.getSheetByName('Form Responses 1');
  var dataSheet = ss.getSheetByName('Data');
  var backedUpFromData = false;

  if (!sourceSheet && dataSheet) {
    var dVals = dataSheet.getDataRange().getValues();
    if (dVals.length > 0) {
      var dNorm = dVals[0].map(normHeaderGs);
      var hasLeaderCol = findColAlias(dNorm, ['teamleadersname', 'leadersname', 'leadername', 'teamleadername']) !== -1;
      if (hasLeaderCol) {
        // Backup wide Data to Raw Data so nothing is overwritten blindly
        var backupName = 'Raw Data';
        var backupSheet = ss.getSheetByName(backupName);
        if (!backupSheet) {
          backupSheet = ss.insertSheet(backupName);
        } else {
          backupSheet.clearContents();
        }
        backupSheet.getRange(1, 1, dVals.length, dVals[0].length).setValues(dVals);
        sourceSheet = backupSheet;
        backedUpFromData = true;
      }
    }
  }

  if (!sourceSheet) {
    ui.alert('Could not find a wide registration tab. Paste your wide table into "Raw Data" or "Data" and try again.');
    return;
  }

  var rows = sourceSheet.getDataRange().getValues();
  if (rows.length < 2) {
    ui.alert('Source tab "' + sourceSheet.getName() + '" has no data rows.');
    return;
  }

  var headers = rows[0].map(normHeaderGs);
  var domainCol = findColAlias(headers, ['domainid', 'domain']);
  var teamCol = findColAlias(headers, ['teamname', 'team']);
  var secretCol = findColAlias(headers, ['teamsecretcode', 'secret', 'teamcode', 'secretcode']);

  var slots = [
    {
      role: 'Leader',
      nameCol: findColAlias(headers, ['teamleadersname', 'leadersname', 'leadername', 'teamleadername']),
      emailCol: findColAlias(headers, ['leadersemail', 'leaderemail', 'leadersgmail', 'leadergmail']),
      phoneCol: findColAlias(headers, ['leadersphonenumber', 'leaderphonenumber', 'teamleaderphonenumber', 'teamleadersphonenumber', 'leaderphone']),
      collegeCol: findColAlias(headers, ['teamleadercollege', 'leadercollege', 'leaderscollege'])
    },
    {
      role: 'Member',
      nameCol: findColAlias(headers, ['teammember2', 'teammember2name', 'member2', 'member2name']),
      emailCol: findColAlias(headers, ['teammember2email', 'teammember2gmail', 'member2email', 'member2gmail']),
      phoneCol: findColAlias(headers, ['teammember2phonenumber', 'member2phonenumber', 'teammember2phone', 'member2phone']),
      collegeCol: findColAlias(headers, ['teammember2college', 'member2college'])
    },
    {
      role: 'Member',
      nameCol: findColAlias(headers, ['teammember3', 'teammember3name', 'member3', 'member3name']),
      emailCol: findColAlias(headers, ['teammember3email', 'teammember3gmail', 'member3email', 'member3gmail']),
      phoneCol: findColAlias(headers, ['teammember3phonenumber', 'member3phonenumber', 'teammember3phone', 'member3phone']),
      collegeCol: findColAlias(headers, ['teammember3college', 'member3college'])
    },
    {
      role: 'Member',
      nameCol: findColAlias(headers, ['teammember4', 'teammember4name', 'member4', 'member4name']),
      emailCol: findColAlias(headers, ['teammember4email', 'teammember4gmail', 'member4email', 'member4gmail']),
      phoneCol: findColAlias(headers, ['teammember4phonenumber', 'member4phonenumber', 'teammember4phone', 'member4phone']),
      collegeCol: findColAlias(headers, ['teammember4college', 'member4college'])
    }
  ];

  if (domainCol === -1 || teamCol === -1 || slots[0].nameCol === -1 || slots[0].emailCol === -1) {
    ui.alert('Missing required wide headers (Domain ID, TEAM NAME, TEAM LEADER\'S NAME, LEADER\'S EMAIL).');
    return;
  }

  // If source sheet doesn't have a Team Secret Code column, add one to the right so organizers have the codes!
  var generatedSecretsCol = [];
  var needWriteSecretsBack = false;
  if (secretCol === -1) {
    needWriteSecretsBack = true;
    generatedSecretsCol.push(['Team Secret Code']);
  }

  var out = [[
    'Domain ID',
    'Participant ID',
    'Team Name',
    'Team Member Name',
    'Role',
    'Gmail ID',
    'Team Secret Code',
    'Phone Number',
    'College'
  ]];

  var usedCodes = {};
  var pidCounter = 1;
  var teamCount = 0;

  for (var r = 1; r < rows.length; r++) {
    var row = rows[r];
    var domainId = String(row[domainCol] || '').trim();
    var teamName = String(row[teamCol] || '').trim();

    if (!domainId && !teamName) {
      if (needWriteSecretsBack) generatedSecretsCol.push(['']);
      continue;
    }

    var secret = secretCol !== -1 ? String(row[secretCol] || '').trim() : '';
    if (!secret) {
      secret = makeTeamSecretCode(teamName, r, usedCodes);
    }
    usedCodes[secret.toUpperCase()] = true;
    if (needWriteSecretsBack) generatedSecretsCol.push([secret]);

    teamCount++;
    for (var s = 0; s < slots.length; s++) {
      var sl = slots[s];
      if (sl.nameCol === -1 || sl.emailCol === -1) continue;
      var mName = String(row[sl.nameCol] || '').trim();
      var mEmail = String(row[sl.emailCol] || '').trim();
      if (isEmptyPlaceholder(mName) && isEmptyPlaceholder(mEmail)) continue;
      if (isEmptyPlaceholder(mName) || isEmptyPlaceholder(mEmail)) continue;

      var mPhone = sl.phoneCol !== -1 ? String(row[sl.phoneCol] || '').trim() : '';
      var mCollege = sl.collegeCol !== -1 ? String(row[sl.collegeCol] || '').trim() : '';
      var pid = 'P-' + ('0000' + pidCounter).slice(-4);
      pidCounter++;

      out.push([domainId, pid, teamName, mName, sl.role, mEmail, secret, mPhone, mCollege]);
    }
  }

  if (needWriteSecretsBack) {
    sourceSheet.getRange(1, rows[0].length + 1, generatedSecretsCol.length, 1).setValues(generatedSecretsCol);
  }

  if (!dataSheet) {
    dataSheet = ss.insertSheet('Data');
  } else {
    dataSheet.clearContents();
  }
  dataSheet.getRange(1, 1, out.length, out[0].length).setValues(out);

  ui.alert(
    'Converted ' + teamCount + ' teams into ' + (out.length - 1) + ' participants in the "Data" tab!\n' +
    (backedUpFromData ? 'Your original wide table was backed up to "Raw Data".\n' : '') +
    (needWriteSecretsBack ? 'Generated "Team Secret Code" column was also added to "' + sourceSheet.getName() + '".' : '')
  );
}

function makeTeamSecretCode(teamName, rowIdx, usedCodes) {
  var prefix = String(teamName || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  if (prefix.length < 2) prefix = 'TEAM';
  var num = 40 + rowIdx - 1;
  var candidate = prefix + num;
  while (usedCodes[candidate]) {
    num++;
    candidate = prefix + num;
  }
  return candidate;
}

function isEmptyPlaceholder(v) {
  var t = String(v || '').trim().toLowerCase();
  return !t || t === '-' || t === 'na' || t === 'n/a' || t === 'none' || t === 'nil';
}

function normHeaderGs(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function activateBreak(n) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Breaks');
  if (!sheet) {
    SpreadsheetApp.getUi().alert('Breaks tab not found');
    return;
  }

  var data = sheet.getDataRange().getValues();
  var breakCells = [];
  var rowCounts = {};

  for (var r = 0; r < data.length; r++) {
    for (var c = 0; c < data[r].length; c++) {
      var m = String(data[r][c] || '').trim().match(/^break\s*([1-6])$/i);
      if (m) {
        breakCells.push({ r: r, c: c, n: parseInt(m[1], 10) });
        rowCounts[r] = (rowCounts[r] || 0) + 1;
      }
    }
  }

  if (breakCells.length === 0) {
    sheet.getRange(1, 1, 2, 6).setValues([
      ['Break 1', 'Break 2', 'Break 3', 'Break 4', 'Break 5', 'Break 6'],
      [n === 1 ? '1' : '0', n === 2 ? '1' : '0', n === 3 ? '1' : '0', n === 4 ? '1' : '0', n === 5 ? '1' : '0', n === 6 ? '1' : '0']
    ]);
    SpreadsheetApp.getUi().alert('Break ' + n + ' is now ACTIVE (app picks this up within ~8s).');
    return;
  }

  var isHorizontal = Object.keys(rowCounts).some(function(k) { return rowCounts[k] >= 2; });
  for (var i = 0; i < breakCells.length; i++) {
    var cellInfo = breakCells[i];
    var targetRow = isHorizontal ? cellInfo.r + 2 : cellInfo.r + 1;
    var targetCol = isHorizontal ? cellInfo.c + 1 : cellInfo.c + 2;
    sheet.getRange(targetRow, targetCol).setValue(cellInfo.n === n ? '1' : '0');
  }

  SpreadsheetApp.getUi().alert('Break ' + n + ' is now ACTIVE (all others set to 0). App picks this up within ~8s.');
}

function activateBreak1() { activateBreak(1); }
function activateBreak2() { activateBreak(2); }
function activateBreak3() { activateBreak(3); }
function activateBreak4() { activateBreak(4); }
function activateBreak5() { activateBreak(5); }
function activateBreak6() { activateBreak(6); }

function clearAllBreaks() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Breaks');
  if (!sheet) {
    SpreadsheetApp.getUi().alert('Breaks tab not found');
    return;
  }

  var data = sheet.getDataRange().getValues();
  var breakCells = [];
  var rowCounts = {};

  for (var r = 0; r < data.length; r++) {
    for (var c = 0; c < data[r].length; c++) {
      var m = String(data[r][c] || '').trim().match(/^break\s*([1-6])$/i);
      if (m) {
        breakCells.push({ r: r, c: c, n: parseInt(m[1], 10) });
        rowCounts[r] = (rowCounts[r] || 0) + 1;
      }
    }
  }

  var isHorizontal = Object.keys(rowCounts).some(function(k) { return rowCounts[k] >= 2; });
  for (var i = 0; i < breakCells.length; i++) {
    var cellInfo = breakCells[i];
    var targetRow = isHorizontal ? cellInfo.r + 2 : cellInfo.r + 1;
    var targetCol = isHorizontal ? cellInfo.c + 1 : cellInfo.c + 2;
    sheet.getRange(targetRow, targetCol).setValue('0');
  }

  SpreadsheetApp.getUi().alert('All breaks cleared (0).');
}

function clearMealForParticipant() {
  var ui = SpreadsheetApp.getUi();
  var pidResp = ui.prompt('Enter Participant ID (e.g. P-0001):');
  if (pidResp.getSelectedButton() !== ui.Button.OK) return;
  var pid = pidResp.getResponseText().trim().toUpperCase().replace(/\s+/g, '');
  if (!pid) return;

  var breakResp = ui.prompt('Enter Break number to clear (1-6):');
  if (breakResp.getSelectedButton() !== ui.Button.OK) return;
  var bn = parseInt(breakResp.getResponseText().trim(), 10);
  if (isNaN(bn) || bn < 1 || bn > 6) {
    ui.alert('Invalid break number (must be 1 to 6).');
    return;
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var dataSheet = ss.getSheetByName('Data');
  var foodSheet = ss.getSheetByName('Food Status');
  if (!dataSheet || !foodSheet) {
    ui.alert('Data or Food Status tab not found.');
    return;
  }

  var dataRows = dataSheet.getDataRange().getValues();
  if (dataRows.length < 2) {
    ui.alert('Data tab is empty.');
    return;
  }

  var headers = dataRows[0].map(normHeaderGs);
  var pidCol = findColAlias(headers, ['participantid', 'pid', 'id']);
  var teamCol = findColAlias(headers, ['teamname', 'team']);
  var nameCol = findColAlias(headers, ['teammembername', 'name', 'membername', 'participantname']);
  if (pidCol === -1 || teamCol === -1 || nameCol === -1) {
    ui.alert('Required columns missing in Data tab.');
    return;
  }

  var targetTeam = '';
  var targetName = '';
  var dupOrdinal = 0;

  for (var i = 1; i < dataRows.length; i++) {
    var rowPid = String(dataRows[i][pidCol] || '').trim().toUpperCase().replace(/\s+/g, '');
    var rowTeam = String(dataRows[i][teamCol] || '').trim().toLowerCase().replace(/\s+/g, ' ');
    var rowName = String(dataRows[i][nameCol] || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (rowPid === pid) {
      targetTeam = rowTeam;
      targetName = rowName;
      break;
    }
  }

  if (!targetName || !targetTeam) {
    ui.alert('Participant ' + pid + ' not found in Data tab.');
    return;
  }

  for (var j = 1; j < dataRows.length; j++) {
    var rPid = String(dataRows[j][pidCol] || '').trim().toUpperCase().replace(/\s+/g, '');
    var rTeam = String(dataRows[j][teamCol] || '').trim().toLowerCase().replace(/\s+/g, ' ');
    var rName = String(dataRows[j][nameCol] || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (rTeam === targetTeam && rName === targetName) {
      if (rPid === pid) break;
      dupOrdinal++;
    }
  }

  var foodRows = foodSheet.getDataRange().getValues();
  for (var r = 0; r < foodRows.length; r++) {
    var teamCell = String(foodRows[r][0] || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (teamCell !== targetTeam) continue;

    var seen = 0;
    var memberCol = -1;
    for (var c = 1; c < foodRows[r].length; c++) {
      var cellName = String(foodRows[r][c] || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (cellName === targetName) {
        if (seen === dupOrdinal) {
          memberCol = c;
          break;
        }
        seen++;
      }
    }

    if (memberCol === -1) break;

    for (var dr = 1; dr <= 6 && r + dr < foodRows.length; dr++) {
      var label = String(foodRows[r + dr][0] || '').trim().toLowerCase().replace(/\s+/g, '');
      if (label === 'break' + bn) {
        var targetCell = foodSheet.getRange(r + dr + 1, memberCol + 1);
        var val = String(targetCell.getValue() || '').trim();
        if (val !== '') {
          targetCell.setValue('');
          ui.alert('Cleared Break ' + bn + ' meal for ' + pid + '. The app will pick this up within ~8 seconds once idle.');
        } else {
          ui.alert('Break ' + bn + ' meal for ' + pid + ' was already empty.');
        }
        return;
      }
    }
  }

  ui.alert('Could not locate Break ' + bn + ' cell for ' + pid + ' in Food Status.');
}

function findColAlias(headers, aliases) {
  for (var i = 0; i < aliases.length; i++) {
    var idx = headers.indexOf(aliases[i]);
    if (idx !== -1) return idx;
  }
  return -1;
}
