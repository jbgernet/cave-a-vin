/**
 * Cave à vin : petit serveur gratuit qui relie la webapp (GitHub Pages) au Google Sheet.
 * À coller dans le Google Sheet : Extensions › Apps Script. Voir le README pour la mise en route.
 *
 * Réglage obligatoire (Paramètres du projet › Propriétés du script) :
 *   ACCESS_CODE = un code secret de ton choix, que tu taperas une fois par appareil dans l'app.
 */
const TAB = 'Inventaire';
const NCOL = 21; // colonnes A à U

function doGet() {
  return out({ ok: true, data: 'Cave à vin : le script est en ligne.' });
}

function doPost(e) {
  let res;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const code = PropertiesService.getScriptProperties().getProperty('ACCESS_CODE');
    if (!code) throw new Error('setup');
    if (String(req.token || '') !== code) throw new Error('auth');
    res = { ok: true, data: route(req) };
  } catch (err) {
    res = { ok: false, error: String((err && err.message) || err) };
  }
  return out(res);
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function sheet() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TAB);
  if (!sh) throw new Error('onglet ' + TAB + ' introuvable');
  return sh;
}

function route(req) {
  switch (req.action) {
    case 'ping':
      return 'ok';
    case 'list': {
      const sh = sheet(), n = sh.getLastRow();
      return n < 1 ? [] : sh.getRange(1, 1, n, NCOL).getDisplayValues();
    }
    case 'update':
      return locked(function () {
        const row = check(req.row, req.expect);
        sheet().getRange(row, 1, 1, NCOL).setValues([pad(req.values)]);
        return true;
      });
    case 'qty':
      return locked(function () {
        const row = check(req.row, req.expect);
        const n = Math.max(0, parseInt(req.qty, 10) || 0);
        sheet().getRange(row, 11).setValue(n);
        return true;
      });
    case 'append':
      return locked(function () {
        sheet().appendRow(pad(req.values));
        return true;
      });
  }
  throw new Error('action inconnue');
}

// Vérifie que la ligne contient toujours le même vin (domaine, cuvée, millésime) avant d'écrire.
function check(row, expect) {
  row = parseInt(row, 10);
  if (!(row >= 2)) throw new Error('ligne invalide');
  const a = sheet().getRange(row, 1, 1, NCOL).getDisplayValues()[0];
  expect = expect || [];
  if (a[1] !== String(expect[0] || '') || a[2] !== String(expect[1] || '') || a[7] !== String(expect[2] || '')) {
    throw new Error('moved');
  }
  return row;
}

function pad(values) {
  if (!Array.isArray(values)) throw new Error('valeurs invalides');
  const v = values.slice(0, NCOL).map(function (x) { return x === null || x === undefined ? '' : x; });
  while (v.length < NCOL) v.push('');
  return v;
}

function locked(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}
