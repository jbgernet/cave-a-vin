(() => {
"use strict";
// ————— Réglages fixes —————
const SHEET = "1D6mW1CSDUrdn4PFWr2g_Jg6I2RUNyFAFF_pIE_MoKmc", TAB = "Inventaire";
const URL_SHEET = "https://docs.google.com/spreadsheets/d/" + SHEET + "/edit";
const URL_CLAUDE = "https://claude.ai/artifact/4RB47yuKNPi8zfMM2yCD9Q";
const LIEUX = ["Bruxelles", "Strasbourg", "Hoenheim"];
const COULEURS = { "Rouge": "--rouge", "Blanc": "--blanc", "Rosé": "--rose", "Effervescent": "--eff", "Liquoreux": "--liq", "Orange": "--orange" };
const FORMATS = ["Bouteille 75 cl", "Demi 37,5 cl", "Magnum 150 cl", "Clavelin 62 cl", "Jéroboam 300 cl", "Litre 100 cl"];
const F = [["lieu","Lieu"],["domaine","Domaine / Producteur"],["cuvee","Cuvée"],["appellation","Appellation"],["region","Région"],["pays","Pays"],["couleur","Couleur"],["millesime","Millésime"],["cepages","Cépages"],["format","Format"],["quantite","Quantité"],["debut","Boire à partir de"],["fin","Boire avant"],["prix","Prix d'achat (€)"],["notes","Notes"],["ajoute","Ajouté le"],["source","Source"],["accords","Accords mets-vins"],["note","Note (/20)"],["degust","Dégustation"],["bu","Bu le"]];
const K = F.map(f => f[0]);
const YEAR = new Date().getFullYear();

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
  if (!err) toastT = setTimeout(() => el.hidden = true, 4500);
}

// ————— Accès aux données : deux « moteurs » —————
// 1) Dans Claude (artifact) : connecteur Google Sheets + IA de Claude.
// 2) Sur GitHub Pages : script Google Apps Script attaché au Sheet (gratuit), sans IA.
const Moved = { code: "moved" };
function claudeBackend(mcp, sample) {
  const GS = "Google Sheets";
  const vals = p => p?.values ?? p?.content?.values ?? p?.result?.values ?? [];
  const get = async range => vals((await mcp.callTool(GS, "get_values", { spreadsheetId: SHEET, range }, { cache: false })).payload);
  const guard = async (row, expect) => {
    const a = (await get(`${TAB}!A${row}:U${row}`))[0] || [];
    if ((a[1] ?? "") !== expect[0] || (a[2] ?? "") !== expect[1] || String(a[7] ?? "") !== String(expect[2])) throw Moved;
  };
  return {
    kind: "claude", ai: !!sample, aiImages: !!sample,
    list: () => get(TAB + "!A1:U3000"),
    async update(row, values, expect) { await guard(row, expect); await mcp.callTool(GS, "update_values", { spreadsheetId: SHEET, range: `${TAB}!A${row}:U${row}`, values: [values] }); },
    async qty(row, n, expect) { await guard(row, expect); await mcp.callTool(GS, "update_values", { spreadsheetId: SHEET, range: `${TAB}!K${row}`, values: [[n]] }); },
    async append(values) { await mcp.callTool(GS, "append_values", { spreadsheetId: SHEET, range: TAB + "!A1", values: [values] }); },
    readLabels: (prompt, imgs) => sample.json(prompt, { images: imgs }),
    pair: prompt => sample.json(prompt, { modelTier: "quick" }),
  };
}
function scriptBackend() {
  const url = () => localStorage.getItem("cave.url") || window.CAVE_CONFIG?.apiUrl || "";
  const call = async (action, payload = {}) => {
    if (!url() || !localStorage.getItem("cave.code")) throw { code: "setup" };
    let r;
    try { r = await fetch(url(), { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action, token: localStorage.getItem("cave.code"), ...payload }) }); }
    catch (e) { throw { code: "network" }; }
    let j; try { j = await r.json(); } catch (e) { throw { code: "network" }; }
    if (!j.ok) throw { code: j.error === "auth" ? "auth" : j.error === "moved" ? "moved" : "server", message: j.error };
    return j.data;
  };
  return {
    kind: "script", ai: false, aiImages: false, call,
    list: () => call("list"),
    update: (row, values, expect) => call("update", { row, values, expect }),
    qty: (row, n, expect) => call("qty", { row, qty: n, expect }),
    append: values => call("append", { values }),
  };
}
function demoBackend(data) {
  const v = data.map(r => r.slice());
  return {
    kind: "demo", ai: false, aiImages: false,
    list: async () => v,
    update: async (row, values) => { v[row - 1] = values.map(String); },
    qty: async (row, n) => { v[row - 1][10] = String(n); },
    append: async values => { v.push(values.map(String)); },
  };
}

