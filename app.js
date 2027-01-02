(() => {
"use strict";
// ————— Réglages fixes —————
const SHEET = "1D6mW1CSDUrdn4PFWr2g_Jg6I2RUNyFAFF_pIE_MoKmc", TAB = "Inventaire";
// Cave d'origine : celle de config.js et de la version Claude. Les autres caves décrivent
// elles-mêmes leurs lieux et leur Sheet, via l'action « info » de leur script.
const ORIGINE = { lieux: ["Bruxelles", "Strasbourg", "Hoenheim"], sheet: "https://docs.google.com/spreadsheets/d/" + SHEET + "/edit", nom: "Cave à vin – Inventaire", claude: "https://claude.ai/artifact/4RB47yuKNPi8zfMM2yCD9Q" };
const NEUTRE = { lieux: [], sheet: "", nom: "", claude: "" };
let cave = NEUTRE;
const COULEURS = { "Rouge": "--rouge", "Blanc": "--blanc", "Rosé": "--rose", "Effervescent": "--eff", "Liquoreux": "--liq", "Orange": "--orange" };
const FORMATS = ["Bouteille 75 cl", "Demi 37,5 cl", "Magnum 150 cl", "Clavelin 62 cl", "Jéroboam 300 cl", "Litre 100 cl"];
const F = [["lieu","Lieu"],["domaine","Domaine / Producteur"],["cuvee","Cuvée"],["appellation","Appellation"],["region","Région"],["pays","Pays"],["couleur","Couleur"],["millesime","Millésime"],["cepages","Cépages"],["format","Format"],["quantite","Quantité"],["debut","Boire à partir de"],["fin","Boire avant"],["prix","Prix d'achat (€)"],["notes","Notes"],["ajoute","Ajouté le"],["source","Source"],["accords","Accords mets-vins"],["note","Note (/20)"],["degust","Dégustation"],["bu","Bu le"]];
const K = F.map(f => f[0]);
const VIDE = K.map(() => ""); // supprimer = vider la ligne du Sheet : les autres gardent leur numéro, et « list » l'ignore
const HIDDEN = ["ajoute", "source", "debut", "fin", "accords"]; // gardés dans le Sheet, plus affichés

// ————— Carnets : vins bus ailleurs, envies —————
// Chaque carnet a son onglet dans le Sheet (ou sa liste sur le serveur). Mêmes colonnes dans Code.gs.
// Vin, cuvée et millésime sont aux mêmes places (0, 1, 6) : ils identifient la ligne avant d'écrire.
const VIN = [["cuvee","Cuvée"],["appellation","Appellation"],["region","Région"],["pays","Pays"],["couleur","Couleur"],["millesime","Millésime"],["cepages","Cépages"]];
const CARNETS = {
  ailleurs: {
    tab: "Ailleurs", F: [["domaine","Domaine ou nom du vin"], ...VIN, ["bu","Bu le"],["ou","Où"],["qui","Lieu, avec qui"],["note","Note (/20)"],["degust","Dégustation"],["ajoute","Ajouté le"]],
    form: ["domaine", "appellation", "millesime", "couleur", "bu", "ou", "qui", "note", "degust"], plus: ["cuvee", "region", "pays", "cepages"],
    choix: ["ou", ["Restaurant", "Chez des amis", "Bar à vin", "Autre"]],
    bouton: "Noter un vin bu", titre: "Vin bu ailleurs", ajoute: "Dégustation notée.",
    vide: "Aucun vin bu ailleurs pour l'instant. Note ici ceux du restaurant ou de chez des amis.", rien: "Aucune dégustation ne correspond.",
  },
  envies: {
    tab: "Envies", F: [["domaine","Le vin"], ...VIN, ["origine","D'où vient l'idée"],["qui","Par qui, ou où"],["pourquoi","Pourquoi"],["prix","Prix (€)"],["lien","Lien"],["ajoute","Ajouté le"]],
    form: ["domaine", "origine", "qui", "pourquoi"], plus: ["cuvee", "appellation", "millesime", "couleur", "region", "pays", "cepages", "prix", "lien"],
    choix: ["origine", ["Conseillé", "Vu", "Goûté"]],
    bouton: "Noter une envie", titre: "Noter une envie", ajoute: "Envie notée.",
    vide: "Aucune envie pour l'instant. Note ici les bouteilles dont on te parle ou que tu vois passer.", rien: "Aucune envie ne correspond.",
  },
};
for (const c of Object.values(CARNETS)) { c.K = c.F.map(f => f[0]); c.VIDE = c.K.map(() => ""); c.rows = []; c.err = ""; }

// ————— Outils —————
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const col = c => `var(${COULEURS[c] || "--nc"})`;
const num = v => { const n = parseFloat(String(v ?? "").replace(/\s/g, "").replace(/[^\d,.-]/g, "").replace(",", ".")); return isNaN(n) ? null : n; };
const qty = r => { const n = parseInt(r.quantite, 10); return isNaN(n) ? 0 : n; };
const today = () => { const d = new Date(); return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear(); };
const norm = t => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/œ/g, "oe");
const plural = (n, w) => n + " " + w + (n > 1 ? "s" : "");
let toastT = null;
function toast(t, err) {
  const el = $("toast"); clearTimeout(toastT);
  if (!t) { el.hidden = true; return; }
  el.textContent = t; el.className = "toast" + (err ? " err" : ""); el.hidden = false;
  // En « popover », le message passe devant une fiche ouverte.
  if (el.showPopover) { el.popover = "manual"; if (el.matches(":popover-open")) el.hidePopover(); el.showPopover(); }
  if (!err) toastT = setTimeout(() => el.hidden = true, 4500);
}

// ————— Accès aux données : trois « moteurs » —————
// 1) Dans Claude (artifact) : connecteur Google Sheets + IA de Claude.
// 2) Sur GitHub Pages : script Google Apps Script attaché au Sheet (gratuit), sans IA.
// 3) Sur GitHub Pages, cave partagée : serveur du dossier « serveur », sans Google Sheet ni IA.
//    C'est la forme du code (CAVE-XXXX-…) qui choisit entre 2 et 3.
const Moved = { code: "moved" };
// Onglet du Sheet, en-tête compris : la ligne i du tableau est la ligne i + 1 du Sheet.
const lignes = v => v.slice(1).map((vals, i) => ({ id: i + 2, vals }));
function claudeBackend(mcp, sample) {
  const GS = "Google Sheets";
  const vals = p => p?.values ?? p?.content?.values ?? p?.result?.values ?? [];
  const get = async range => vals((await mcp.callTool(GS, "get_values", { spreadsheetId: SHEET, range }, { cache: false })).payload);
  const guard = async (row, expect) => {
    const a = (await get(`${TAB}!A${row}:U${row}`))[0] || [];
    if ((a[1] ?? "") !== expect[0] || (a[2] ?? "") !== expect[1] || String(a[7] ?? "") !== String(expect[2])) throw Moved;
  };
  const gardeCarnet = async (c, row, expect) => {
    const a = (await get(`${c.tab}!A${row}:N${row}`))[0] || [];
    if ((a[0] ?? "") !== expect[0] || (a[1] ?? "") !== expect[1] || String(a[6] ?? "") !== String(expect[2])) throw Moved;
  };
  return {
    carnet: async k => lignes(await get(CARNETS[k].tab + "!A:N")),
    async carnetAppend(k, values) { await mcp.callTool(GS, "append_values", { spreadsheetId: SHEET, range: CARNETS[k].tab + "!A1", values: [values] }); },
    async carnetUpdate(k, row, values, expect) { const c = CARNETS[k]; await gardeCarnet(c, row, expect); await mcp.callTool(GS, "update_values", { spreadsheetId: SHEET, range: `${c.tab}!A${row}:N${row}`, values: [values] }); },
    carnetRemove(k, row, expect) { return this.carnetUpdate(k, row, CARNETS[k].VIDE, expect); },
    kind: "claude", ai: !!sample, aiImages: !!sample,
    list: () => get(TAB + "!A1:U3000"),
    async update(row, values, expect) { await guard(row, expect); await mcp.callTool(GS, "update_values", { spreadsheetId: SHEET, range: `${TAB}!A${row}:U${row}`, values: [values] }); },
    async qty(row, n, expect) { await guard(row, expect); await mcp.callTool(GS, "update_values", { spreadsheetId: SHEET, range: `${TAB}!K${row}`, values: [[n]] }); },
    async append(values) { await mcp.callTool(GS, "append_values", { spreadsheetId: SHEET, range: TAB + "!A1", values: [values] }); },
    remove(row, expect) { return this.update(row, VIDE, expect); },
    readLabels: (prompt, imgs) => sample.json(prompt, { images: imgs }),
  };
}
const scriptUrl = () => localStorage.getItem("cave.url") || window.CAVE_CONFIG?.apiUrl || "";
const codeActuel = () => localStorage.getItem("cave.code") || "";
const codePartage = c => /^CAVE[2-9A-HJKMNP-Z]{16}$/.test(String(c).toUpperCase().replace(/[^A-Z0-9]/g, ""));
const partagee = () => codePartage(codeActuel());
const estOrigine = () => !partagee() && scriptUrl() === (window.CAVE_CONFIG?.apiUrl || "");
const caveId = () => partagee() ? codeActuel() : scriptUrl();
async function appeler(url, action, payload) {
  let r;
  try { r = await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action, token: codeActuel(), ...payload }) }); }
  catch (e) { throw { code: "network" }; }
  let j; try { j = await r.json(); } catch (e) { throw { code: "network" }; }
  if (!j.ok) throw { code: j.error === "auth" ? "auth" : j.error === "moved" ? "moved" : j.error === "setup" ? "nocode" : "server", message: j.error };
  return j.data;
}
function serveurBackend() {
  const call = async (action, payload = {}) => {
    const url = window.CAVE_CONFIG?.serverUrl;
    if (!url) throw { code: "horsligne" };
    return appeler(url, action, payload);
  };
  // Dernière version connue de chaque vin : le serveur refuse d'écrire si elle a changé ailleurs.
  let ids = [], versions = new Map(), vCarnets = new Map();
  const texte = v => v.map(x => typeof x === "number" ? String(x).replace(".", ",") : x);
  const ecrire = async (action, id, payload, vs = versions) => {
    const v = await call(action, { id, version: vs.get(id) ?? 0, ...payload });
    vs.set(id, v.version);
  };
  return {
    kind: "serveur", ai: false, aiImages: false, call,
    async list() {
      const l = await call("list");
      ids = l.map(x => x.id); versions = new Map(l.map(x => [x.id, x.version]));
      return [F.map(f => f[1]), ...l.map(x => x.valeurs)];
    },
    rowId: i => ids[i],
    info: () => call("info"),
    update: (id, values) => ecrire("update", id, { values: texte(values) }),
    qty: (id, n) => ecrire("qty", id, { qty: n }),
    append: values => call("append", { values: texte(values) }),
    remove: id => ecrire("delete", id),
    regler: (nom, lieux) => call("cave", { nom, lieux }),
    async carnet(liste) {
      const l = await call("carnet.list", { liste });
      l.forEach(x => vCarnets.set(x.id, x.version));
      return l.map(x => ({ id: x.id, vals: x.valeurs }));
    },
    carnetAppend: (liste, values) => call("carnet.append", { liste, values: texte(values) }),
    carnetUpdate: (liste, id, values) => ecrire("carnet.update", id, { liste, values: texte(values) }, vCarnets),
    carnetRemove: (liste, id) => ecrire("carnet.delete", id, { liste }, vCarnets),
  };
}
function scriptBackend() {
  const call = async (action, payload = {}) => {
    if (!scriptUrl() || !codeActuel()) throw { code: "setup" };
    return appeler(scriptUrl(), action, payload);
  };
  return {
    kind: "script", ai: false, aiImages: false, call,
    list: () => call("list"),
    info: () => call("info"),
    update: (row, values, expect) => call("update", { row, values, expect }),
    qty: (row, n, expect) => call("qty", { row, qty: n, expect }),
    append: values => call("append", { values }),
    remove: (row, expect) => call("update", { row, values: VIDE, expect }),
    // Actions à part : un ancien script les refuse, au lieu d'écrire dans l'inventaire.
    carnet: async k => lignes(await call("carnet.list", { liste: k })),
    carnetAppend: (k, values) => call("carnet.append", { liste: k, values }),
    carnetUpdate: (k, row, values, expect) => call("carnet.update", { liste: k, row, values, expect }),
    carnetRemove: (k, row, expect) => call("carnet.update", { liste: k, row, values: CARNETS[k].VIDE, expect }),
  };
}
function demoBackend(data) {
  const v = data.map(r => r.slice()), carnets = { ailleurs: [[]], envies: [[]] };
  return {
    kind: "demo", ai: false, aiImages: false,
    list: async () => v,
    update: async (row, values) => { v[row - 1] = values.map(String); },
    qty: async (row, n) => { v[row - 1][10] = String(n); },
    append: async values => { v.push(values.map(String)); },
    remove: async row => { v[row - 1] = VIDE; },
    carnet: async k => lignes(carnets[k]),
    carnetAppend: async (k, values) => { carnets[k].push(values.map(String)); },
    carnetUpdate: async (k, row, values) => { carnets[k][row - 1] = values.map(String); },
    carnetRemove: async (k, row) => { carnets[k][row - 1] = CARNETS[k].VIDE; },
  };
}

