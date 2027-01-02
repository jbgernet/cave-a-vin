/**
 * Cave à vin : serveur des caves partagées, sans Google Sheet.
 * Tourne sur l'offre gratuite de Cloudflare (Workers + base D1). Mise en route : voir le README.
 *
 * Chaque cave s'ouvre avec son propre code. Seule l'empreinte du code est gardée dans la base.
 * Le secret ADMIN_CODE ouvre la gestion des caves (page caves.html). Il ne doit jamais être dans le dépôt.
 */
const NCOL = 21; // mêmes colonnes A à U que le Google Sheet
const LISTES = ["ailleurs", "envies"], NCARNET = 14; // carnets : mêmes colonnes que CARNETS dans app.js
const LIEU = 0, QUANTITE = 10;
const MAX_VINS = 5000, MAX_TEXTE = 4000, MAX_CORPS = 100000, MAX_LIEUX = 20, MAX_NOM = 80;
const ADMIN_MIN = 12;
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // sans 0, O, 1, I ni L

// Erreur dont le message peut être renvoyé à l'app.
class Refus extends Error {}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (req.method !== "POST") return new Response(etat(env), { headers: { "Content-Type": "text/plain;charset=utf-8" } });
    let res;
    try {
      const corps = await req.text();
      if (corps.length > MAX_CORPS) throw new Refus("demande trop longue");
      let q; try { q = JSON.parse(corps); } catch (_) { throw new Refus("demande illisible"); }
      await preparer(env.DB);
      const action = String(q?.action || "");
      res = { ok: true, data: action.startsWith("admin.") ? await admin(env, action, q) : await cave(env.DB, action, q) };
    } catch (e) {
      if (!(e instanceof Refus)) console.error(e);
      res = { ok: false, error: e instanceof Refus ? e.message : "interne" };
    }
    return Response.json(res, { headers: { ...CORS, "Cache-Control": "no-store" } });
  },
};

// Page affichée quand on ouvre l'adresse du serveur : dit ce qu'il reste à régler.
function etat(env) {
  const manque = [];
  if (!env.DB) manque.push("la base (binding D1 nommé DB)");
  if (String(env.ADMIN_CODE || "").trim().length < ADMIN_MIN) manque.push("le code de gestion (secret ADMIN_CODE, " + ADMIN_MIN + " caractères au moins)");
  return manque.length ? "Cave à vin : il manque encore " + manque.join(" et ") + "." : "Cave à vin : le serveur est en ligne.";
}

// Crée les tables à la première demande : aucune étape manuelle à l'installation.
let pret = false;
async function preparer(db) {
  if (pret) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS caves (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, nom TEXT NOT NULL, lieux TEXT NOT NULL, cree TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS vins (id INTEGER PRIMARY KEY AUTOINCREMENT, cave INTEGER NOT NULL, valeurs TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1)"),
    db.prepare("CREATE INDEX IF NOT EXISTS vins_cave ON vins (cave)"),
    db.prepare("CREATE TABLE IF NOT EXISTS carnets (id INTEGER PRIMARY KEY AUTOINCREMENT, cave INTEGER NOT NULL, liste TEXT NOT NULL, valeurs TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1)"),
    db.prepare("CREATE INDEX IF NOT EXISTS carnets_cave ON carnets (cave, liste)"),
  ]);
  pret = true;
}

// ————— Une cave, ouverte par son code —————
async function cave(db, action, q) {
  const c = await db.prepare("SELECT id, nom, lieux FROM caves WHERE code = ?").bind(await empreinte(normaliser(q.token))).first();
  if (!c) throw new Refus("auth");
  switch (action) {
    case "ping":
      return "ok";
    case "info":
      return { nom: c.nom, lieux: JSON.parse(c.lieux) };
    case "list": {
      const { results } = await db.prepare("SELECT id, version, valeurs FROM vins WHERE cave = ? ORDER BY id").bind(c.id).all();
      return results.map(r => ({ id: r.id, version: r.version, valeurs: JSON.parse(r.valeurs) }));
    }
    case "append": {
      const r = await db.prepare("INSERT INTO vins (cave, valeurs) SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM vins WHERE cave = ?1) < ?3 RETURNING id, version").bind(c.id, ligne(q.values), MAX_VINS).first();
      if (!r) throw new Refus("cette cave est pleine (" + MAX_VINS + " vins)");
      return r;
    }
    // La version empêche d'écraser une modification faite entre-temps sur un autre appareil.
    case "update":
      return modifie(await db.prepare("UPDATE vins SET valeurs = ?, version = version + 1 WHERE id = ? AND cave = ? AND version = ? RETURNING id, version").bind(ligne(q.values), entier(q.id), c.id, entier(q.version)).first());
    case "qty":
      return modifie(await db.prepare(`UPDATE vins SET valeurs = json_set(valeurs, '$[${QUANTITE}]', ?), version = version + 1 WHERE id = ? AND cave = ? AND version = ? RETURNING id, version`).bind(String(entier(q.qty)), entier(q.id), c.id, entier(q.version)).first());
    case "delete":
      return modifie(await db.prepare("DELETE FROM vins WHERE id = ? AND cave = ? AND version = ? RETURNING id, version").bind(entier(q.id), c.id, entier(q.version)).first());
    case "cave":
      return reglerCave(db, c, q);
    // Vins bus ailleurs et envies.
    case "carnet.list": {
      const { results } = await db.prepare("SELECT id, version, valeurs FROM carnets WHERE cave = ? AND liste = ? ORDER BY id").bind(c.id, liste(q.liste)).all();
      return results.map(r => ({ id: r.id, version: r.version, valeurs: JSON.parse(r.valeurs) }));
    }
    case "carnet.append": {
      const r = await db.prepare("INSERT INTO carnets (cave, liste, valeurs) SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM carnets WHERE cave = ?1) < ?4 RETURNING id, version").bind(c.id, liste(q.liste), ligne(q.values, NCARNET), MAX_VINS).first();
      if (!r) throw new Refus("ce carnet est plein (" + MAX_VINS + " vins)");
      return r;
    }
    case "carnet.update":
      return modifie(await db.prepare("UPDATE carnets SET valeurs = ?, version = version + 1 WHERE id = ? AND cave = ? AND liste = ? AND version = ? RETURNING id, version").bind(ligne(q.values, NCARNET), entier(q.id), c.id, liste(q.liste), entier(q.version)).first());
    case "carnet.delete":
      return modifie(await db.prepare("DELETE FROM carnets WHERE id = ? AND cave = ? AND liste = ? AND version = ? RETURNING id, version").bind(entier(q.id), c.id, liste(q.liste), entier(q.version)).first());
  }
  throw new Refus("action inconnue");
}