function errText(e) {
  switch (e?.code) {
    case "setup": return "Indique l'adresse du script Google et ton code d'accès dans les Réglages.";
    case "auth": return "Code d'accès refusé. Vérifie-le dans les Réglages.";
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
let api = null, rows = [], view = "cave", pair = null, pairCache = {}, tasting = null, editing = null, mode = "hand", imgs = [];
const filt = { lieu: "", region: "" };

async function load() {
  try {
    const v = await api.list();
    rows = v.slice(1).map((a, i) => { const o = { _row: i + 2 }; K.forEach((k, j) => o[k] = a[j] ?? ""); return o; }).filter(o => o.domaine || o.cuvee || o.appellation);
    toast(""); render();
  } catch (e) { toast(errText(e), true); render(); }
}
const expectOf = r => [r.domaine, r.cuvee, String(r.millesime)];
async function guarded(fn) {
  try { await fn(); return true; }
  catch (e) {
    if (e?.code === "moved") { toast("Le Sheet a changé entre-temps : je recharge, réessaie ensuite.", true); load(); }
    else toast(errText(e), true);
    return false;
  }
}

// ————— Fenêtre de dégustation —————
function drink(r) {
  const d = num(r.debut), f = num(r.fin);
  if (d && YEAR < d) return ["young", "Attendre " + d, d * 10];
  if (f && YEAR > f) return ["old", "Passé " + f + " ?", 0];
  if (f && YEAR >= f - 1) return ["hurry", "À boire avant " + f, f * 10];
  if (d || f) return ["go", "À point" + (f ? " · jusqu'en " + f : ""), (f || YEAR + 5) * 10 + 1];
  return ["", "", 99999];
}

// ————— Rendu —————
function render() {
  const live = rows.filter(r => qty(r) > 0), arch = view === "arch";
  const tot = live.reduce((s, r) => s + qty(r), 0);
  $("sum").innerHTML = api ? `${plural(tot, "bouteille")} · ${plural(live.length, "référence")} · <a href="${URL_SHEET}" target="_blank" rel="noopener">Google Sheet</a>` : "";
  $("nCave").textContent = live.length || "";
  $("nArch").textContent = rows.length - live.length || "";

  $("places").innerHTML = LIEUX.map(l => {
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
  $("tCave").setAttribute("aria-pressed", !arch); $("tArch").setAttribute("aria-pressed", arch);
  $("sort").hidden = arch; $("dishF").hidden = arch;
  const chips = [];
  if (filt.lieu) chips.push(`<button type="button" data-clear="lieu">${esc(filt.lieu)} ×</button>`);
  if (filt.region) chips.push(`<button type="button" data-clear="region">${esc(REG[filt.region][0])} ×</button>`);
  $("active").innerHTML = chips.length ? "Filtres : " + chips.join("") : "";

  let list = rows.filter(r => (arch ? qty(r) === 0 : qty(r) > 0) && (!filt.lieu || r.lieu === filt.lieu) && (!filt.region || regKey(r) === filt.region) && (!fc || r.couleur === fc) && (!q || K.some(k => norm(r[k]).includes(q))));
  const dkey = r => { const m = String(r.bu).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? -(+m[3] * 10000 + +m[2] * 100 + +m[1]) : 0; };
  const key = arch ? dkey : { drink: r => drink(r)[2], dom: r => norm(r.domaine), yold: r => num(r.millesime) || 99999, ynew: r => -(num(r.millesime) || -99999), app: r => norm(r.appellation) }[s];
  list.sort((a, b) => {
    if (pair && !arch) { const pa = pair.has(a._row) ? pair.get(a._row).i : 999, pb = pair.has(b._row) ? pair.get(b._row).i : 999; if (pa !== pb) return pa - pb; }
    const x = key(a), y = key(b); return x < y ? -1 : x > y ? 1 : 0;
  });

  $("none").hidden = list.length > 0;
  $("none").textContent = !api ? "" : arch ? "Aucune bouteille bue pour l'instant." : "Aucune bouteille ne correspond.";
  const name = r => `<div class="w"><b><i class="dot" style="--c:${col(r.couleur)}"></i>${esc(r.domaine || r.appellation)}</b><small>${esc([r.cuvee, r.appellation, norm(r.appellation).includes(norm(r.region)) ? "" : r.region].filter(Boolean).join(" · "))}</small>`
    + (!arch && (r.accords || r.note) ? `<div class="x2">${r.accords ? "Avec " + esc(r.accords.charAt(0).toLowerCase() + r.accords.slice(1)) : ""}${r.accords && r.note ? " · " : ""}${r.note ? `<em>dernière note ${esc(r.note)}/20</em>` : ""}</div>` : "")
    + (pair && !arch && pair.has(r._row) ? `<span class="pair">${esc(pair.get(r._row).why)}</span>` : "") + `</div>`;
  const head = arch
    ? `<div class="wine arch hd"><span>Vin</span><span>Année</span><span>Lieu</span><span>Bue le</span><span>Note</span><span>Dégustation</span><span></span></div>`
    : `<div class="wine hd"><span>Vin</span><span>Année</span><span>Lieu</span><span>À boire</span><span>Quantité</span><span></span></div>`;
  $("rows").innerHTML = (list.length ? head : "") + list.map(r => {
    const yr = `<span class="yr" data-loc="${esc(r.lieu)}">${esc(r.millesime || "NM")}</span><span class="loc">${esc(r.lieu)}</span>`;
    if (arch) return `<div class="wine arch">${name(r)}${yr}<span class="when loc">${esc(r.bu)}</span><span class="score">${r.note ? esc(r.note) + "<small>/20</small>" : ""}</span><span class="cmt">${esc(r.degust)}</span>
      <span class="ra"><button type="button" class="btn ghost" data-e="${r._row}">Modifier</button><button type="button" class="btn ghost" data-q="1" data-r="${r._row}">Remettre en cave</button></span></div>`;
    const d = drink(r);
    return `<div class="wine">${name(r)}${yr}<span class="dw ${d[0]}">${esc(d[1])}</span>
      <span><span class="qty"><button type="button" data-q="-1" data-r="${r._row}" aria-label="Retirer une bouteille sans la noter">−</button><output>${qty(r)}</output><button type="button" data-q="1" data-r="${r._row}" aria-label="Ajouter une bouteille">+</button></span></span>
      <span class="ra"><button type="button" class="btn ink" data-b="${r._row}">Bu</button><button type="button" class="btn ghost" data-e="${r._row}">Modifier</button></span></div>`;
  }).join("");
}

// ————— Carte —————
const FR_PATH = "M315.5,147.5L311.9,147.9L312.2,149.3L310.8,150.0L309.2,152.7L312.5,152.2L313.8,153.2L313.4,153.8L310.8,155.2L311.1,156.8L305.8,161.7L304.6,163.2L304.8,164.2L303.2,165.7L299.8,166.5L298.2,168.2L299.0,169.6L298.2,172.7L298.8,173.2L290.2,180.9L291.3,182.0L289.3,184.9L289.0,186.6L291.7,188.4L290.0,191.3L290.5,192.6L286.9,193.8L286.6,194.5L287.3,194.9L286.4,196.8L288.7,196.1L290.6,196.5L294.3,193.8L295.1,192.4L294.1,192.7L293.3,191.6L295.0,188.4L296.0,188.3L297.1,189.4L300.2,187.0L305.4,186.9L307.4,187.9L306.6,188.8L308.9,191.4L307.4,194.2L307.2,196.6L309.7,197.2L309.1,199.7L310.4,199.3L311.0,199.8L313.3,204.3L310.7,207.1L307.7,207.5L307.5,211.5L310.6,214.3L312.3,214.6L311.7,216.4L312.2,219.4L316.8,222.9L315.1,225.8L315.7,228.4L313.9,230.0L313.5,229.5L311.4,230.1L311.1,231.1L309.6,231.5L309.6,232.7L308.5,233.0L306.5,231.8L305.8,232.7L304.3,232.6L303.0,234.0L304.1,236.8L305.9,237.0L306.1,241.0L308.8,243.0L310.6,242.6L312.4,243.4L312.2,245.2L313.9,247.9L314.1,249.1L311.9,248.8L311.2,249.5L310.6,253.0L308.6,254.6L310.7,257.8L309.6,258.5L309.4,260.6L312.1,263.5L312.4,265.1L316.2,266.2L319.2,268.5L320.7,268.4L321.1,269.3L329.2,267.3L328.8,268.8L329.9,271.2L328.7,272.5L328.4,274.5L327.0,275.2L326.1,277.3L324.5,278.6L325.4,281.2L322.5,283.5L318.3,284.8L317.4,286.4L316.1,286.1L315.3,289.5L311.1,290.4L310.9,292.2L309.6,294.2L305.6,295.0L305.1,297.2L301.9,299.6L304.7,300.0L302.8,303.8L301.2,302.8L299.7,304.2L297.5,304.2L296.6,304.7L296.5,306.4L294.3,305.3L292.6,305.4L291.4,306.4L291.3,308.6L290.3,308.2L290.6,306.8L288.2,306.8L285.5,305.1L285.4,306.5L283.2,307.8L282.8,305.7L279.9,304.4L278.8,302.9L277.6,303.7L275.8,302.0L275.3,302.5L271.1,301.9L271.9,300.8L271.2,299.4L271.7,298.4L270.7,296.8L268.2,297.8L263.6,297.8L261.9,294.3L261.0,294.0L259.3,295.0L259.1,297.6L254.3,297.1L251.8,296.2L252.5,295.2L251.8,293.6L242.0,292.6L241.0,292.0L241.3,290.4L240.4,289.6L238.2,289.7L235.6,291.0L231.1,295.2L229.5,295.5L225.7,299.8L222.7,299.4L219.6,301.4L215.4,307.1L214.2,311.0L214.0,323.1L214.5,326.3L216.5,327.1L217.4,329.9L215.2,330.3L214.1,328.6L211.8,328.3L211.2,329.1L209.2,329.1L208.1,330.5L205.0,331.0L205.0,333.3L202.7,332.7L201.7,333.6L200.3,333.4L199.1,331.6L194.7,329.8L192.2,330.4L190.4,332.5L188.9,332.8L188.0,332.6L186.7,329.3L181.7,327.9L181.8,325.8L183.0,324.9L181.5,324.3L181.8,323.6L178.6,323.0L177.2,322.0L175.5,322.1L175.4,323.5L174.5,323.9L172.4,319.8L169.2,319.4L167.6,320.0L166.2,317.8L162.6,316.6L161.7,317.1L156.3,314.6L155.1,315.4L154.7,317.4L155.4,320.8L149.6,320.7L147.7,319.6L146.0,321.3L145.2,319.8L143.1,319.1L138.5,321.0L136.2,319.6L134.8,316.9L134.3,317.3L131.0,315.0L129.0,316.8L126.1,315.9L125.1,317.6L122.0,313.8L120.8,313.5L120.1,310.8L115.3,311.3L111.2,308.8L110.7,309.2L108.3,307.6L107.4,308.0L106.3,307.1L107.0,305.3L105.4,306.3L105.2,308.6L103.1,307.9L102.3,306.3L103.7,305.0L104.5,300.5L101.5,299.1L100.0,299.2L99.7,300.6L98.9,300.5L98.6,298.8L97.5,298.3L95.9,299.0L94.4,296.1L99.1,294.0L103.0,285.7L106.2,268.9L107.6,253.9L109.2,249.8L113.6,250.2L112.6,248.1L109.9,245.7L107.5,250.8L110.6,219.2L111.7,217.4L112.5,217.5L113.0,219.2L118.0,224.0L119.7,227.2L121.9,234.8L123.7,237.0L124.1,236.1L122.2,233.0L120.6,224.3L118.9,221.1L114.2,216.8L113.8,215.6L108.1,212.2L108.0,209.5L110.7,208.6L110.2,206.6L111.5,206.2L112.4,203.4L111.5,201.9L112.7,201.2L110.8,197.0L108.4,195.6L109.1,193.9L111.2,192.2L110.8,190.4L109.0,190.2L108.9,192.0L105.5,189.3L102.4,189.3L101.5,187.3L98.8,186.7L93.8,183.8L92.8,179.7L85.7,172.2L85.4,169.6L86.2,169.5L88.5,165.3L89.7,164.6L87.9,162.2L83.6,160.9L83.6,160.1L85.1,159.6L85.0,155.9L84.6,155.5L81.7,157.1L80.0,155.6L78.3,156.2L76.5,155.4L76.7,153.8L75.4,152.1L78.0,150.3L76.9,149.1L76.8,148.0L78.3,147.7L77.7,147.2L74.3,147.0L73.0,146.2L72.3,147.8L68.2,147.6L66.7,145.4L70.3,146.3L71.5,144.8L70.5,142.7L68.1,143.3L67.1,144.7L66.0,144.1L64.3,145.2L63.8,144.6L61.4,145.1L61.1,146.4L62.1,148.2L61.2,148.5L61.0,144.7L59.2,142.5L61.3,139.6L60.1,139.2L59.1,142.4L55.8,139.4L53.2,140.6L51.5,138.3L51.5,135.0L51.1,138.1L47.6,137.6L46.2,136.6L43.3,136.9L40.2,133.0L40.2,134.9L36.5,134.5L35.6,135.0L35.3,134.1L34.8,134.6L35.7,135.7L35.1,136.8L30.7,137.0L30.3,136.0L31.0,134.7L29.2,130.9L26.3,129.1L25.7,129.6L24.0,128.5L22.3,128.6L21.9,127.4L30.4,125.6L32.0,126.4L32.6,125.8L32.9,124.0L32.1,122.6L28.2,121.0L27.2,121.3L25.9,123.6L26.2,120.9L24.6,120.2L25.6,119.3L25.3,118.1L25.9,117.4L26.4,119.4L29.1,119.1L30.1,119.7L32.0,118.9L33.2,119.5L34.1,118.9L31.5,118.3L31.8,117.5L30.5,117.2L30.4,117.9L28.7,117.8L29.7,115.6L29.1,115.3L24.6,117.4L22.8,116.8L20.5,117.7L20.8,116.2L20.0,114.7L20.8,110.5L22.2,109.1L24.5,108.9L26.8,106.8L28.9,106.7L31.0,105.2L34.1,106.3L35.0,104.9L38.2,104.8L40.1,103.5L40.9,106.1L42.0,105.7L43.5,107.0L43.3,104.9L44.1,104.4L48.1,104.6L48.1,105.9L50.0,105.5L49.9,103.8L50.8,102.7L50.0,101.8L51.0,100.0L54.6,100.8L59.0,98.4L59.4,99.6L62.1,98.4L62.4,99.8L64.1,100.0L64.3,100.8L63.3,101.2L66.2,102.5L65.8,103.7L68.7,106.2L68.9,108.2L71.4,109.6L71.9,111.4L76.9,107.7L77.6,106.2L79.0,106.5L81.4,105.3L81.9,105.8L80.8,107.3L81.5,107.6L82.7,106.4L84.1,108.8L86.1,107.8L85.7,106.9L86.5,106.6L88.5,107.2L89.9,110.4L90.5,110.2L88.6,106.1L90.7,104.6L93.0,104.6L92.4,106.3L93.0,107.4L94.8,107.9L103.0,107.0L104.2,106.2L101.4,104.7L100.1,103.1L99.8,100.0L99.0,99.4L100.5,96.1L98.9,90.7L99.4,85.2L98.3,85.9L96.4,81.9L94.0,80.2L92.0,74.1L93.2,73.0L93.0,71.3L92.7,70.2L90.5,69.3L90.6,67.5L98.5,70.3L101.1,69.9L103.6,68.3L107.4,68.6L108.3,71.7L106.7,72.6L106.4,74.2L109.8,78.9L109.6,80.0L111.0,80.8L112.1,79.6L115.5,79.4L118.3,80.7L128.5,81.5L133.2,83.5L138.8,81.9L142.0,79.1L147.2,77.7L141.8,76.9L140.5,75.4L143.5,68.2L153.0,63.0L164.0,60.6L168.7,58.6L174.8,53.6L175.5,51.4L177.1,49.9L178.3,50.9L180.5,51.0L176.9,47.4L177.2,45.0L179.5,44.9L177.3,43.3L178.1,38.3L178.9,38.3L177.8,37.0L177.4,32.4L178.5,30.1L178.0,26.2L179.5,26.0L182.9,23.2L201.9,18.4L202.6,21.5L204.0,23.5L203.0,24.5L204.1,28.3L206.1,28.3L208.5,31.8L209.4,31.6L210.6,32.6L211.6,30.9L213.7,29.8L215.3,29.8L215.9,29.0L216.9,29.4L218.4,31.9L219.5,32.4L219.1,33.9L220.2,38.6L222.4,39.9L224.9,38.4L226.0,38.8L225.4,39.6L228.2,39.7L229.6,41.3L229.4,44.2L230.7,46.7L231.6,45.0L234.2,44.9L235.6,45.8L238.6,44.7L240.9,46.9L241.0,47.7L243.0,47.8L243.4,48.3L241.0,52.7L242.8,52.7L243.5,54.7L241.3,56.9L241.4,58.4L242.8,59.2L245.5,58.7L249.0,59.8L250.5,59.5L254.6,57.7L254.8,55.1L256.8,52.7L258.3,51.8L259.7,52.1L260.1,52.8L259.0,54.0L257.5,58.7L259.9,60.8L259.0,62.6L259.1,65.1L262.6,64.8L264.9,66.1L266.8,68.7L269.3,68.5L270.9,70.0L270.4,71.5L271.2,71.0L273.4,72.3L274.3,75.7L281.9,73.3L283.4,74.1L284.2,75.6L286.8,75.9L287.0,77.4L290.5,76.6L291.3,75.5L293.8,75.2L296.5,77.1L299.1,76.9L301.2,78.5L300.9,79.2L302.0,79.7L301.5,81.2L304.7,85.8L305.3,85.6L305.8,87.7L308.1,88.1L308.8,87.2L308.2,86.0L310.6,85.6L313.1,86.8L313.6,89.5L314.8,88.5L319.2,89.4L321.2,88.4L321.3,87.4L323.3,87.0L324.5,87.5L325.3,90.1L328.0,91.7L330.4,92.0L331.9,91.2L333.8,92.4L335.4,91.5L339.3,94.0L342.5,94.5L339.4,100.4L336.3,102.4L336.1,103.6L333.0,106.5L330.5,115.1L330.7,117.5L326.5,125.3L326.4,128.5L327.7,130.6L326.0,133.9L325.8,139.0L325.0,140.3L326.7,144.8L324.8,146.0L325.3,146.9L324.3,148.3L323.0,147.7L323.4,148.5L321.7,150.1L318.3,150.4L316.5,149.6L316.9,147.9L315.5,147.5ZM102.1,194.0L103.5,193.3L103.4,194.2L106.8,194.9L107.1,196.3L102.6,194.3L100.8,194.3L100.1,193.1L101.9,192.5L102.2,193.2L101.3,193.6L102.1,194.0ZM107.8,207.1L104.4,203.1L103.7,199.9L106.4,201.9L108.1,202.3L108.2,204.2L109.3,205.7L109.1,207.7L108.2,208.7L107.8,207.1ZM371.8,350.7L371.4,357.8L368.9,359.7L369.1,360.6L369.7,359.8L370.8,360.1L368.8,362.9L368.9,364.3L367.3,365.7L368.0,366.9L367.2,368.3L364.1,367.2L364.2,365.6L362.8,364.7L358.9,363.4L356.2,360.3L356.7,358.9L358.6,358.3L359.7,356.8L356.2,356.0L356.2,354.9L354.9,355.5L354.0,354.7L355.1,353.6L354.6,352.8L356.5,351.7L356.3,349.8L356.9,349.5L356.4,348.3L352.2,349.2L351.8,347.3L353.5,346.4L353.3,345.3L355.4,344.1L355.3,343.3L351.3,340.0L350.9,337.1L354.1,335.6L352.5,334.4L352.3,333.0L350.9,333.6L350.7,333.1L352.1,331.7L352.1,330.6L353.3,330.6L353.5,327.1L355.8,325.1L356.5,325.5L357.1,324.0L359.8,322.7L362.1,322.5L364.9,319.3L367.3,319.1L369.1,321.3L369.8,320.5L370.2,316.8L369.5,315.7L370.7,309.4L373.3,310.1L374.0,317.0L372.9,321.4L374.9,325.2L375.7,335.5L375.4,341.9L372.1,347.2L371.8,350.7Z";
const REG = { alsace:["Alsace",7.35,48.15,"r"], lorraine:["Lorraine",5.95,48.75,"l"], champagne:["Champagne",4.0,49.05,"l"], bourgogne:["Bourgogne",4.75,47.1,"l"], beaujolais:["Beaujolais",4.6,46.05,"r"], jura:["Jura",5.75,46.85,"r"], savoie:["Savoie",6.25,45.6,"r"], loire:["Loire",0.75,47.35,"l"], rhonen:["Rhône nord",4.8,45.3,"r"], rhones:["Rhône sud",4.95,44.15,"r"], ardeche:["Ardèche",4.35,44.65,"l"], provence:["Provence",6.05,43.35,"r"], languedoc:["Languedoc",3.0,43.25,"l"], roussillon:["Roussillon",2.75,42.65,"l"], bordeaux:["Bordeaux",-0.55,44.85,"l"], sudouest:["Sud-Ouest",0.6,43.9,"l"], auvergne:["Auvergne",3.15,45.75,"l"], corse:["Corse",9.1,42.2,"r"],
  de:["Allemagne",9.3,49.9,"n"], be:["Belgique",4.3,50.95,"n"], ch:["Suisse",8.3,46.75,"n"], it:["Italie",8.7,44.9,"n"], es:["Espagne",-0.2,42.0,"n"], lu:["Luxembourg",6.1,50.15,"n"] };
const RULES = [["rhonen","condrieu|cote-rotie|cote rotie|saint-joseph|hermitage|crozes|cornas|saint-peray"],["rhones","rhone|ventoux|beaumes|gigondas|vacqueyras|chateauneuf|saint-maurice|tavel|lirac|cairanne|rasteau"],["beaujolais","beaujolais|morgon|fleurie|brouilly|julienas|chenas|chiroubles|moulin-a-vent|saint-amour|regnie"],["alsace","alsace"],["lorraine","lorraine|toul|moselle"],["champagne","champagne"],["jura","jura|arbois|macvin|chateau-chalon|etoile"],["bourgogne","bourgogne|pommard|nuits|volnay|meursault|chablis|pouilly-fuisse|pouilly-vinzelles|macon|beaune|gevrey|vosne|chambolle|santenay|rully|mercurey|givry"],["savoie","savoie|bugey"],["loire","loire|vouvray|montlouis|touraine|sancerre|chinon|bourgueil|saumur|anjou|muscadet|pouilly-fume"],["ardeche","ardeche"],["provence","provence|bandol|cassis|palette"],["roussillon","roussillon|banyuls|maury|collioure"],["languedoc","languedoc|corbieres|minervois|fitou|faugeres|saint-chinian|pic saint-loup|terrasses du larzac"],["bordeaux","bordeaux|medoc|pauillac|margaux|saint-emilion|pomerol|graves|sauternes|pessac"],["sudouest","sud-ouest|cahors|madiran|jurancon|gaillac|bergerac|irouleguy"],["auvergne","auvergne"],["corse","corse|ajaccio|patrimonio"]];
const NB = { allemagne: "de", belgique: "be", suisse: "ch", italie: "it", espagne: "es", luxembourg: "lu" };
function regKey(r) {
  const p = norm(r.pays);
  if (p && p !== "france") { for (const k in NB) if (p.includes(k)) return NB[k]; return ""; }
  const t = norm(r.region + " " + r.appellation);
  for (const [k, re] of RULES) if (new RegExp(re).test(t)) return k;
  return "";
}
const L0 = -5.6, B1 = 51.6, KX = 36 * Math.cos(46.5 * Math.PI / 180), KY = 36, W = 397, H = 378;
const px = (lon, lat) => [+((lon - L0) * KX).toFixed(1), +((B1 - lat) * KY).toFixed(1)];
function drawMap(live) {
  const by = {}, off = {}, bc = {};
  for (const r of live) {
    const k = regKey(r), n = qty(r);
    if (k) { by[k] = (by[k] || 0) + n; bc[k] = bc[k] || {}; bc[k][r.couleur] = (bc[k][r.couleur] || 0) + n; }
    else { const why = r.pays && norm(r.pays) !== "france" ? r.pays : "région inconnue"; off[why] = (off[why] || 0) + n; }
  }
  let h = `<path class="fr" d="${FR_PATH}"/>`;
  for (const k of Object.keys(by).sort((a, b) => by[b] - by[a])) {
    const [nm, lon, lat, side] = REG[k], [x, y] = px(lon, lat), n = by[k], on = filt.region === k ? " on" : "";
    if (side === "n") {
      const w = (nm.length + String(n).length) * 6.4 + 26;
      h += `<g class="pt nb${on}" data-g="${k}"><rect x="${x - w / 2}" y="${y - 11}" width="${w}" height="22" rx="11"/><text x="${x}" y="${y + 4}" text-anchor="middle">${esc(nm)} <tspan class="c">${n}</tspan></text></g>`;
      continue;
    }
    const rad = 3 + 2.6 * Math.sqrt(n), dx = side === "l" ? -(rad + 6) : rad + 6;
    h += `<g class="pt${on}" data-g="${k}"><circle class="halo" cx="${x}" cy="${y}" r="${(rad + 4).toFixed(1)}"/>${pie(x, y, rad, bc[k], n)}<text x="${x + dx}" y="${y + 4}" text-anchor="${side === "l" ? "end" : "start"}">${esc(nm)} <tspan class="c">${n}</tspan></text></g>`;
  }
  const m = $("map"); m.setAttribute("viewBox", `-30 -6 ${W + 60} ${H + 12}`); m.innerHTML = h;
  const ks = Object.keys(by).sort((a, b) => by[b] - by[a]), mx = Math.max(1, ...ks.map(k => by[k]));
  $("reglist").innerHTML = ks.length ? ks.map(k => `<button type="button" data-g="${k}" aria-pressed="${filt.region === k}"><span class="nm">${esc(REG[k][0])}</span><span class="ct">${plural(by[k], "bouteille")}</span><span class="b2"><i style="width:${(by[k] / mx * 100).toFixed(0)}%"></i></span></button>`).join("") : `<p class="offmap">Aucune bouteille à placer pour l'instant.</p>`;
  const o = Object.entries(off);
  $("offmap").textContent = o.length ? "Hors carte : " + o.map(([k, v]) => k + " (" + v + ")").join(", ") + "." : "";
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
function pickRegion(e) { const g = e.target.closest("[data-g]"); if (!g) return; filt.region = filt.region === g.dataset.g ? "" : g.dataset.g; render(); }

// ————— Quantités —————
async function setQty(rowN, delta) {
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
    const opts = k === "lieu" ? LIEUX : k === "couleur" ? Object.keys(COULEURS) : FORMATS;
    let all = v && !opts.includes(v) ? [v, ...opts] : opts; if (k === "couleur") all = ["", ...all];
    return `<label>${l}<select id="f_${k}">${all.map(o => `<option value="${esc(o)}"${o === v ? " selected" : ""}>${esc(o || "À préciser")}</option>`).join("")}</select></label>`;
  }
  if (k === "notes" || k === "degust" || k === "accords") return `<label class="full">${l}<textarea id="f_${k}">${esc(v)}</textarea></label>`;
  const t = ["millesime", "quantite", "debut", "fin"].includes(k) ? ' inputmode="numeric"' : k === "prix" || k === "note" ? ' inputmode="decimal"' : "";
  return `<label>${l}<input id="f_${k}"${t} value="${esc(v)}"></label>`;
}
const fill = o => $("fields").innerHTML = F.filter(([k]) => k !== "ajoute" && k !== "source").map(([k, l]) => field(k, l, o[k] ?? "")).join("");
function openDlg(m, r) {
  if (m === "photo" && !api?.aiImages) {
    if (api?.kind === "script") { window.open(URL_CLAUDE, "_blank", "noopener"); toast("L'ajout par photo se fait dans la version Claude de l'app."); }
    else toast("La lecture des photos n'est pas disponible ici.", true);
    return;
  }
  mode = m; editing = r || null; imgs = []; $("thumbs").innerHTML = ""; $("files").value = ""; $("read").disabled = true;
  $("photoBox").hidden = m !== "photo";
  $("dt").textContent = r ? "Modifier ce vin" : m === "photo" ? "Ajouter par photo" : "Ajouter un vin";
  fill(r || { lieu: filt.lieu || "Bruxelles", couleur: "Rouge", format: "Bouteille 75 cl", quantite: "1" });
  $("pnote").textContent = "Claude lit les photos et pré-remplit la fiche. Tu vérifies avant d'enregistrer.";
  $("dlg").showModal();
}
async function shrink(file) {
  const bmp = await createImageBitmap(file), s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise(res => c.toBlob(res, "image/jpeg", .85));
}
const LABEL_PROMPT = n => `Tu es sommelier. Ces ${n} photo(s) montrent la même bouteille de vin (étiquette, contre-étiquette, capsule). Extrais les informations et réponds UNIQUEMENT par un objet JSON avec ces clés (chaînes, vide si inconnu) :
domaine, cuvee, appellation, region (région viticole, ex. Bourgogne, Alsace, Bordeaux), pays, couleur (exactement une de : Rouge, Blanc, Rosé, Effervescent, Liquoreux, Orange), millesime (année sur 4 chiffres ou vide), cepages (séparés par des virgules ; déduis-les de l'appellation si l'étiquette ne les donne pas), format (une de : ${FORMATS.join(", ")}), debut et fin (années de la fenêtre de dégustation idéale), accords (trois idées de plats séparées par des virgules), notes (une phrase courte : classement, degré, mentions utiles ; écris « selon l'étiquette » si la fenêtre vient de l'étiquette, sinon « Fenêtre estimée »).`;
async function readLabels() {
  if (!api?.aiImages || !imgs.length) return;
  $("read").disabled = true; $("pnote").textContent = "Lecture des étiquettes…";
  try {
    const o = await api.readLabels(LABEL_PROMPT(imgs.length), imgs);
    const cur = readForm(); K.forEach(k => { if (o && o[k] != null && String(o[k]).trim() !== "" && k !== "lieu" && k !== "quantite") cur[k] = String(o[k]); });
    fill(cur); $("pnote").textContent = "Fiche pré-remplie. Vérifie et corrige avant d'enregistrer.";
  } catch (e) { $("pnote").textContent = e?.code === "not_granted" ? "Lecture des photos non autorisée pour cette page." : "La lecture a échoué. Réessaie ou remplis à la main."; }
  $("read").disabled = false;
}
function readForm() { const o = {}; K.forEach(k => { const el = $("f_" + k); o[k] = el ? el.value.trim() : (editing?.[k] ?? ""); }); return o; }
function toRow(o) {
  return K.map(k => {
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
  $("save").disabled = true;
  const was = editing;
  const ok = await guarded(async () => {
    if (was) { o.ajoute = was.ajoute; o.source = was.source; await api.update(was._row, toRow(o), expectOf(was)); }
    else await api.append(toRow(o));
  });
  $("save").disabled = false;
  if (ok) { $("dlg").close(); await load(); toast(was ? "Vin modifié." : "Vin ajouté au Google Sheet."); }
}

// ————— Bouteille bue —————
function openTaste(r) {
  tasting = r; $("twine").textContent = [r.domaine, r.cuvee, r.millesime].filter(Boolean).join(" · ");
  $("t_note").value = ""; $("t_txt").value = ""; $("t_date").value = today();
  $("tnote").textContent = qty(r) > 1 ? `Il restera ${plural(qty(r) - 1, "bouteille")} en cave.` : "C'était la dernière : le vin passera dans les Archives.";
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

// ————— Accords mets-vins —————
const SYN = { "viande rouge":["boeuf","agneau","gibier","daube","grillade","barbecue","pigeon","coq au vin","goulash","cassoulet","travers","burger","viandes grillees"], "viande blanche":["volaille","poulet","viandes blanches","porc","quiche","andouillette"], "volaille":["volaille","poulet","pigeon"], "poisson":["poisson","fruits de mer","crustace","huitre","bouillabaisse","sushi"], "fruits de mer":["fruits de mer","crustace","huitre","poisson"], "fromage":["fromage","comte","munster","chevre","roquefort","pate pressee"], "chocolat":["chocolat"], "dessert":["dessert","fruits","chocolat","melon"], "aperitif":["aperitif","gougere"], "epice":["epice","curry","thai","asiatique","tajine"], "asiatique":["asiatique","thai","curry","sushi"], "charcuterie":["charcuterie","andouillette","tarte flambee"] };
function localPair(dish) {
  const d = norm(dish); let terms = [];
  for (const k in SYN) if (d.includes(k)) terms = terms.concat(SYN[k]);
  terms = [...new Set(terms.concat(d.split(/[\s,]+/).filter(w => w.length > 3).map(w => w.replace(/s$/, ""))))];
  const sc = rows.filter(r => qty(r) > 0).map(r => { const a = norm(r.accords); const hit = terms.filter(t => a.includes(t)); return { r, n: hit.length, hit }; }).filter(x => x.n).sort((a, b) => b.n - a.n);
  return new Map(sc.slice(0, 8).map((x, i) => [x.r._row, { i, why: "Va avec : " + x.hit.slice(0, 2).join(", ") }]));
}
async function findPair(ev) {
  ev.preventDefault(); const dish = $("dish").value.trim(); if (!dish) { clearPair(); return; }
  view = "cave"; const key = norm(dish);
  if (pairCache[key]) { pair = pairCache[key]; showPair(dish); return; }
  $("dishGo").disabled = true;
  let m = null;
  if (api?.ai) {
    toast("Je cherche les vins qui vont avec « " + dish + " »…");
    const live = rows.filter(r => qty(r) > 0).map(r => ({ id: r._row, vin: [r.domaine, r.cuvee, r.appellation, r.couleur, r.millesime, r.cepages].filter(Boolean).join(" | "), accords: r.accords }));
    const prompt = `Tu es sommelier. Plat ou type de plat : « ${dish} ». Voici les vins disponibles (JSON) : ${JSON.stringify(live)}
Choisis les vins qui s'accordent bien avec ce plat (entre 1 et 8, du meilleur au moins bon ; aucun si rien ne va). Réponds UNIQUEMENT par un tableau JSON : [{"id": nombre, "why": "raison en 8 mots maximum"}].`;
    try { const a = await api.pair(prompt); if (Array.isArray(a)) { m = new Map(); a.forEach((x, i) => { if (rows.some(r => r._row === +x.id)) m.set(+x.id, { i, why: String(x.why || "") }); }); } } catch (e) { }
  }
  if (!m) m = localPair(dish);
  pair = pairCache[key] = m; $("dishGo").disabled = false; showPair(dish);
}
function showPair(dish) { $("dishX").hidden = false; toast(pair.size ? `${plural(pair.size, "vin")} conseillé${pair.size > 1 ? "s" : ""} avec « ${dish} », en tête de liste.` : `Aucun vin de la cave ne va vraiment avec « ${dish} ».`); render(); }
function clearPair() { pair = null; $("dish").value = ""; $("dishX").hidden = true; toast(""); render(); }

// ————— Réglages (version GitHub) —————
function openSettings() {
  $("s_url").value = localStorage.getItem("cave.url") || window.CAVE_CONFIG?.apiUrl || "";
  $("s_code").value = localStorage.getItem("cave.code") || "";
  $("snote").textContent = "Ces deux valeurs restent sur cet appareil.";
  $("sdlg").showModal();
}
async function saveSettings(ev) {
  ev.preventDefault();
  localStorage.setItem("cave.url", $("s_url").value.trim());
  localStorage.setItem("cave.code", $("s_code").value.trim());
  $("snote").textContent = "Connexion…";
  try { await api.call("ping"); $("sdlg").close(); load(); }
  catch (e) { $("snote").textContent = errText(e); }
}

// ————— Événements —————
$("sheetLink").href = URL_SHEET;
$("fcol").innerHTML += Object.keys(COULEURS).map(c => `<option>${esc(c)}</option>`).join("");
$("places").addEventListener("click", e => { const b = e.target.closest(".place"); if (!b) return; filt.lieu = filt.lieu === b.dataset.l ? "" : b.dataset.l; render(); });
$("active").addEventListener("click", e => { const b = e.target.closest("[data-clear]"); if (!b) return; filt[b.dataset.clear] = ""; render(); });
$("map").addEventListener("click", pickRegion);
$("reglist").addEventListener("click", pickRegion);
$("rows").addEventListener("click", e => {
  if (!api) return;
  const q = e.target.closest("[data-q]"); if (q) { setQty(+q.dataset.r, +q.dataset.q); return; }
  const b = e.target.closest("[data-b]"); if (b) { const r = rows.find(x => x._row === +b.dataset.b); if (r) openTaste(r); return; }
  const ed = e.target.closest("[data-e]"); if (ed) { const r = rows.find(x => x._row === +ed.dataset.e); if (r) openDlg("hand", r); }
});
["q", "fcol", "sort"].forEach(id => $(id).addEventListener("input", render));
$("tCave").addEventListener("click", () => { view = "cave"; render(); });
$("tArch").addEventListener("click", () => { view = "arch"; render(); });
$("dishF").addEventListener("submit", findPair);
$("dishX").addEventListener("click", clearPair);
$("addPhoto").addEventListener("click", () => openDlg("photo"));
$("addHand").addEventListener("click", () => openDlg("hand"));
$("settings").addEventListener("click", openSettings);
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
  if (window.CAVE_DEMO) { api = demoBackend(window.CAVE_DEMO); $("settings").hidden = true; return load(); }
  if (window.claude?.use) {
    let mcp = null, sample = null;
    try { const s = await window.claude.use("sample"); if (s) { const lim = await s.limits?.().catch(() => null); sample = (!lim || lim.images) ? s : null; } } catch (_) { }
    try { mcp = await window.claude.use("mcp"); } catch (_) { }
    if (mcp) { api = claudeBackend(mcp, sample); $("settings").hidden = true; return load(); }
  }
  api = scriptBackend();
  if (!localStorage.getItem("cave.code") || !(localStorage.getItem("cave.url") || window.CAVE_CONFIG?.apiUrl)) { $("sum").textContent = "Pas encore relié au Google Sheet."; openSettings(); return; }
  $("addPhoto").title = "S'ouvre dans la version Claude de l'app";
  load();
})();
})();