function errText(e) {
  if (e?.code === "server" && e.message === "action inconnue") return partagee() ? "Cette section n'est pas encore en ligne sur le serveur." : "Cette section demande la nouvelle version du script : dans le Google Sheet, Extensions, Apps Script, colle le nouveau code puis déploie une nouvelle version.";
  if (partagee()) switch (e?.code) {
    case "horsligne": return "Le serveur des caves partagées n'est pas encore en ligne.";
    case "auth": return "Ce code n'ouvre aucune cave. Vérifie-le, ou demande-m'en un nouveau.";
    case "network": return "Le serveur ne répond pas. Vérifie ta connexion, puis réessaie.";
    case "server": return e.message === "interne" ? "Le serveur a un problème. Réessaie plus tard, et préviens-moi si ça dure." : "Refusé par le serveur : " + e.message + ".";
  }
  switch (e?.code) {
    case "setup": return "Indique ton code d'accès dans les Réglages.";
    case "auth": return "Code d'accès refusé. Vérifie-le dans les Réglages.";
    case "nocode": return "Ce script n'a pas encore de code d'accès. Dans le Google Sheet : menu Cave à vin, Choisir mon code d'accès.";
    case "network": return "Le script Google ne répond pas. Vérifie ta connexion ou l'adresse du script.";
    case "server": return "Le script Google a renvoyé une erreur : " + (e.message || "");
    case "server_not_connected": return "Le connecteur Google Sheets n'est pas ajouté : ajoute-le dans claude.ai, Paramètres, Connecteurs.";
    case "needs_reauth": return "Reconnecte Google Sheets dans claude.ai, Paramètres, Connecteurs.";
    case "not_in_manifest": case "approval_required": return "Cette page a besoin de ton accord pour lire le Google Sheet. Recharge-la et accepte.";
    case "tool_error": return "Google Sheets a refusé l'opération : " + (e.message || "");
  }
  return "Google Sheets ne répond pas pour l'instant. Réessaie dans un moment.";
}

// ————— État —————
let api = null, rows = [], view = "cave", tasting = null, editing = null, mode = "hand", imgs = [];
// fiche : carnet de la fiche ouverte, ou "" pour la cave. achat : envie à retirer une fois le vin ajouté à la cave.
let fiche = "", achat = null;
const schema = () => CARNETS[fiche] || { F, K };
const filt = { lieu: "", region: "" };