function modifie(r) {
  if (!r) throw new Refus("moved");
  return r;
}

// lieux : [{ avant, nom }]. « avant » est l'ancien nom du lieu, pour que ses bouteilles suivent.
async function reglerCave(db, c, q) {
  const liste = (Array.isArray(q.lieux) ? q.lieux : []).map(l => ({ avant: texte(l?.avant), nom: texte(l?.nom) })).filter(l => l.nom);
  const lieux = [...new Set(liste.map(l => l.nom))];
  if (!lieux.length) throw new Refus("il faut au moins un lieu");
  if (lieux.length > MAX_LIEUX) throw new Refus(MAX_LIEUX + " lieux au maximum");
  const nom = nomDeCave(q.nom);
  const renommes = JSON.stringify(liste.filter(l => l.avant && l.avant !== l.nom).map(l => [l.avant, l.nom]));
  await db.batch([
    db.prepare("UPDATE caves SET nom = ?, lieux = ? WHERE id = ?").bind(nom, JSON.stringify(lieux), c.id),
    // Une seule requête pour tous les lieux : deux lieux peuvent échanger leurs noms.
    db.prepare(`UPDATE vins SET version = version + 1, valeurs = json_set(valeurs, '$[${LIEU}]',
        (SELECT json_extract(value, '$[1]') FROM json_each(?1) WHERE json_extract(value, '$[0]') = json_extract(vins.valeurs, '$[${LIEU}]') LIMIT 1))
      WHERE cave = ?2 AND json_extract(valeurs, '$[${LIEU}]') IN (SELECT json_extract(value, '$[0]') FROM json_each(?1))`).bind(renommes, c.id),
  ]);
  return { nom, lieux };
}

// ————— Gestion des caves, réservée au code ADMIN_CODE —————
async function admin(env, action, q) {
  const attendu = String(env.ADMIN_CODE || "").trim(), db = env.DB;
  if (attendu.length < ADMIN_MIN) throw new Refus("setup");
  if (await empreinte(String(q.token || "").trim()) !== await empreinte(attendu)) throw new Refus("auth");
  switch (action) {
    case "admin.list":
      return (await db.prepare(`SELECT c.id, c.nom, c.cree, COALESCE(SUM(CAST(json_extract(v.valeurs, '$[${QUANTITE}]') AS INTEGER)), 0) AS bouteilles
        FROM caves c LEFT JOIN vins v ON v.cave = c.id GROUP BY c.id ORDER BY c.nom COLLATE NOCASE`).all()).results;
    case "admin.create": {
      const nom = nomDeCave(q.nom), code = nouveauCode();
      await db.prepare("INSERT INTO caves (code, nom, lieux, cree) VALUES (?, ?, ?, ?)").bind(await empreinte(normaliser(code)), nom, JSON.stringify(["Maison"]), new Date().toISOString()).run();
      return { nom, code };
    }
    case "admin.code": {
      const code = nouveauCode();
      const c = await db.prepare("UPDATE caves SET code = ? WHERE id = ? RETURNING nom").bind(await empreinte(normaliser(code)), entier(q.id)).first();
      if (!c) throw new Refus("cave introuvable");
      return { nom: c.nom, code };
    }
    case "admin.delete":
      await db.batch([
        db.prepare("DELETE FROM vins WHERE cave = ?").bind(entier(q.id)),
        db.prepare("DELETE FROM carnets WHERE cave = ?").bind(entier(q.id)),
        db.prepare("DELETE FROM caves WHERE id = ?").bind(entier(q.id)),
      ]);
      return true;
  }
  throw new Refus("action inconnue");
}

// ————— Outils —————
const texte = v => String(v ?? "").trim().slice(0, MAX_NOM);
const normaliser = c => String(c ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

function nomDeCave(v) {
  const nom = texte(v);
  if (!nom) throw new Refus("il faut un nom");
  return nom;
}

function entier(v) {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 0) throw new Refus("nombre invalide");
  return n;
}

function liste(v) {
  if (!LISTES.includes(v)) throw new Refus("liste inconnue");
  return v;
}

function ligne(values, n = NCOL) {
  if (!Array.isArray(values)) throw new Refus("valeurs invalides");
  const v = Array.from({ length: n }, (_, i) => String(values[i] ?? ""));
  if (v.some(x => x.length > MAX_TEXTE)) throw new Refus("texte trop long (" + MAX_TEXTE + " caractères au maximum par case)");
  return JSON.stringify(v);
}

async function empreinte(s) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// CAVE-XXXX-XXXX-XXXX-XXXX : 16 caractères tirés au hasard, soit environ 79 bits.
function nouveauCode() {
  let s = "";
  while (s.length < 16) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 248 && s.length < 16) s += ALPHABET[b % 31];
  return "CAVE-" + s.match(/.{4}/g).join("-");
}
