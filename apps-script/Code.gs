/**
 * Cave à vin : petit serveur gratuit qui relie la webapp (GitHub Pages) au Google Sheet.
 * À coller dans le Google Sheet : Extensions › Apps Script. Voir le README pour la mise en route.
 *
 * Réglage obligatoire : un code d'accès de ton choix, que tu taperas une fois par appareil dans l'app.
 * Dans le Google Sheet, menu « Cave à vin » › « Choisir mon code d'accès ».
 * Il est gardé dans la propriété de script ACCESS_CODE, jamais dans le Sheet.
 */
const TAB = 'Inventaire';
const NCOL = 21; // colonnes A à U
const LISTES = 'Listes'; // lieux de la cave en A2:A20
const CODE_MIN = 8;
// Carnets : un onglet chacun, créé au premier ajout. Mêmes colonnes que CARNETS dans app.js.
const VIN = ['Cuvée', 'Appellation', 'Région', 'Pays', 'Couleur', 'Millésime', 'Cépages'];
const CARNETS = {
  ailleurs: { tab: 'Ailleurs', cols: ['Domaine ou nom du vin'].concat(VIN, ['Bu le', 'Où', 'Lieu, avec qui', 'Note (/20)', 'Dégustation', 'Ajouté le']) },
  envies: { tab: 'Envies', cols: ['Le vin'].concat(VIN, ['D\'où vient l\'idée', 'Par qui, ou où', 'Pourquoi', 'Prix (€)', 'Lien', 'Ajouté le']) }
};

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Cave à vin')
    .addItem('Choisir mon code d\'accès', 'choisirCode')
    .addToUi();
}

function choisirCode() {
  const ui = SpreadsheetApp.getUi();
  const rep = ui.prompt('Code d\'accès', 'Choisis un code d\'au moins ' + CODE_MIN + ' caractères. Une phrase longue, c\'est bien. Il remplace l\'ancien.', ui.ButtonSet.OK_CANCEL);
  if (rep.getSelectedButton() !== ui.Button.OK) return;
  const code = rep.getResponseText().trim();
  if (code.length < CODE_MIN) { ui.alert('Code trop court : il faut au moins ' + CODE_MIN + ' caractères. Rien n\'a été changé.'); return; }
  PropertiesService.getScriptProperties().setProperty('ACCESS_CODE', code);
  ui.alert('Code enregistré. Tu le taperas une fois sur chaque appareil, dans les Réglages de l\'app.');
}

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
    case 'info': {
      const ss = SpreadsheetApp.getActiveSpreadsheet(), li = ss.getSheetByName(LISTES);
      const lieux = li ? li.getRange('A2:A20').getDisplayValues().map(function (r) { return r[0].trim(); }).filter(String) : [];
      return { nom: ss.getName(), sheet: ss.getUrl(), lieux: lieux };
    }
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
    case 'carnet.list': {
      const c = carnet(req.liste), sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(c.tab), n = sh ? sh.getLastRow() : 0;
      return n < 1 ? [] : sh.getRange(1, 1, n, c.cols.length).getDisplayValues();
    }
    case 'carnet.append':
      return locked(function () {
        const c = carnet(req.liste);
        ongletCarnet(c).appendRow(pad(req.values, c.cols.length));
        return true;
      });
    case 'carnet.update':
      return locked(function () {
        const c = carnet(req.liste), sh = ongletCarnet(c), row = parseInt(req.row, 10), n = c.cols.length, e = req.expect || [];
        if (!(row >= 2)) throw new Error('ligne invalide');
        const a = sh.getRange(row, 1, 1, n).getDisplayValues()[0];
        if (a[0] !== String(e[0] || '') || a[1] !== String(e[1] || '') || a[6] !== String(e[2] || '')) throw new Error('moved');
        sh.getRange(row, 1, 1, n).setValues([pad(req.values, n)]);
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

function carnet(liste) {
  if (!Object.prototype.hasOwnProperty.call(CARNETS, String(liste))) throw new Error('liste inconnue');
  return CARNETS[liste];
}

function ongletCarnet(c) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(c.tab);
  if (!sh) {
    sh = ss.insertSheet(c.tab, ss.getNumSheets());
    sh.appendRow(c.cols);
    sh.getRange(1, 1, 1, c.cols.length).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function pad(values, n) {
  n = n || NCOL;
  if (!Array.isArray(values)) throw new Error('valeurs invalides');
  const v = values.slice(0, n).map(function (x) { return x === null || x === undefined ? '' : x; });
  while (v.length < n) v.push('');
  return v;
}

function locked(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}