// Lieux affichés : ceux de la cave, puis ceux qui n'apparaissent que sur des bouteilles.
function lieux() {
  return [...new Set([...cave.lieux, ...rows.filter(r => r.lieu && qty(r) > 0).map(r => r.lieu)])];
}
function setCave(c) {
  cave = c;
  if (filt.lieu && !lieux().includes(filt.lieu)) filt.lieu = "";
  $("srcName").textContent = !c.nom ? "" : partagee() ? `Cave « ${c.nom} »` : `Données : Google Sheet « ${c.nom} »`;
  $("sheetLink").hidden = !c.sheet;
  if (c.sheet) $("sheetLink").href = c.sheet;
  boutons();
}
function boutons() {
  const c = CARNETS[view];
  // L'ajout par photo passe par la version Claude, propre à la cave d'origine.
  $("addPhoto").hidden = !!api && !api.aiImages && !cave.claude;
  $("addPhoto").className = "btn " + (c ? "ghost" : "ink");
  $("addPhoto").textContent = c ? "Par photo" : "Ajouter par photo";
  $("addHand").className = "btn " + (c ? "ink first" : $("addPhoto").hidden ? "ink" : "ghost");
  $("addHand").textContent = c ? c.bouton : $("addPhoto").hidden ? "Ajouter un vin" : "À la main";
}
// Autre cave : son script ou le serveur donne ses lieux, et le lien de son Sheet s'il y en a un.
// La dernière réponse est gardée sur l'appareil pour un affichage immédiat.
function savedInfo() {
  try { const o = JSON.parse(localStorage.getItem("cave.info")); return o && o.url === caveId() ? o.cave : null; } catch (_) { return null; }
}
async function loadInfo() {
  if (!api.info || estOrigine()) return;
  const url = caveId();
  let i; try { i = await api.info(); } catch (_) { return; } // l'erreur utile vient de « list »
  if (url !== caveId()) return; // la cave a changé pendant la réponse
  const c = { ...NEUTRE, lieux: (Array.isArray(i?.lieux) ? i.lieux : []).map(String), nom: String(i?.nom || ""), sheet: /^https:\/\/docs\.google\.com\//.test(i?.sheet) ? i.sheet : "" };
  localStorage.setItem("cave.info", JSON.stringify({ url, cave: c }));
  setCave(c);
}
async function load() {
  const a = api;
  try {
    const [v] = await Promise.all([a.list(), loadInfo(), ...Object.keys(CARNETS).map(k => loadCarnet(a, k))]);
    if (a !== api) return; // la cave a changé pendant la réponse
    rows = v.slice(1).map((a, i) => { const o = { _row: api.rowId ? api.rowId(i) : i + 2 }; K.forEach((k, j) => o[k] = a[j] ?? ""); return o; }).filter(o => o.domaine || o.cuvee || o.appellation);
    toast(""); render();
  } catch (e) { if (a === api) { toast(errText(e), true); render(); } }
}
// Un carnet illisible n'empêche pas d'ouvrir la cave : son erreur s'affiche dans son onglet.
async function loadCarnet(a, k) {
  const c = CARNETS[k];
  let l = null, err = "";
  try { l = await a.carnet(k); } catch (e) { err = errText(e); }
  if (a !== api) return;
  c.err = err;
  if (l) c.rows = l.map(x => { const o = { _row: x.id }; c.K.forEach((n, j) => o[n] = String(x.vals[j] ?? "")); return o; }).filter(o => o.domaine || o.cuvee || o.appellation);
}
const expectOf = r => [r.domaine, r.cuvee, String(r.millesime)];
async function guarded(fn) {
  try { await fn(); return true; }
  catch (e) {
    if (e?.code === "moved") {
      await load();
      // La dégustation en cours repart de la quantité à jour.
      if (tasting) tasting = rows.find(r => r._row === tasting._row && String(expectOf(r)) === String(expectOf(tasting))) || tasting;
      toast("La cave a changé entre-temps, sans doute sur un autre appareil. Elle est à jour : réessaie.", true);
    }
    else toast(errText(e), true);
    return false;
  }
}

// ————— Rendu —————
// Un vin goûté est dans les Archives, même s'il en reste en cave.
const goute = r => qty(r) === 0 || [r.note, r.degust, r.bu].some(v => String(v).trim());
const dateKey = s => { const m = String(s).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? +m[3] * 10000 + +m[2] * 100 + +m[1] : 0; };
const sousTitre = r => [r.cuvee, r.appellation, norm(r.appellation).includes(norm(r.region)) ? "" : r.region];
const lienSur = s => { const t = String(s || "").trim(); if (!t) return ""; try { const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(t) ? t : "https://" + t); return /^https?:$/.test(u.protocol) ? u.href : ""; } catch (_) { return ""; } };
function renderCarnet(k) {
  const c = CARNETS[k], q = norm($("q").value.trim()), fc = $("fcol").value, date = k === "ailleurs" ? "bu" : "ajoute";
  const list = c.rows.filter(r => (!fc || r.couleur === fc) && (!q || c.K.some(n => norm(r[n]).includes(q))));
  list.sort((a, b) => dateKey(b[date]) - dateKey(a[date]) || b._row - a._row); // le plus récent d'abord
  $("active").innerHTML = "";
  $("none").hidden = list.length > 0 && !c.err;
  $("none").textContent = !api ? "" : c.err || (c.rows.length ? c.rien : c.vide);
  const souhaite = new Set(CARNETS.envies.rows.map(r => norm(expectOf(r).join("|"))));
  $("rows").innerHTML = list.map(r => {
    const b = (act, t, cls = "ghost") => `<button type="button" class="btn ${cls}" data-act="${act}" data-r="${r._row}">${t}</button>`;
    const le = r[date] ? `le ${esc(r[date])}` : "";
    let droite = "", source, texte, actions, lien = "";
    if (k === "ailleurs") {
      droite = r.note ? `<span class="score">${esc(r.note)}<small>/20</small></span>` : "";
      source = `<b>${esc(r.ou)}</b>${r.qui ? (r.ou ? " · " : "") + esc(r.qui) : ""}`; texte = r.degust;
      actions = souhaite.has(norm(expectOf(r).join("|"))) ? `<span class="loc">Dans tes envies</span>` : b("envie", "Ajouter aux envies", "ink");
    } else {
      droite = r.prix ? `<span class="loc">${esc(r.prix)} €</span>` : "";
      source = `<b>${esc(r.origine)}${r.qui && r.origine === "Conseillé" ? " par" : ""}</b>${r.qui ? (r.origine === "Conseillé" ? " " : r.origine ? " · " : "") + esc(r.qui) : ""}`; texte = r.pourquoi;
      actions = b("achete", "Acheté", "ink") + b("goute", "Goûté");
      const u = lienSur(r.lien); if (u) lien = `<div class="src"><a href="${esc(u)}" target="_blank" rel="noopener">Voir le lien</a></div>`;
    }
    return `<div class="wine it"><div class="top"><div class="w" data-act="modifier" data-r="${r._row}" title="Ouvrir la fiche"><b><i class="dot" style="--c:${col(r.couleur)}"></i>${esc(r.domaine || r.appellation || r.cuvee)}</b><small>${esc([...sousTitre(r), r.millesime].filter(Boolean).join(" · "))}</small></div>${droite}</div>
      <div class="src">${[source === "<b></b>" ? "" : source, le].filter(Boolean).join(", ")}</div>${texte ? `<div class="cmt">${esc(texte)}</div>` : ""}${lien}
      <div class="ra">${actions}${b("modifier", "Modifier")}</div></div>`;
  }).join("");
}
function render() {
  const carnet = CARNETS[view];
  for (const [id, v] of [["tCave", "cave"], ["tArch", "arch"], ["tAil", "ailleurs"], ["tEnv", "envies"]]) $(id).setAttribute("aria-pressed", view === v);
  $("nAil").textContent = CARNETS.ailleurs.rows.length || ""; $("nEnv").textContent = CARNETS.envies.rows.length || "";
  // Lieux et carte décrivent le stock : ils accompagnent seulement « En cave ».
  $("secLieux").hidden = $("secCarte").hidden = view !== "cave";
  boutons();
  const live = rows.filter(r => qty(r) > 0), arch = view === "arch";
  const tot = live.reduce((s, r) => s + qty(r), 0);
  $("sum").innerHTML = api ? `${plural(tot, "bouteille")} · ${plural(live.length, "référence")}${cave.sheet ? ` · <a href="${esc(cave.sheet)}" target="_blank" rel="noopener">Google Sheet</a>` : ""}` : "";
  $("nCave").textContent = live.length || "";
  $("nArch").textContent = rows.filter(goute).length || "";

  const ls = lieux();
  $("places").dataset.n = ls.length > 4 ? "x" : ls.length;
  $("places").innerHTML = ls.map(l => {
    const rs = live.filter(r => r.lieu === l), n = rs.reduce((s, r) => s + qty(r), 0);
    const by = {}; rs.forEach(r => by[r.couleur] = (by[r.couleur] || 0) + qty(r));
    const bar = Object.keys(COULEURS).concat([""]).filter(c => by[c]).map(c => `<i style="--c:${col(c)};flex:${by[c]}"></i>`).join("");
    return `<button type="button" class="place" data-l="${esc(l)}" aria-pressed="${filt.lieu === l}">
      <p class="label">${esc(l)}</p>
      <span class="n">${n}<small>${n > 1 ? "bouteilles" : "bouteille"}</small></span>
      ${n ? `<span class="bar">${bar}</span>` : `<span class="empty">Vide pour l'instant</span>`}</button>`;
  }).join("");
  const used = Object.keys(COULEURS).filter(c => live.some(r => r.couleur === c));
  $("legend").innerHTML = (used.length ? used : Object.keys(COULEURS)).map(c => `<span><i style="--c:${col(c)}"></i>${esc(c)}</span>`).join("");

  drawMap(live);

  const q = norm($("q").value.trim()), fc = $("fcol").value, s = $("sort").value;
  $("sort").hidden = view !== "cave";
  if (carnet) { renderCarnet(view); return; }
  const chips = [];
  if (filt.lieu) chips.push(`<button type="button" data-clear="lieu">${esc(filt.lieu)} ×</button>`);
  if (filt.region) chips.push(`<button type="button" data-clear="region">${esc(regName(filt.region))} ×</button>`);
  $("active").innerHTML = chips.length ? "Filtres : " + chips.join("") : "";

  let list = rows.filter(r => (arch ? goute(r) : qty(r) > 0) && (!filt.lieu || r.lieu === filt.lieu) && inRegion(r) && (!fc || r.couleur === fc) && (!q || K.some(k => norm(r[k]).includes(q))));
  const dkey = r => -dateKey(r.bu);
  const key = arch ? dkey : { dom: r => norm(r.domaine), yold: r => num(r.millesime) || 99999, ynew: r => -(num(r.millesime) || -99999), app: r => norm(r.appellation) }[s];
  list.sort((a, b) => {
    const x = key(a), y = key(b); return x < y ? -1 : x > y ? 1 : 0;
  });

  $("none").hidden = list.length > 0;
  $("none").textContent = !api ? "" : arch ? rows.some(goute) ? "Aucune dégustation ne correspond." : "Aucune bouteille bue pour l'instant." : "Aucune bouteille ne correspond.";
  const name = r => `<div class="w" data-e="${r._row}" title="Ouvrir la fiche"><b><i class="dot" style="--c:${col(r.couleur)}"></i>${esc(r.domaine || r.appellation)}</b><small>${esc(sousTitre(r).filter(Boolean).join(" · "))}</small>`
    + (!arch && r.note ? `<div class="x2"><em>dernière note ${esc(r.note)}/20</em></div>` : "")
    + (!arch && r.degust ? `<div class="cmt">${esc(r.degust)}</div>` : "")
    + (arch && qty(r) > 0 ? `<div class="x2"><em>encore ${plural(qty(r), "bouteille")} en cave</em></div>` : "")
    + `</div>`;
  const head = arch
    ? `<div class="wine arch hd"><span>Vin</span><span>Année</span><span>Lieu</span><span>Bue le</span><span>Note</span><span>Dégustation</span><span></span></div>`
    : `<div class="wine hd"><span>Vin</span><span>Année</span><span>Lieu</span><span>Quantité</span><span></span></div>`;
  $("rows").innerHTML = (list.length ? head : "") + list.map(r => {
    const yr = `<span class="yr" data-loc="${esc(r.lieu)}">${esc(r.millesime || "NM")}</span><span class="loc">${esc(r.lieu)}</span>`;
    if (arch) return `<div class="wine arch">${name(r)}${yr}<span class="when loc">${esc(r.bu)}</span><span class="score">${r.note ? esc(r.note) + "<small>/20</small>" : ""}</span><span class="cmt">${esc(r.degust)}</span>
      <span class="ra"><button type="button" class="btn ghost" data-e="${r._row}">Modifier</button>${qty(r) ? "" : `<button type="button" class="btn ghost" data-q="1" data-r="${r._row}">Remettre en cave</button>`}</span></div>`;
    return `<div class="wine">${name(r)}${yr}
      <span><span class="qty"><button type="button" data-q="-1" data-r="${r._row}" aria-label="Retirer une bouteille sans la noter">−</button><output>${qty(r)}</output><button type="button" data-q="1" data-r="${r._row}" aria-label="Ajouter une bouteille">+</button></span></span>
      <span class="ra"><button type="button" class="btn ink" data-b="${r._row}">Bu</button><button type="button" class="btn ghost" data-e="${r._row}">Modifier</button></span></div>`;
  }).join("");
}

// ————— Carte —————
const FR_PATH = "M315.5,147.5L311.9,147.9L312.2,149.3L310.8,150.0L309.2,152.7L312.5,152.2L313.8,153.2L313.4,153.8L310.8,155.2L311.1,156.8L305.8,161.7L304.6,163.2L304.8,164.2L303.2,165.7L299.8,166.5L298.2,168.2L299.0,169.6L298.2,172.7L298.8,173.2L290.2,180.9L291.3,182.0L289.3,184.9L289.0,186.6L291.7,188.4L290.0,191.3L290.5,192.6L286.9,193.8L286.6,194.5L287.3,194.9L286.4,196.8L288.7,196.1L290.6,196.5L294.3,193.8L295.1,192.4L294.1,192.7L293.3,191.6L295.0,188.4L296.0,188.3L297.1,189.4L300.2,187.0L305.4,186.9L307.4,187.9L306.6,188.8L308.9,191.4L307.4,194.2L307.2,196.6L309.7,197.2L309.1,199.7L310.4,199.3L311.0,199.8L313.3,204.3L310.7,207.1L307.7,207.5L307.5,211.5L310.6,214.3L312.3,214.6L311.7,216.4L312.2,219.4L316.8,222.9L315.1,225.8L315.7,228.4L313.9,230.0L313.5,229.5L311.4,230.1L311.1,231.1L309.6,231.5L309.6,232.7L308.5,233.0L306.5,231.8L305.8,232.7L304.3,232.6L303.0,234.0L304.1,236.8L305.9,237.0L306.1,241.0L308.8,243.0L310.6,242.6L312.4,243.4L312.2,245.2L313.9,247.9L314.1,249.1L311.9,248.8L311.2,249.5L310.6,253.0L308.6,254.6L310.7,257.8L309.6,258.5L309.4,260.6L312.1,263.5L312.4,265.1L316.2,266.2L319.2,268.5L320.7,268.4L321.1,269.3L329.2,267.3L328.8,268.8L329.9,271.2L328.7,272.5L328.4,274.5L327.0,275.2L326.1,277.3L324.5,278.6L325.4,281.2L322.5,283.5L318.3,284.8L317.4,286.4L316.1,286.1L315.3,289.5L311.1,290.4L310.9,292.2L309.6,294.2L305.6,295.0L305.1,297.2L301.9,299.6L304.7,300.0L302.8,303.8L301.2,302.8L299.7,304.2L297.5,304.2L296.6,304.7L296.5,306.4L294.3,305.3L292.6,305.4L291.4,306.4L291.3,308.6L290.3,308.2L290.6,306.8L288.2,306.8L285.5,305.1L285.4,306.5L283.2,307.8L282.8,305.7L279.9,304.4L278.8,302.9L277.6,303.7L275.8,302.0L275.3,302.5L271.1,301.9L271.9,300.8L271.2,299.4L271.7,298.4L270.7,296.8L268.2,297.8L263.6,297.8L261.9,294.3L261.0,294.0L259.3,295.0L259.1,297.6L254.3,297.1L251.8,296.2L252.5,295.2L251.8,293.6L242.0,292.6L241.0,292.0L241.3,290.4L240.4,289.6L238.2,289.7L235.6,291.0L231.1,295.2L229.5,295.5L225.7,299.8L222.7,299.4L219.6,301.4L215.4,307.1L214.2,311.0L214.0,323.1L214.5,326.3L216.5,327.1L217.4,329.9L215.2,330.3L214.1,328.6L211.8,328.3L211.2,329.1L209.2,329.1L208.1,330.5L205.0,331.0L205.0,333.3L202.7,332.7L201.7,333.6L200.3,333.4L199.1,331.6L194.7,329.8L192.2,330.4L190.4,332.5L188.9,332.8L188.0,332.6L186.7,329.3L181.7,327.9L181.8,325.8L183.0,324.9L181.5,324.3L181.8,323.6L178.6,323.0L177.2,322.0L175.5,322.1L175.4,323.5L174.5,323.9L172.4,319.8L169.2,319.4L167.6,320.0L166.2,317.8L162.6,316.6L161.7,317.1L156.3,314.6L155.1,315.4L154.7,317.4L155.4,320.8L149.6,320.7L147.7,319.6L146.0,321.3L145.2,319.8L143.1,319.1L138.5,321.0L136.2,319.6L134.8,316.9L134.3,317.3L131.0,315.0L129.0,316.8L126.1,315.9L125.1,317.6L122.0,313.8L120.8,313.5L120.1,310.8L115.3,311.3L111.2,308.8L110.7,309.2L108.3,307.6L107.4,308.0L106.3,307.1L107.0,305.3L105.4,306.3L105.2,308.6L103.1,307.9L102.3,306.3L103.7,305.0L104.5,300.5L101.5,299.1L100.0,299.2L99.7,300.6L98.9,300.5L98.6,298.8L97.5,298.3L95.9,299.0L94.4,296.1L99.1,294.0L103.0,285.7L106.2,268.9L107.6,253.9L109.2,249.8L113.6,250.2L112.6,248.1L109.9,245.7L107.5,250.8L110.6,219.2L111.7,217.4L112.5,217.5L113.0,219.2L118.0,224.0L119.7,227.2L121.9,234.8L123.7,237.0L124.1,236.1L122.2,233.0L120.6,224.3L118.9,221.1L114.2,216.8L113.8,215.6L108.1,212.2L108.0,209.5L110.7,208.6L110.2,206.6L111.5,206.2L112.4,203.4L111.5,201.9L112.7,201.2L110.8,197.0L108.4,195.6L109.1,193.9L111.2,192.2L110.8,190.4L109.0,190.2L108.9,192.0L105.5,189.3L102.4,189.3L101.5,187.3L98.8,186.7L93.8,183.8L92.8,179.7L85.7,172.2L85.4,169.6L86.2,169.5L88.5,165.3L89.7,164.6L87.9,162.2L83.6,160.9L83.6,160.1L85.1,159.6L85.0,155.9L84.6,155.5L81.7,157.1L80.0,155.6L78.3,156.2L76.5,155.4L76.7,153.8L75.4,152.1L78.0,150.3L76.9,149.1L76.8,148.0L78.3,147.7L77.7,147.2L74.3,147.0L73.0,146.2L72.3,147.8L68.2,147.6L66.7,145.4L70.3,146.3L71.5,144.8L70.5,142.7L68.1,143.3L67.1,144.7L66.0,144.1L64.3,145.2L63.8,144.6L61.4,145.1L61.1,146.4L62.1,148.2L61.2,148.5L61.0,144.7L59.2,142.5L61.3,139.6L60.1,139.2L59.1,142.4L55.8,139.4L53.2,140.6L51.5,138.3L51.5,135.0L51.1,138.1L47.6,137.6L46.2,136.6L43.3,136.9L40.2,133.0L40.2,134.9L36.5,134.5L35.6,135.0L35.3,134.1L34.8,134.6L35.7,135.7L35.1,136.8L30.7,137.0L30.3,136.0L31.0,134.7L29.2,130.9L26.3,129.1L25.7,129.6L24.0,128.5L22.3,128.6L21.9,127.4L30.4,125.6L32.0,126.4L32.6,125.8L32.9,124.0L32.1,122.6L28.2,121.0L27.2,121.3L25.9,123.6L26.2,120.9L24.6,120.2L25.6,119.3L25.3,118.1L25.9,117.4L26.4,119.4L29.1,119.1L30.1,119.7L32.0,118.9L33.2,119.5L34.1,118.9L31.5,118.3L31.8,117.5L30.5,117.2L30.4,117.9L28.7,117.8L29.7,115.6L29.1,115.3L24.6,117.4L22.8,116.8L20.5,117.7L20.8,116.2L20.0,114.7L20.8,110.5L22.2,109.1L24.5,108.9L26.8,106.8L28.9,106.7L31.0,105.2L34.1,106.3L35.0,104.9L38.2,104.8L40.1,103.5L40.9,106.1L42.0,105.7L43.5,107.0L43.3,104.9L44.1,104.4L48.1,104.6L48.1,105.9L50.0,105.5L49.9,103.8L50.8,102.7L50.0,101.8L51.0,100.0L54.6,100.8L59.0,98.4L59.4,99.6L62.1,98.4L62.4,99.8L64.1,100.0L64.3,100.8L63.3,101.2L66.2,102.5L65.8,103.7L68.7,106.2L68.9,108.2L71.4,109.6L71.9,111.4L76.9,107.7L77.6,106.2L79.0,106.5L81.4,105.3L81.9,105.8L80.8,107.3L81.5,107.6L82.7,106.4L84.1,108.8L86.1,107.8L85.7,106.9L86.5,106.6L88.5,107.2L89.9,110.4L90.5,110.2L88.6,106.1L90.7,104.6L93.0,104.6L92.4,106.3L93.0,107.4L94.8,107.9L103.0,107.0L104.2,106.2L101.4,104.7L100.1,103.1L99.8,100.0L99.0,99.4L100.5,96.1L98.9,90.7L99.4,85.2L98.3,85.9L96.4,81.9L94.0,80.2L92.0,74.1L93.2,73.0L93.0,71.3L92.7,70.2L90.5,69.3L90.6,67.5L98.5,70.3L101.1,69.9L103.6,68.3L107.4,68.6L108.3,71.7L106.7,72.6L106.4,74.2L109.8,78.9L109.6,80.0L111.0,80.8L112.1,79.6L115.5,79.4L118.3,80.7L128.5,81.5L133.2,83.5L138.8,81.9L142.0,79.1L147.2,77.7L141.8,76.9L140.5,75.4L143.5,68.2L153.0,63.0L164.0,60.6L168.7,58.6L174.8,53.6L175.5,51.4L177.1,49.9L178.3,50.9L180.5,51.0L176.9,47.4L177.2,45.0L179.5,44.9L177.3,43.3L178.1,38.3L178.9,38.3L177.8,37.0L177.4,32.4L178.5,30.1L178.0,26.2L179.5,26.0L182.9,23.2L201.9,18.4L202.6,21.5L204.0,23.5L203.0,24.5L204.1,28.3L206.1,28.3L208.5,31.8L209.4,31.6L210.6,32.6L211.6,30.9L213.7,29.8L215.3,29.8L215.9,29.0L216.9,29.4L218.4,31.9L219.5,32.4L219.1,33.9L220.2,38.6L222.4,39.9L224.9,38.4L226.0,38.8L225.4,39.6L228.2,39.7L229.6,41.3L229.4,44.2L230.7,46.7L231.6,45.0L234.2,44.9L235.6,45.8L238.6,44.7L240.9,46.9L241.0,47.7L243.0,47.8L243.4,48.3L241.0,52.7L242.8,52.7L243.5,54.7L241.3,56.9L241.4,58.4L242.8,59.2L245.5,58.7L249.0,59.8L250.5,59.5L254.6,57.7L254.8,55.1L256.8,52.7L258.3,51.8L259.7,52.1L260.1,52.8L259.0,54.0L257.5,58.7L259.9,60.8L259.0,62.6L259.1,65.1L262.6,64.8L264.9,66.1L266.8,68.7L269.3,68.5L270.9,70.0L270.4,71.5L271.2,71.0L273.4,72.3L274.3,75.7L281.9,73.3L283.4,74.1L284.2,75.6L286.8,75.9L287.0,77.4L290.5,76.6L291.3,75.5L293.8,75.2L296.5,77.1L299.1,76.9L301.2,78.5L300.9,79.2L302.0,79.7L301.5,81.2L304.7,85.8L305.3,85.6L305.8,87.7L308.1,88.1L308.8,87.2L308.2,86.0L310.6,85.6L313.1,86.8L313.6,89.5L314.8,88.5L319.2,89.4L321.2,88.4L321.3,87.4L323.3,87.0L324.5,87.5L325.3,90.1L328.0,91.7L330.4,92.0L331.9,91.2L333.8,92.4L335.4,91.5L339.3,94.0L342.5,94.5L339.4,100.4L336.3,102.4L336.1,103.6L333.0,106.5L330.5,115.1L330.7,117.5L326.5,125.3L326.4,128.5L327.7,130.6L326.0,133.9L325.8,139.0L325.0,140.3L326.7,144.8L324.8,146.0L325.3,146.9L324.3,148.3L323.0,147.7L323.4,148.5L321.7,150.1L318.3,150.4L316.5,149.6L316.9,147.9L315.5,147.5ZM102.1,194.0L103.5,193.3L103.4,194.2L106.8,194.9L107.1,196.3L102.6,194.3L100.8,194.3L100.1,193.1L101.9,192.5L102.2,193.2L101.3,193.6L102.1,194.0ZM107.8,207.1L104.4,203.1L103.7,199.9L106.4,201.9L108.1,202.3L108.2,204.2L109.3,205.7L109.1,207.7L108.2,208.7L107.8,207.1ZM371.8,350.7L371.4,357.8L368.9,359.7L369.1,360.6L369.7,359.8L370.8,360.1L368.8,362.9L368.9,364.3L367.3,365.7L368.0,366.9L367.2,368.3L364.1,367.2L364.2,365.6L362.8,364.7L358.9,363.4L356.2,360.3L356.7,358.9L358.6,358.3L359.7,356.8L356.2,356.0L356.2,354.9L354.9,355.5L354.0,354.7L355.1,353.6L354.6,352.8L356.5,351.7L356.3,349.8L356.9,349.5L356.4,348.3L352.2,349.2L351.8,347.3L353.5,346.4L353.3,345.3L355.4,344.1L355.3,343.3L351.3,340.0L350.9,337.1L354.1,335.6L352.5,334.4L352.3,333.0L350.9,333.6L350.7,333.1L352.1,331.7L352.1,330.6L353.3,330.6L353.5,327.1L355.8,325.1L356.5,325.5L357.1,324.0L359.8,322.7L362.1,322.5L364.9,319.3L367.3,319.1L369.1,321.3L369.8,320.5L370.2,316.8L369.5,315.7L370.7,309.4L373.3,310.1L374.0,317.0L372.9,321.4L374.9,325.2L375.7,335.5L375.4,341.9L372.1,347.2L371.8,350.7Z";
const REG = { alsace:["Alsace",7.35,48.15,"r"], lorraine:["Lorraine",5.95,48.75,"l"], champagne:["Champagne",4.0,49.05,"l"], bourgogne:["Bourgogne",4.75,47.1,"l"], beaujolais:["Beaujolais",4.6,46.05,"r"], jura:["Jura",5.75,46.85,"r"], savoie:["Savoie",6.25,45.6,"r"], loire:["Loire",0.75,47.35,"l"], rhonen:["Rhône nord",4.8,45.3,"r"], rhones:["Rhône sud",4.95,44.15,"r"], ardeche:["Ardèche",4.35,44.65,"l"], provence:["Provence",6.05,43.35,"r"], languedoc:["Languedoc",3.0,43.25,"l"], roussillon:["Roussillon",2.75,42.65,"l"], bordeaux:["Bordeaux",-0.55,44.85,"l"], sudouest:["Sud-Ouest",0.6,43.9,"l"], auvergne:["Auvergne",3.15,45.75,"l"], corse:["Corse",9.1,42.2,"r"] };
const RULES = [["ardeche","ardeche"],["rhonen","condrieu|cote-rotie|cote rotie|saint-joseph|hermitage|crozes|cornas|saint-peray"],["rhones","rhone|ventoux|beaumes|gigondas|vacqueyras|chateauneuf|saint-maurice|tavel|lirac|cairanne|rasteau"],["beaujolais","beaujolais|morgon|fleurie|brouilly|julienas|chenas|chiroubles|moulin-a-vent|saint-amour|regnie"],["alsace","alsace"],["lorraine","lorraine|toul|moselle"],["champagne","champagne"],["jura","jura|arbois|macvin|chateau-chalon|etoile"],["bourgogne","bourgogne|pommard|nuits|volnay|meursault|chablis|pouilly-fuisse|pouilly-vinzelles|macon|beaune|gevrey|vosne|chambolle|santenay|rully|mercurey|givry"],["savoie","savoie|bugey"],["loire","loire|vouvray|montlouis|touraine|sancerre|chinon|bourgueil|saumur|anjou|muscadet|pouilly-fume"],["provence","provence|bandol|cassis|palette"],["roussillon","roussillon|banyuls|maury|collioure"],["languedoc","languedoc|corbieres|minervois|fitou|faugeres|saint-chinian|pic saint-loup|terrasses du larzac"],["bordeaux","bordeaux|medoc|pauillac|margaux|saint-emilion|pomerol|graves|sauternes|pessac"],["sudouest","sud-ouest|cahors|madiran|jurancon|gaillac|bergerac|irouleguy"],["auvergne","auvergne"],["corse","corse|ajaccio|patrimonio"]];
// Pays étrangers. al : mots-clés du champ Pays. nb : pastille sur la carte de France (pays voisins).
// reg : [clé, nom, longitude, latitude, mots-clés de la région ou de l'appellation]. def : point unique si aucune région ne correspond.
const PAYS = {
  it: { nm: "Italie", al: "itali|italy", nb: [8.7, 44.9], reg: [
    ["piemont", "Piémont", 8.0, 44.7, "piemont|langhe|barolo|barbaresco|roero|asti|gavi|monferrato|alba"], ["aoste", "Vallée d'Aoste", 7.4, 45.75, "aoste|aosta"],
    ["lombardie", "Lombardie", 9.9, 45.65, "lombard|franciacorta|valtellina|oltrepo"], ["trentin", "Trentin-Haut-Adige", 11.2, 46.4, "trentin|trentino|alto adige|haut-adige|sudtirol|sudtirol"],
    ["venetie", "Vénétie", 11.6, 45.55, "venet|valpolicella|soave|amarone|prosecco|bardolino"], ["frioul", "Frioul", 13.2, 46.05, "frioul|friuli|collio|carso"],
    ["ligurie", "Ligurie", 8.9, 44.3, "ligur|cinque terre"], ["emilie", "Émilie-Romagne", 11.3, 44.45, "emilie|emilia|romagn|lambrusco|rubicone"],
    ["toscane", "Toscane", 11.2, 43.3, "toscan|chianti|montalcino|bolgheri|montepulciano|maremma|carmignano"], ["ombrie", "Ombrie", 12.5, 42.9, "ombrie|umbria|montefalco|orvieto"],
    ["marches", "Marches", 13.2, 43.4, "marche|verdicchio|conero"], ["latium", "Latium", 12.7, 41.85, "latium|lazio|frascati"],
    ["abruzzes", "Abruzzes", 14.0, 42.2, "abruz"], ["campanie", "Campanie", 14.8, 40.95, "campani|taurasi|fiano|greco di tufo|falanghina|vesuv|irpinia"],
    ["pouilles", "Pouilles", 17.0, 40.75, "pouille|puglia|primitivo|salento|manduria"], ["basilicate", "Basilicate", 16.0, 40.55, "basilicat|vulture"],
    ["calabre", "Calabre", 16.4, 39.1, "calabr|ciro"], ["etna", "Etna", 15.0, 37.75, "etna"],
    ["sicile", "Sicile", 13.9, 37.5, "sicil|marsala|vittoria|pantelleria"], ["sardaigne", "Sardaigne", 9.0, 40.1, "sardaigne|sardegna|cannonau|gallura"] ] },
  es: { nm: "Espagne", al: "espagne|espana|spain", nb: [-0.2, 42.0], reg: [
    ["rioja", "Rioja", -2.5, 42.45, "rioja"], ["navarre", "Navarre", -1.65, 42.65, "navarr"], ["ribera", "Ribera del Duero", -3.9, 41.65, "ribera del duero"],
    ["toro", "Toro et Rueda", -5.2, 41.45, "toro|rueda|castill"], ["galice", "Galice", -8.2, 42.4, "galic|rias baixas|ribeira sacra|valdeorras|ribeiro"],
    ["bierzo", "Bierzo", -6.6, 42.6, "bierzo"], ["priorat", "Priorat", 0.8, 41.2, "priorat|montsant|terra alta"],
    ["penedes", "Penedès", 1.7, 41.4, "penedes|cava|catalogne|catalunya|corpinnat"], ["jumilla", "Levant", -1.3, 38.5, "jumilla|yecla|alicante|valence|valencia|bullas"],
    ["mancha", "La Mancha", -3.0, 39.2, "mancha|valdepenas|castilla"], ["jerez", "Jerez", -6.1, 36.7, "jerez|xeres|sherry|manzanilla|sanlucar"],
    ["aragon", "Aragon", -1.3, 41.5, "aragon|calatayud|campo de borja|carinena|somontano"] ] },
  de: { nm: "Allemagne", al: "allemagne|germany|deutschland", nb: [9.3, 49.9], reg: [
    ["mosel", "Moselle", 6.95, 49.9, "mosel|saar|ruwer"], ["ahr", "Ahr", 7.0, 50.5, "ahr"], ["rheingau", "Rheingau", 8.0, 50.03, "rheingau"],
    ["nahe", "Nahe", 7.7, 49.8, "nahe"], ["rheinhessen", "Hesse rhénane", 8.2, 49.8, "rheinhessen|hesse rhenane"], ["pfalz", "Palatinat", 8.1, 49.3, "pfalz|palatinat"],
    ["baden", "Bade", 7.9, 48.3, "baden|bade|kaiserstuhl"], ["franken", "Franconie", 10.0, 49.8, "franken|franconie"], ["wurtemberg", "Wurtemberg", 9.3, 48.9, "wurt|wuertt"],
    ["saale", "Saale-Unstrut", 11.8, 51.2, "saale|unstrut"], ["sachsen", "Saxe", 13.6, 51.1, "sachsen|saxe"] ] },
  ch: { nm: "Suisse", al: "suisse|switzerland|schweiz|svizzera", nb: [8.3, 46.75], reg: [
    ["valais", "Valais", 7.5, 46.25, "valais|wallis"], ["vaud", "Vaud", 6.7, 46.5, "vaud|lavaux|chablais|la cote"], ["geneve", "Genève", 6.1, 46.2, "geneve"],
    ["neuchatel", "Neuchâtel", 6.9, 47.0, "neuchatel"], ["tessin", "Tessin", 8.9, 46.15, "tessin|ticino"], ["grisons", "Grisons", 9.5, 46.95, "grisons|graubunden"],
    ["alemanique", "Suisse alémanique", 8.6, 47.5, "zurich|schaffhouse|argovie|thurgovie"] ] },
  be: { nm: "Belgique", al: "belgique|belgium|belgie", nb: [4.3, 50.95], def: [4.5, 50.6], reg: [] },
  lu: { nm: "Luxembourg", al: "luxembourg", nb: [6.1, 50.15], def: [6.35, 49.6], reg: [] },
  pt: { nm: "Portugal", al: "portugal", reg: [
    ["verde", "Vinho Verde", -8.4, 41.75, "vinho verde|minho"], ["douro", "Douro", -7.6, 41.15, "douro|porto|port"], ["dao", "Dão", -7.9, 40.55, "dao"],
    ["bairrada", "Bairrada", -8.5, 40.4, "bairrada"], ["lisboa", "Lisbonne", -9.1, 38.95, "lisboa|lisbonne|colares|bucelas|setubal|tejo"], ["alentejo", "Alentejo", -7.8, 38.5, "alentejo"] ] },
  at: { nm: "Autriche", al: "autriche|austria|osterreich", reg: [
    ["noe", "Basse-Autriche", 15.6, 48.4, "wachau|kamptal|kremstal|traisental|wagram|weinviertel|niederosterreich|basse-autriche|carnuntum|thermenregion"],
    ["vienne", "Vienne", 16.35, 48.25, "vienne|wien"], ["burgenland", "Burgenland", 16.75, 47.75, "burgenland|neusiedl|leithaberg|blaufrankischland"], ["styrie", "Styrie", 15.5, 46.75, "steiermark|styrie|vulkanland"] ] },
  hu: { nm: "Hongrie", al: "hongrie|hungary|magyar", reg: [
    ["tokaj", "Tokaj", 21.4, 48.15, "tokaj"], ["eger", "Eger", 20.4, 47.9, "eger"], ["balaton", "Balaton", 17.6, 46.85, "balaton|badacsony"], ["somlo", "Somló", 17.4, 47.15, "somlo"],
    ["szekszard", "Szekszárd", 18.7, 46.35, "szekszard"], ["villany", "Villány et Pécs", 18.3, 45.95, "villany|pecs|mohacs"] ] },
  us: { nm: "États-Unis", al: "etats-unis|etats unis|usa|united states|amerique", reg: [
    ["napa", "Napa et Sonoma", -122.4, 38.4, "napa|calistoga|sonoma|russian river|carneros"], ["californie", "Californie", -120.4, 35.6, "californi|paso robles|santa barbara|central coast|lodi|mendocino|santa cruz"],
    ["oregon", "Oregon", -123.0, 45.0, "oregon|willamette"], ["washington", "Washington", -119.5, 46.5, "washington|columbia valley|walla walla|yakima"],
    ["newyork", "New York", -77.0, 42.6, "new york|finger lakes|long island"], ["virginie", "Virginie", -78.5, 38.0, "virginie|virginia"] ] },
  gr: { nm: "Grèce", al: "grece|greece", reg: [["santorin", "Santorin", 25.4, 36.4, "santorin"], ["naoussa", "Macédoine", 22.1, 40.6, "naoussa|amyndeon|macedoine"], ["nemee", "Péloponnèse", 22.4, 37.7, "nemee|nemea|peloponn|mantinia|patras"], ["crete", "Crète", 24.9, 35.25, "crete"]] },
  si: { nm: "Slovénie", al: "slovenie|slovenia", def: [14.3, 46.0], reg: [["brda", "Brda et Vipava", 13.7, 45.95, "brda|goriska|vipava|kras"], ["stajerska", "Štajerska", 15.8, 46.5, "stajerska|podravje|styrie"]] },
  hr: { nm: "Croatie", al: "croatie|croatia|hrvatska", def: [16.0, 45.5], reg: [["istrie", "Istrie", 13.9, 45.25, "istri"], ["dalmatie", "Dalmatie", 16.4, 43.4, "dalmat|peljesac|hvar|korcula"]] },
  ge: { nm: "Géorgie", al: "georgie|georgia|sakartvelo", def: [44.5, 42.0], reg: [["kakheti", "Kakhétie", 45.7, 41.9, "kakh"], ["imereti", "Iméréthie", 42.7, 42.2, "imer"]] },
  lb: { nm: "Liban", al: "liban|lebanon", def: [35.95, 33.85], reg: [] },
  il: { nm: "Israël", al: "israel", def: [35.2, 32.8], reg: [] },
  ar: { nm: "Argentine", al: "argentin", reg: [["mendoza", "Mendoza", -68.8, -33.0, "mendoza|uco|lujan de cuyo|maipu"], ["sanjuan", "San Juan", -68.5, -31.5, "san juan"], ["salta", "Salta", -65.95, -26.1, "salta|cafayate|calchaqui"], ["patagonie", "Patagonie", -68.3, -38.9, "patagon|neuquen|rio negro|chubut"]] },
  cl: { nm: "Chili", al: "chili|chile", reg: [["aconcagua", "Aconcagua", -70.8, -32.8, "aconcagua"], ["casablanca", "Casablanca et San Antonio", -71.4, -33.3, "casablanca|san antonio|leyda"], ["maipo", "Maipo", -70.7, -33.65, "maipo"], ["colchagua", "Rapel et Colchagua", -71.2, -34.6, "colchagua|cachapoal|rapel"], ["maule", "Maule", -71.6, -35.6, "maule|curico"], ["itata", "Itata et Bío-Bío", -72.3, -36.7, "itata|bio bio|biobio|malleco"]] },
  za: { nm: "Afrique du Sud", al: "afrique du sud|south africa", reg: [["swartland", "Swartland", 18.7, -33.35, "swartland"], ["stellenbosch", "Stellenbosch et Paarl", 18.9, -33.85, "stellenbosch|paarl|franschhoek|wellington"], ["constantia", "Constantia", 18.43, -34.02, "constantia|cape town|le cap"], ["walkerbay", "Walker Bay et Elgin", 19.2, -34.3, "hemel|walker bay|elgin|hermanus"]] },
  au: { nm: "Australie", al: "australi", reg: [["barossa", "Barossa et Clare", 138.9, -34.4, "barossa|eden valley|clare"], ["mclaren", "McLaren Vale et Adelaide Hills", 138.6, -35.1, "mclaren|adelaide"], ["coonawarra", "Coonawarra", 140.8, -37.3, "coonawarra"], ["hunter", "Hunter Valley", 151.2, -32.8, "hunter"], ["victoria", "Victoria", 145.5, -37.7, "victoria|yarra|mornington|heathcote|rutherglen"], ["margaret", "Margaret River", 115.1, -33.9, "margaret"], ["tasmanie", "Tasmanie", 147.0, -42.0, "tasman"]] },
  nz: { nm: "Nouvelle-Zélande", al: "zelande|zealand", reg: [["marlborough", "Marlborough", 173.9, -41.5, "marlborough"], ["otago", "Central Otago", 169.2, -45.0, "otago"], ["hawkes", "Hawke's Bay", 176.8, -39.6, "hawke"], ["wairarapa", "Wairarapa", 175.5, -41.2, "martinborough|wairarapa"], ["nelson", "Nelson", 173.1, -41.3, "nelson"]] },
  gb: { nm: "Royaume-Uni", al: "royaume-uni|royaume uni|angleterre|england|uk|united kingdom|grande-bretagne", def: [0.0, 51.0], reg: [] },
  ro: { nm: "Roumanie", al: "roumanie|romania", def: [26.0, 45.6], reg: [] },
  md: { nm: "Moldavie", al: "moldavie|moldova", def: [28.8, 47.0], reg: [] },
  bg: { nm: "Bulgarie", al: "bulgarie|bulgaria", def: [25.4, 42.6], reg: [] },
  uy: { nm: "Uruguay", al: "uruguay", def: [-56.2, -34.6], reg: [] },
  cz: { nm: "Tchéquie", al: "tchequ|czech", def: [16.7, 48.9], reg: [] },
  sk: { nm: "Slovaquie", al: "slovaquie|slovakia", def: [17.5, 48.3], reg: [] },
};
const CTRY = window.CAVE_COUNTRIES || {};
function paysCode(r) {
  const p = norm(r.pays);
  if (!p || p === "france") return "fr";
  for (const c in PAYS) if (new RegExp(PAYS[c].al).test(p)) return c;
  return "";
}
// Clé de lieu : "fr:alsace", "it:piemont", "be:def" (point unique), "it:?" (région non placée), "" (pays sans carte).
function regKey(r) {
  const c = paysCode(r); if (!c) return "";
  const t = norm(r.region + " " + r.appellation);
  if (c === "fr") { for (const [k, re] of RULES) if (new RegExp(re).test(t)) return "fr:" + k; return "fr:?"; }
  for (const g of PAYS[c].reg) if (new RegExp(g[4]).test(t)) return c + ":" + g[0];
  return c + (PAYS[c].def ? ":def" : ":?");
}
const inRegion = r => !filt.region || (filt.region.endsWith(":*") ? regKey(r).startsWith(filt.region.slice(0, -1)) : regKey(r) === filt.region);
function regName(key) {
  const [c, k] = key.split(":");
  if (c === "fr") return REG[k] ? REG[k][0] : "France";
  const P = PAYS[c]; if (!P) return key;
  if (k === "*" || k === "def") return P.nm;
  const g = P.reg.find(x => x[0] === k); return g ? g[1] : P.nm;
}
const ctyName = c => c === "fr" ? "France" : PAYS[c]?.nm || c;
// Projection : France fixe, autres pays d'après leur contour.
const L0 = -5.6, B1 = 51.6, KX = 36 * Math.cos(46.5 * Math.PI / 180), KY = 36;
const FRMAP = { lon0: L0, lat1: B1, sx: KX, sy: KY, W: 397, H: 378, d: FR_PATH };
const proj = (M, lon, lat) => [+((lon - M.lon0) * M.sx).toFixed(1), +((M.lat1 - lat) * M.sy).toFixed(1)];
let geo = "fr";
function drawMap(live) {
  if (geo !== "fr" && !CTRY[geo]) geo = "fr";
  const M = geo === "fr" ? FRMAP : CTRY[geo];
  const by = {}, bc = {}, cty = {}, off = {};
  for (const r of live) {
    const k = regKey(r), n = qty(r), c = k.split(":")[0];
    if (!k) { off[r.pays || "pays inconnu"] = (off[r.pays || "pays inconnu"] || 0) + n; continue; }
    cty[c] = (cty[c] || 0) + n;
    if (c !== geo) continue;
    if (k.endsWith(":?")) { const why = r.region || "région inconnue"; off[why] = (off[why] || 0) + n; continue; }
    by[k] = (by[k] || 0) + n; bc[k] = bc[k] || {}; bc[k][r.couleur] = (bc[k][r.couleur] || 0) + n;
  }
  let h = `<path class="fr" d="${M.d}"/>`;
  if (geo === "fr") for (const c in cty) {
    const nb = PAYS[c]?.nb; if (!nb || !CTRY[c]) continue;
    const [x, y] = proj(M, nb[0], nb[1]), nm = PAYS[c].nm, w = (nm.length + String(cty[c]).length) * 6.4 + 38;
    h += `<g class="pt nb" data-c="${c}"><rect x="${x - w / 2}" y="${y - 11}" width="${w}" height="22" rx="11"/><text x="${x}" y="${y + 4}" text-anchor="middle">${esc(nm)} <tspan class="c">${cty[c]} →</tspan></text></g>`;
  }
  for (const k of Object.keys(by).sort((a, b) => by[b] - by[a])) {
    const [c, kk] = k.split(":"), n = by[k], on = filt.region === k ? " on" : "";
    let lon, lat, side;
    if (c === "fr") [, lon, lat, side] = REG[kk];
    else { const g = kk === "def" ? [0, 0, ...PAYS[c].def] : PAYS[c].reg.find(x => x[0] === kk); [lon, lat] = [g[2], g[3]]; }
    const [x, y] = proj(M, lon, lat);
    if (!side) side = x < M.W / 2 ? "r" : "l"; // à l'étranger, l'étiquette part vers l'intérieur du pays
    const rad = 3 + 2.6 * Math.sqrt(n), dx = side === "l" ? -(rad + 6) : rad + 6;
    h += `<g class="pt${on}" data-g="${k}"><circle class="halo" cx="${x}" cy="${y}" r="${(rad + 4).toFixed(1)}"/>${pie(x, y, rad, bc[k], n)}<text x="${x + dx}" y="${y + 4}" text-anchor="${side === "l" ? "end" : "start"}">${esc(regName(k))} <tspan class="c">${n}</tspan></text></g>`;
  }
  const vw = Math.max(M.W + 120, 457), x0 = -(vw - M.W) / 2;
  const m = $("map"); m.setAttribute("viewBox", `${x0} -16 ${vw} ${M.H + 34}`); m.innerHTML = h;
  m.setAttribute("aria-label", "Carte des régions viticoles : " + ctyName(geo));
  $("mapHead").innerHTML = geo === "fr" ? `Carte des régions` : `<button type="button" class="back" data-c="fr">← France</button><span>${esc(ctyName(geo))}</span>`;
  const ks = Object.keys(by).sort((a, b) => by[b] - by[a]), mx = Math.max(1, ...ks.map(k => by[k]));
  const others = Object.keys(cty).filter(c => c !== geo && (c === "fr" || CTRY[c])).sort((a, b) => cty[b] - cty[a]);
  $("reglist").innerHTML = (ks.length ? ks.map(k => `<button type="button" data-g="${k}" aria-pressed="${filt.region === k}"><span class="nm">${esc(regName(k))}</span><span class="ct">${plural(by[k], "bouteille")}</span><span class="b2"><i style="width:${(by[k] / mx * 100).toFixed(0)}%"></i></span></button>`).join("") : `<p class="offmap">Aucune bouteille à placer pour l'instant.</p>`)
    + (others.length ? `<p class="label sub">${geo === "fr" ? "Autres pays" : "Ailleurs"}</p>` + others.map(c => `<button type="button" class="cty" data-c="${c}"><span class="nm">${esc(ctyName(c))} <span class="go">→</span></span><span class="ct">${plural(cty[c], "bouteille")}</span></button>`).join("") : "");
  const o = Object.entries(off);
  $("offmap").textContent = o.length ? "Non placés sur la carte : " + o.map(([k, v]) => k + " (" + v + ")").join(", ") + "." : "";
}
// Point en camembert : une part par couleur de vin, dans l'ordre de la légende.
function pie(x, y, r, counts, total) {
  const parts = Object.keys(COULEURS).concat([""]).filter(c => counts[c]).map(c => [c, counts[c]]);
  for (const c in counts) if (!parts.some(p => p[0] === c)) parts.push([c, counts[c]]);
  if (parts.length === 1) return `<circle class="sl" cx="${x}" cy="${y}" r="${r.toFixed(1)}" style="fill:${col(parts[0][0])}"/>`;
  let a = -Math.PI / 2, h = "";
  for (const [c, n] of parts) {
    const b = a + n / total * 2 * Math.PI, big = b - a > Math.PI ? 1 : 0;
    const p = t => (x + r * Math.cos(t)).toFixed(1) + "," + (y + r * Math.sin(t)).toFixed(1);
    h += `<path class="sl" d="M${x},${y}L${p(a)}A${r.toFixed(1)},${r.toFixed(1)} 0 ${big} 1 ${p(b)}Z" style="fill:${col(c)}"/>`;
    a = b;
  }
  return h + `<circle cx="${x}" cy="${y}" r="${r.toFixed(1)}" class="rim"/>`;
}
function pickRegion(e) {
  const c = e.target.closest("[data-c]");
  if (c) { geo = c.dataset.c; filt.region = geo === "fr" ? "" : geo + ":*"; render(); if (e.currentTarget.id === "reglist") $("map").scrollIntoView({ behavior: "smooth", block: "center" }); return; }
  const g = e.target.closest("[data-g]"); if (!g) return;
  filt.region = filt.region === g.dataset.g ? (geo === "fr" ? "" : geo + ":*") : g.dataset.g; render();
}

// ————— Quantités —————
// Une à la fois : deux appuis rapides comptent bien pour deux bouteilles.
let fileQty = Promise.resolve();
const setQty = (rowN, delta) => fileQty = fileQty.then(() => changeQty(rowN, delta));
async function changeQty(rowN, delta) {
  const r = rows.find(x => x._row === rowN); if (!r) return;
  const n = Math.max(0, qty(r) + delta); if (n === qty(r)) return;
  if (await guarded(() => api.qty(rowN, n, expectOf(r)))) {
    r.quantite = String(n); render();
    if (n === 0) toast("Dernière bouteille : le vin passe dans les Archives.");
  }
}

// ————— Fiche vin —————
function field(k, l, v) {
  if (k === "lieu" || k === "couleur" || k === "format") {
    const opts = k === "lieu" ? lieux() : k === "couleur" ? Object.keys(COULEURS) : FORMATS;
    let all = v && !opts.includes(v) ? [v, ...opts] : opts; if (k === "couleur") all = ["", ...all];
    return `<label>${l}<select id="f_${k}">${all.map(o => `<option value="${esc(o)}"${o === v ? " selected" : ""}>${esc(o || "À préciser")}</option>`).join("")}</select></label>`;
  }
  const choix = schema().choix;
  if (choix && choix[0] === k) return `<fieldset class="full seg"><legend>${l}</legend>${(v && !choix[1].includes(v) ? [v, ...choix[1]] : choix[1]).map(o => `<label><input type="radio" name="f_${k}" value="${esc(o)}"${o === v ? " checked" : ""}><span>${esc(o)}</span></label>`).join("")}</fieldset>`;
  if (["notes", "degust", "accords", "pourquoi"].includes(k)) return `<label class="full">${l}<textarea id="f_${k}">${esc(v)}</textarea></label>`;
  const t = ["millesime", "quantite", "debut", "fin"].includes(k) ? ' inputmode="numeric"' : k === "prix" || k === "note" ? ' inputmode="decimal"' : "";
  return `<label${fiche && (k === "domaine" || k === "lien") ? ' class="full"' : ""}>${l}<input id="f_${k}"${t} value="${esc(v)}"></label>`;
}
function fillCarnet(o) {
  const c = schema(), nom = Object.fromEntries(c.F), champs = ks => ks.map(k => field(k, nom[k], o[k] ?? "")).join("");
  const ouvert = c.plus.some(k => String(o[k] ?? "").trim());
  $("fields").innerHTML = champs(c.form) + `<details class="full plus"${ouvert ? " open" : ""}><summary>Plus de détails (${esc(c.plus.slice(0, 4).map(k => nom[k].toLowerCase()).join(", "))}${c.plus.length > 4 ? "…" : ""})</summary><div class="grid">${champs(c.plus)}</div></details>`;
}
const fill = o => fiche ? fillCarnet(o) : $("fields").innerHTML = F.filter(([k]) => !HIDDEN.includes(k)).map(([k, l]) => field(k, l, o[k] ?? "")).join("");
// k : carnet de la fiche, "" pour la cave. base : valeurs de départ d'une nouvelle fiche.
function openDlg(m, r, k = "", base = null) {
  if (m === "photo" && !api?.aiImages) {
    if (api?.kind === "script") { window.open(cave.claude, "_blank", "noopener"); toast("L'ajout par photo se fait dans la version Claude de l'app."); }
    else toast("La lecture des photos n'est pas disponible ici.", true);
    return;
  }
  fiche = k; achat = null; const c = CARNETS[k];
  mode = m; editing = r || null; imgs = []; $("thumbs").innerHTML = ""; $("files").value = ""; $("read").disabled = true;
  $("photoBox").hidden = m !== "photo";
  $("showPhoto").hidden = !c || !!r || m === "photo" || !api?.aiImages;
  $("dt").textContent = r ? (k === "envies" ? "Modifier cette envie" : "Modifier ce vin") : c ? c.titre : m === "photo" ? "Ajouter par photo" : "Ajouter un vin";
  if (c) fill(r || { [c.choix[0]]: c.choix[1][0], ...(k === "ailleurs" ? { bu: today() } : {}), ...base });
  else fill(r || { lieu: filt.lieu || lieux()[0] || "Maison", couleur: "Rouge", format: "Bouteille 75 cl", quantite: "1", ...base });
  $("pnote").textContent = "Claude lit les photos et pré-remplit la fiche. Tu vérifies avant d'enregistrer.";
  $("del").hidden = !r || !api?.remove; $("del").textContent = "Supprimer";
  $("dlg").showModal();
}
// Passer un vin d'une liste à l'autre : la fiche s'ouvre déjà remplie, rien n'est écrit avant « Enregistrer ».
const vinDe = r => Object.fromEntries(["domaine", ...VIN.map(f => f[0])].map(k => [k, r[k]]));
function actionCarnet(act, r) {
  if (act === "modifier") return openDlg("hand", r, view);
  if (act === "goute") return openDlg("hand", null, "ailleurs", vinDe(r));
  if (act === "envie") return openDlg("hand", null, "envies", { ...vinDe(r), origine: "Goûté", qui: r.qui || r.ou, pourquoi: r.degust });
  if (act === "achete") {
    const origine = [r.origine, r.qui && (r.origine === "Conseillé" ? "par " : "· ") + r.qui].filter(Boolean).join(" ");
    openDlg("hand", null, "", { ...vinDe(r), couleur: r.couleur || "", prix: r.prix, notes: [origine, r.pourquoi].filter(Boolean).join(" : ") });
    achat = r;
  }
}
// Le premier appui demande confirmation, le second supprime.
async function supprimer() {
  const b = $("del"), r = editing; if (!r) return;
  if (b.textContent === "Supprimer") { b.textContent = "Supprimer pour de bon ?"; return; }
  b.disabled = true;
  const k = fiche, ok = await guarded(() => k ? api.carnetRemove(k, r._row, expectOf(r)) : api.remove(r._row, expectOf(r)));
  b.disabled = false; b.textContent = "Supprimer";
  if (ok) { $("dlg").close(); await load(); toast(k === "envies" ? "Envie supprimée." : "Vin supprimé."); }
}
async function shrink(file) {
  const bmp = await createImageBitmap(file), s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise(res => c.toBlob(res, "image/jpeg", .85));
}
const LABEL_PROMPT = n => `Tu es sommelier. Ces ${n} photo(s) montrent la même bouteille de vin (étiquette, contre-étiquette, capsule). Extrais les informations et réponds UNIQUEMENT par un objet JSON avec ces clés (chaînes, vide si inconnu) :
domaine, cuvee, appellation, region (région viticole, ex. Bourgogne, Alsace, Bordeaux), pays, couleur (exactement une de : Rouge, Blanc, Rosé, Effervescent, Liquoreux, Orange), millesime (année sur 4 chiffres ou vide), cepages (séparés par des virgules ; déduis-les de l'appellation si l'étiquette ne les donne pas), format (une de : ${FORMATS.join(", ")}), notes (une phrase courte : classement, degré, mentions utiles).`;
async function readLabels() {
  if (!api?.aiImages || !imgs.length) return;
  $("read").disabled = true; $("pnote").textContent = "Lecture des étiquettes…";
  try {
    const o = await api.readLabels(LABEL_PROMPT(imgs.length), imgs);
    const cur = readForm(); schema().K.forEach(k => { if (o && o[k] != null && String(o[k]).trim() !== "" && k !== "lieu" && k !== "quantite") cur[k] = String(o[k]); });
    fill(cur); $("pnote").textContent = "Fiche pré-remplie. Vérifie et corrige avant d'enregistrer.";
  } catch (e) { $("pnote").textContent = e?.code === "not_granted" ? "Lecture des photos non autorisée pour cette page." : "La lecture a échoué. Réessaie ou remplis à la main."; }
  $("read").disabled = false;
}
function readForm() { const o = {}; schema().K.forEach(k => { const el = $("f_" + k) || document.querySelector(`#fields input[name="f_${k}"]:checked`); o[k] = el ? el.value.trim() : (editing?.[k] ?? ""); }); return o; }
function toRow(o) {
  return schema().K.map(k => {
    if (k === "ajoute") return o.ajoute || today();
    if (k === "source") return o.source || (mode === "photo" ? "Photo" : "Manuel");
    if (["millesime", "quantite", "debut", "fin", "prix", "note"].includes(k)) { const n = num(o[k]); return n == null ? "" : n; }
    return o[k] || "";
  });
}
async function save(ev) {
  ev.preventDefault();
  const o = readForm();
  if (!o.domaine && !o.cuvee && !o.appellation) { toast("Indique au moins un domaine, une cuvée ou une appellation.", true); return; }
  const was = editing, k = fiche, envie = achat;
  if (k === "ailleurs" && o.note) { const n = num(o.note); if (n == null || n < 0 || n > 20) { toast("La note doit être entre 0 et 20.", true); return; } }
  $("save").disabled = true;
  const ok = await guarded(async () => {
    if (k) await (was ? api.carnetUpdate(k, was._row, toRow(o), expectOf(was)) : api.carnetAppend(k, toRow(o)));
    else if (was) { o.ajoute = was.ajoute; o.source = was.source; await api.update(was._row, toRow(o), expectOf(was)); }
    else await api.append(toRow(o));
  });
  $("save").disabled = false;
  if (!ok) return;
  $("dlg").close();
  if (k) { await load(); if (!CARNETS[k].err) toast(was ? "Fiche modifiée." : CARNETS[k].ajoute); return; }
  if (envie) {
    // Le vin est déjà en cave : si l'envie ne part pas, on le dit sans rouvrir la fiche.
    const retiree = await guarded(() => api.carnetRemove("envies", envie._row, expectOf(envie)));
    await load(); toast(retiree ? "Vin ajouté à la cave et retiré des envies." : "Vin ajouté à la cave, mais l'envie n'a pas pu être retirée.", !retiree); return;
  }
  await load(); toast(was ? "Vin modifié." : partagee() ? "Vin ajouté." : "Vin ajouté au Google Sheet.");
}

// ————— Bouteille bue —————
function openTaste(r) {
  tasting = r; $("twine").textContent = [r.domaine, r.cuvee, r.millesime].filter(Boolean).join(" · ");
  $("t_note").value = ""; $("t_txt").value = ""; $("t_date").value = today();
  $("tnote").textContent = qty(r) > 1 ? `Il restera ${plural(qty(r) - 1, "bouteille")} en cave. Ta note sera aussi dans les Archives.` : "C'était la dernière : le vin passera dans les Archives.";
  $("tdlg").showModal();
}
async function saveTaste(ev) {
  ev.preventDefault(); const r = tasting; if (!r) return;
  const n = num($("t_note").value);
  if ($("t_note").value.trim() && (n == null || n < 0 || n > 20)) { $("tnote").textContent = "La note doit être entre 0 et 20."; return; }
  const date = $("t_date").value.trim() || today(), txt = $("t_txt").value.trim();
  const o = { ...r, quantite: String(Math.max(0, qty(r) - 1)), bu: date };
  if (n != null) o.note = String(n);
  if (txt) o.degust = date + " : " + txt + (r.degust ? "\n" + r.degust : "");
  $("tsave").disabled = true;
  const ok = await guarded(() => api.update(r._row, toRow(o), expectOf(r)));
  $("tsave").disabled = false;
  if (ok) { $("tdlg").close(); await load(); toast(qty(o) === 0 ? "Dégustation enregistrée. Le vin passe dans les Archives." : "Dégustation enregistrée."); }
}

// ————— Réglages (version GitHub) —————
const moteur = () => partagee() ? serveurBackend() : scriptBackend();
const champLieu = l => `<input data-avant="${esc(l)}" value="${esc(l)}" maxlength="80" aria-label="Lieu" placeholder="Nouveau lieu">`;
// Le bloc « Ma cave » ne concerne que la cave partagée ouverte en ce moment.
function montrerReglages() {
  const ouverte = partagee() && !!cave.nom, meme = ouverte && $("s_code").value.trim() === codeActuel();
  $("sCave").hidden = !meme;
  // Seulement pour une cave déjà reliée à son propre script.
  $("sGoogle").hidden = !$("s_url").value || codePartage($("s_code").value);
  $("sgo").textContent = meme ? "Enregistrer" : "Connecter";
}
function openSettings(code) {
  $("s_url").value = localStorage.getItem("cave.url") || "";
  $("sGoogle").open = !!$("s_url").value;
  $("s_code").value = typeof code === "string" ? code : codeActuel();
  $("s_nom").value = cave.nom;
  $("sLieux").innerHTML = cave.lieux.map(champLieu).join("") + champLieu("");
  $("snote").textContent = "Le code reste sur cet appareil.";
  montrerReglages();
  $("sdlg").showModal();
}
async function connecter(code, url) {
  const avant = { "cave.code": localStorage.getItem("cave.code"), "cave.url": localStorage.getItem("cave.url") };
  const poser = o => { for (const k in o) if (o[k]) localStorage.setItem(k, o[k]); else localStorage.removeItem(k); };
  poser({ "cave.code": code, "cave.url": url });
  const nouveau = moteur();
  // Un code refusé ne remplace pas celui qui marchait.
  try { await nouveau.call("ping"); } catch (e) { const t = errText(e); poser(avant); throw t; }
  api = nouveau; rows = []; for (const c of Object.values(CARNETS)) { c.rows = []; c.err = ""; } filt.lieu = filt.region = "";
  setCave(estOrigine() ? ORIGINE : savedInfo() || NEUTRE); render(); load();
}
async function saveSettings(ev) {
  ev.preventDefault();
  const b = $("sgo"), regler = !$("sCave").hidden;
  b.disabled = true; $("snote").textContent = regler ? "Enregistrement…" : "Connexion…";
  try {
    if (regler) {
      try { await api.regler($("s_nom").value, [...$("sLieux").children].map(i => ({ avant: i.dataset.avant, nom: i.value }))); }
      catch (e) { throw errText(e); }
      filt.lieu = "";
      await load(); toast("Cave enregistrée.");
    } else await connecter($("s_code").value.trim(), $("s_url").value.trim());
    $("sdlg").close();
  } catch (t) { $("snote").textContent = t; }
  b.disabled = false;
}
// Copie de toute la cave, archives comprises, lisible par Excel, Numbers ou Google Sheets.
function exporter() {
  // Une case qui commence par = + - @ serait prise pour une formule par le tableur.
  const cell = v => '"' + String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""') + '"';
  const csv = "\ufeff" + [F.map(f => f[1]), ...rows.map(r => K.map(k => r[k])),
    ...Object.values(CARNETS).filter(c => c.rows.length).flatMap(c => [[], [c.tab], c.F.map(f => f[1]), ...c.rows.map(r => c.K.map(k => r[k]))])].map(l => l.map(cell).join(";")).join("\r\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = "cave-a-vin.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// ————— Événements —————
$("fcol").innerHTML += Object.keys(COULEURS).map(c => `<option>${esc(c)}</option>`).join("");
$("places").addEventListener("click", e => { const b = e.target.closest(".place"); if (!b) return; filt.lieu = filt.lieu === b.dataset.l ? "" : b.dataset.l; render(); });
$("active").addEventListener("click", e => { const b = e.target.closest("[data-clear]"); if (!b) return; filt[b.dataset.clear] = ""; render(); });
$("map").addEventListener("click", pickRegion);
$("reglist").addEventListener("click", pickRegion);
$("mapHead").addEventListener("click", pickRegion);
$("rows").addEventListener("click", e => {
  if (!api) return;
  const act = e.target.closest("[data-act]"); if (act) { const r = CARNETS[view]?.rows.find(x => x._row === +act.dataset.r); if (r) actionCarnet(act.dataset.act, r); return; }
  const q = e.target.closest("[data-q]"); if (q) { setQty(+q.dataset.r, +q.dataset.q); return; }
  const b = e.target.closest("[data-b]"); if (b) { const r = rows.find(x => x._row === +b.dataset.b); if (r) openTaste(r); return; }
  const ed = e.target.closest("[data-e]"); if (ed) { const r = rows.find(x => x._row === +ed.dataset.e); if (r) openDlg("hand", r); }
});
["q", "fcol", "sort"].forEach(id => $(id).addEventListener("input", render));
for (const [id, v] of [["tCave", "cave"], ["tArch", "arch"], ["tAil", "ailleurs"], ["tEnv", "envies"]]) $(id).addEventListener("click", () => { view = v; render(); });
const carnetOuvert = () => CARNETS[view] ? view : "";
$("addPhoto").addEventListener("click", () => openDlg("photo", null, carnetOuvert()));
$("addHand").addEventListener("click", () => openDlg("hand", null, carnetOuvert()));
$("showPhoto").addEventListener("click", () => { $("photoBox").hidden = false; $("showPhoto").hidden = true; });
$("settings").addEventListener("click", () => openSettings());
$("s_code").addEventListener("input", montrerReglages);
$("sLieux").addEventListener("input", e => { if (e.target === $("sLieux").lastElementChild && e.target.value) $("sLieux").insertAdjacentHTML("beforeend", champLieu("")); });
$("csv").addEventListener("click", exporter);
$("del").addEventListener("click", supprimer);
// Cave partagée : au retour sur l'app, on reprend ce qui a changé sur un autre appareil.
document.addEventListener("visibilitychange", () => { if (!document.hidden && api?.kind === "serveur" && !document.querySelector("dialog[open]")) load(); });
document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => b.closest("dialog").close()));
$("frm").addEventListener("submit", save);
$("tfrm").addEventListener("submit", saveTaste);
$("sfrm").addEventListener("submit", saveSettings);
$("read").addEventListener("click", readLabels);
$("files").addEventListener("change", async e => {
  const fs = [...e.target.files].slice(0, 3); imgs = []; $("thumbs").innerHTML = "";
  for (const f of fs) { try { const b = await shrink(f); imgs.push(b); const im = new Image(); im.alt = "Photo"; im.src = URL.createObjectURL(b); $("thumbs").appendChild(im); } catch (_) { } }
  if (e.target.files.length > 3) $("pnote").textContent = "Seules les 3 premières photos sont gardées.";
  $("read").disabled = !imgs.length || !api?.aiImages;
});

// ————— Démarrage —————
render();
(async () => {
  if (window.CAVE_DEMO) { api = demoBackend(window.CAVE_DEMO); setCave(ORIGINE); $("settings").hidden = true; return load(); }
  if (window.claude?.use) {
    let mcp = null, sample = null;
    try { const s = await window.claude.use("sample"); if (s) { const lim = await s.limits?.().catch(() => null); sample = (!lim || lim.images) ? s : null; } } catch (_) { }
    try { mcp = await window.claude.use("mcp"); } catch (_) { }
    if (mcp) { api = claudeBackend(mcp, sample); setCave(ORIGINE); $("settings").hidden = true; return load(); }
  }
  // Lien d'invitation : …/#code=CAVE-… . Le code est retiré de l'adresse dès l'ouverture.
  const invite = decodeURIComponent((location.hash.match(/^#code=([\w%-]+)$/) || [])[1] || "");
  if (invite) history.replaceState(null, "", location.pathname + location.search);
  api = moteur();
  if (codePartage(invite) && invite !== codeActuel()) {
    if (!codeActuel()) { try { return await connecter(invite, ""); } catch (t) { $("sum").textContent = "Aucune cave ouverte."; openSettings(invite); $("snote").textContent = t; return; } }
    // Une autre cave est déjà ouverte ici : on demande avant de la remplacer.
    openSettings(invite); $("snote").textContent = "Une autre cave est déjà ouverte sur cet appareil. « Connecter » la remplace par celle du lien ; garde bien le code de l'autre pour y revenir.";
  }
  if (!codeActuel() || !(partagee() || scriptUrl())) { $("sum").textContent = "Aucune cave ouverte."; openSettings(); return; }
  setCave(estOrigine() ? ORIGINE : savedInfo() || NEUTRE); render();
  $("addPhoto").title = "S'ouvre dans la version Claude de l'app";
  load();
})();
})();
