// Les llistes del panell d'admin: el que hi ha darrere de cada xifra (GET /api/admin/llista/<nom>?..., vegeu admin.ts).
// Cadascuna compta exactament el mateix que la xifra que hi porta. Aquí es filtra, s'ordena i es dona una pàgina de PER files.
// Mai no hi surt cap etiqueta, comentari, valoració ni missatge entre amics.
//
//   període    dies=7 (dies sencers, en UTC, amb el d'avui) | dia=2026-12-30 | des= i fins= | hores=24 (només amb hora exacta)
//   filtres    els de cada llista (FILTRES); un valor que no és a la seva llista és un error
//   cerca      nom, usuari o correu de la persona, o el text de la fila
//   ordre, dir una de les columnes d'`ordre`; dir=asc|desc.   pag: des de l'1
//
// El SQL es munta només amb els fragments fixos d'aquí; tot el que arriba de fora es comprova i va com a paràmetre.
import { invitacions } from "./ajustos";
import { db, DELETED_EMAIL_DOMAIN } from "./auth";
import { copies } from "./copies";
import { dayStart, daysAgo, MAIL_KINDS, MAIL_STATE } from "./correu";
import { connectades } from "./directe";
import { FOODS } from "./menjars";
const Noms = require("./public/js/noms.js") as Record<"amb" | "de" | "a", (nom: string, genere: string | null) => string>;

const PER = 25, DIA = 86_400_000;
type Valor = string | number;
type Tros = { sql: string; args: Valor[] };
type Fila = Record<string, unknown>;
class Dolent extends Error {}

// ---- les persones ----
const totes = db.query<{ id: string; nom: string; usuari: string | null; correu: string; genere: string | null }, []>("SELECT id, name AS nom, username AS usuari, email AS correu, gender AS genere FROM user");
const net = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function gent() {
  const l = totes.all().filter((u) => !u.correu.endsWith("@" + DELETED_EMAIL_DOMAIN)).sort((a, b) => a.nom.localeCompare(b.nom, "ca"));
  const per = new Map(l.map((u) => [u.id, u]));
  return {
    ordre: JSON.stringify(l.map((u) => u.id)), per,
    troben: (text: string) => JSON.stringify(l.filter((u) => net(`${u.nom} ${u.usuari ?? ""} ${u.correu}`).includes(text)).map((u) => u.id)),
    qui: (id: unknown) => { const u = per.get(id as string); return u ? { id: u.id, nom: u.nom || u.correu, usuari: u.usuari, correu: u.correu } : null; },
  };
}

// ---- el que arriba de l'adreça ----
const esDia = (v: string) => /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(dayStart(v)) && new Date(dayStart(v)).toISOString().slice(0, 10) === v;
function enter(v: string, max: number) { if (!/^\d{1,15}$/.test(v) || Number(v) < 1 || Number(v) > max) throw new Dolent("No és vàlid: " + v.slice(0, 20)); return Number(v); }
// el període, com a condició sobre una columna. ms: una hora exacta; dia: un text que comença amb AAAA-MM-DD, en UTC
function quan(p: URLSearchParams, col: string, tipus: "ms" | "dia", ara: number): Tros[] {
  const v = (k: string) => { const x = p.get(k) ?? ""; if (x && !esDia(x)) throw new Dolent("La data no és vàlida"); return x; };
  if (p.get("hores")) {
    if (tipus !== "ms") throw new Dolent("Aquesta llista va per dies");
    return [{ sql: `${col} >= ?`, args: [ara - enter(p.get("hores")!, 9000) * 3_600_000] }];
  }
  const dia = v("dia"), des = dia || v("des") || (p.get("dies") ? daysAgo(enter(p.get("dies")!, 3660) - 1, ara) : ""), fins = dia || v("fins");
  const c = tipus === "ms" ? col : `substr(${col}, 1, 10)`;
  return [...(des ? [{ sql: `${c} >= ?`, args: [tipus === "ms" ? dayStart(des) : des] }] : []),
    ...(fins ? [tipus === "ms" ? { sql: `${c} < ?`, args: [dayStart(fins) + DIA] } : { sql: `${c} <= ?`, args: [fins] }] : [])];
}
const ID = /^[\w-]{1,64}$/;
// un filtre: la condició i, si és d'una llista tancada, els seus valors
function es(p: URLSearchParams, clau: string, sql: string, valors?: readonly string[]): Tros[] {
  const v = p.get(clau);
  if (!v) return [];
  if (valors ? !valors.includes(v) : v.length > 64) throw new Dolent("El filtre no és vàlid");
  return [{ sql, args: [v] }];
}
const usuari = (p: URLSearchParams, col: string) => { const v = p.get("usuari"); if (v && !ID.test(v)) throw new Dolent("Aquest usuari no és vàlid"); return es(p, "usuari", `${col} = ?`); };
const on = (...t: Tros[][]): Tros => { const l = t.flat(); return { sql: l.length ? " WHERE " + l.map((x) => x.sql).join(" AND ") : "", args: l.flatMap((x) => x.args) }; };
const cond = (sql: string, ...args: Valor[]): Tros[] => [{ sql, args }];

// ---- les llistes ----
export const ACCIONS = ["registre", "recupera", "reenvia", "canvi", "entra"] as const, MOTIUS = ["limit", "parany", "ban", "temporal", "contrasenya", "sense-confirmar", "suspes"] as const;
const PLAT = "COALESCE('s' || sessioId, id)";   // (una sessió és un sol plat)
type Llista = {
  base: (p: URLSearchParams, ara: number) => Tros;       // un SELECT; uid i uid2: les persones de la fila
  ordre: readonly string[];                              // les columnes per ordenar (la primera, per defecte); "qui" i "admin": pel nom
  text?: readonly string[];                              // on més es busca
  n?: (p: URLSearchParams, ara: number) => Tros;         // el total de plats, si no és la suma de les files (cal el uid)
  fila: (x: any, qui: ReturnType<typeof gent>) => Fila;
};
const enJson = (l: unknown[], cols: string): Tros => ({ sql: `SELECT ${cols} FROM json_each(?)`, args: [JSON.stringify(l)] });
const j = (c: string) => `json_extract(value, '$.${c}') AS ${c}`;
const plats = (p: URLSearchParams, ara: number) => on(cond("endedAt IS NOT NULL"), quan(p, "startedAt", "ms", ara), usuari(p, "userId"), es(p, "plat", "food = ?", FOODS));
const perDies = (p: URLSearchParams) => { const v = p.get("vista") || "persones"; if (v !== "persones" && v !== "dies") throw new Dolent("Aquesta vista no hi és"); return v === "dies"; };

export const LLISTES: Record<string, Llista> = {
  entrades: { ordre: ["dia", "qui", "n"],
    base: (p, ara) => {
      const w = on(quan(p, "day", "dia", ara), usuari(p, "userId"));
      return { sql: perDies(p) ? `SELECT userId AS uid, day AS dia, 1 AS n, NULL AS dies FROM activity${w.sql}` : `SELECT userId AS uid, MAX(day) AS dia, COUNT(*) AS n, GROUP_CONCAT(day) AS dies FROM activity${w.sql} GROUP BY userId`, args: w.args };
    },
    fila: (x, g) => ({ qui: g.qui(x.uid), dia: x.dia, ...(x.dies && { n: x.n, dies: x.dies.split(",").sort() }) }) },
  nous: { ordre: ["at", "qui", "confirmat"],
    base: (p, ara) => { const w = on(cond(`email NOT LIKE '%@${DELETED_EMAIL_DOMAIN}'`), quan(p, "createdAt", "dia", ara), usuari(p, "id"), es(p, "confirmat", "emailVerified = (? = 'si')", ["si", "no"])); return { sql: `SELECT id AS uid, createdAt AS at, emailVerified AS confirmat FROM user${w.sql}`, args: w.args }; },
    fila: (x, g) => ({ qui: g.qui(x.uid), at: new Date(x.at).getTime(), confirmat: !!x.confirmat }) },
  hores: { ordre: ["dia", "qui", "ms", "n"],
    base: (p, ara) => { const w = plats(p, ara); return { sql: `SELECT userId AS uid, strftime('%Y-%m-%d', startedAt / 1000, 'unixepoch') AS dia, SUM(endedAt - startedAt) AS ms, COUNT(DISTINCT ${PLAT}) AS n FROM timer${w.sql} GROUP BY userId, dia`, args: w.args }; },
    // (un plat continuat un altre dia surt als dos dies, però al total només compta un cop)
    n: (p, ara) => { const w = plats(p, ara); return { sql: `SELECT DISTINCT userId AS uid, ${PLAT} AS plat FROM timer${w.sql}`, args: w.args }; },
    fila: (x, g) => ({ qui: g.qui(x.uid), dia: x.dia, ms: x.ms, n: x.n }) },
  tenen: { ordre: ["at", "qui", "n", "ms"],
    base: (p) => {
      if (!p.get("plat")) throw new Dolent("Falta el plat");
      const w = on(es(p, "plat", "r.food = ?", FOODS), usuari(p, "r.userId"));
      return { sql: `SELECT r.userId AS uid, MIN(r.unlockedAt, COALESCE(MIN(t.startedAt), r.unlockedAt)) AS at, COUNT(DISTINCT COALESCE('s' || t.sessioId, t.id)) AS n, COALESCE(SUM(t.endedAt - t.startedAt), 0) AS ms
        FROM unlocked_food r LEFT JOIN timer t ON t.userId = r.userId AND t.food = r.food AND t.endedAt IS NOT NULL${w.sql} GROUP BY r.userId, r.food`, args: w.args };
    },
    fila: (x, g) => ({ qui: g.qui(x.uid), at: x.at, n: x.n, ms: x.ms }) },
  correus: { ordre: ["at", "tipus", "a", "estat"], text: ["a"],
    base: (p, ara) => {
      const u = usuari(p, "m.userId").flatMap((t) => [{ sql: `(${t.sql} OR (m.userId IS NULL AND m.toEmail <> '' AND m.toEmail = (SELECT lower(email) FROM user WHERE id = ?)))`, args: [...t.args, ...t.args] }]);
      const w = on(quan(p, "m.at", "ms", ara), u, es(p, "tipus", "m.kind = ?", MAIL_KINDS), es(p, "estat", `${MAIL_STATE} = ?`, ["enviat", "retingut", "falla"]));
      return { sql: `SELECT m.id, m.at, m.kind AS tipus, m.toEmail AS a, ${MAIL_STATE} AS estat, COALESCE(m.response, m.failed) AS resposta FROM mail_log m${w.sql}`, args: w.args };
    },
    fila: (x) => ({ id: x.id, at: x.at, tipus: x.tipus, a: x.a, estat: x.estat, resposta: x.resposta }) },
  intents: { ordre: ["at", "accio", "motiu", "ip"], text: ["ip"],
    base: (p, ara) => { const w = on(cond("outcome <> 'ok'"), quan(p, "at", "ms", ara), es(p, "ip", "ip = ?"), es(p, "accio", "action = ?", ACCIONS), es(p, "motiu", "outcome = ?", MOTIUS));
      return { sql: `SELECT id, at, ip, action AS accio, outcome AS motiu, EXISTS (SELECT 1 FROM ip_ban b WHERE b.ip = auth_attempt.ip AND b.until > ?) AS bloquejada FROM auth_attempt${w.sql}`, args: [ara, ...w.args] }; },
    fila: (x) => ({ at: x.at, accio: x.accio, motiu: x.motiu, ip: x.ip, bloquejada: !!x.bloquejada }) },
  ips: { ordre: ["at", "ip", "reason", "until", "intents"], text: ["ip", "reason"],
    base: (_, ara) => ({ sql: "SELECT ip, until, reason, at, (SELECT COUNT(*) FROM auth_attempt a WHERE a.ip = ip_ban.ip AND a.outcome <> 'ok') AS intents FROM ip_ban WHERE until > ?", args: [ara] }),
    fila: (x) => ({ ip: x.ip, reason: x.reason, at: x.at, until: x.until, intents: x.intents }) },
  connectades: { ordre: ["at", "qui", "on", "pagines"], text: ["on"],
    base: () => enJson(connectades().map((c) => ({ uid: c.uid, pagines: c.pagines, at: c.at, on: [...new Set(c.uas.map((u) => (u === "API" ? "un programa (API)" : dispositiu(u))))].join("; ") })), ["uid", "pagines", "at"].map(j).join(", ") + `, json_extract(value, '$.on') AS "on"`),
    fila: (x, g) => ({ qui: g.qui(x.uid), on: x.on, pagines: x.pagines, at: x.at }) },
  android: { ordre: ["vista", "qui", "at"],
    base: () => ({ sql: "SELECT userId AS uid, MIN(createdAt) AS at, MAX(updatedAt) AS vista FROM session WHERE userAgent LIKE '%ReheatedNachosAndroid/%' GROUP BY userId", args: [] }),
    fila: (x, g) => ({ qui: g.qui(x.uid), at: new Date(x.at).getTime(), vista: new Date(x.vista).getTime() }) },
  peticions: { ordre: ["dia", "clau", "qui", "n"], text: ["clau"],
    base: (p, ara) => { if (p.get("clau")) enter(p.get("clau")!, Number.MAX_SAFE_INTEGER); const w = on(quan(p, "s.day", "dia", ara), es(p, "clau", "s.keyId = CAST(? AS INTEGER)"), usuari(p, "k.userId")); return { sql: `SELECT s.day AS dia, s.n, k.name AS clau, k.userId AS uid FROM api_us s JOIN api_key k ON k.id = s.keyId${w.sql}`, args: w.args }; },
    fila: (x, g) => ({ dia: x.dia, clau: x.clau, qui: g.qui(x.uid), n: x.n }) },
  errors: { ordre: ["at"], text: ["text"],
    base: (p, ara) => { const w = on(quan(p, "at", "ms", ara)); return { sql: `SELECT id, at, text FROM error_log${w.sql}`, args: w.args }; },
    fila: (x) => ({ at: x.at, text: x.text }) },
  copies: { ordre: ["at", "nom", "mida"], text: ["nom"], base: () => enJson(copies(), ["nom", "at", "mida"].map(j).join(", ")), fila: (x) => ({ nom: x.nom, at: x.at, mida: x.mida }) },
  accions: { ordre: ["at", "admin", "text"], text: ["text"],
    base: (p, ara) => { const w = on(quan(p, "at", "ms", ara), es(p, "admin", "adminId = ?"), usuari(p, "userId")); return { sql: `SELECT id, at, adminId AS uid, userId AS uid2, text FROM admin_log${w.sql}`, args: w.args }; },
    // "{u}" és el nom d'algú: qui i com se'n diu ("del Pau", "a la Maia")
    fila: (x, g) => {
      const u = g.per.get(x.uid2), [, abans, prep] = /^(.*?)(de |a )?\{u\}$/.exec(x.text) ?? [, x.text, ""], hiEs = x.text.includes("{u}");
      if (!hiEs || !u) return { at: x.at, admin: g.qui(x.uid), text: x.text.replace("de {u}", "d'algú que ja no hi és").replace("{u}", "algú que ja no hi és"), qui: null };
      return { at: x.at, admin: g.qui(x.uid), text: abans, qui: { ...g.qui(x.uid2)!, com: Noms[prep === "de " ? "de" : prep === "a " ? "a" : "amb"](u.nom || u.correu, u.genere) } };
    } },
  invitacions: { ordre: ["at", "until"], base: (_, ara) => enJson(invitacions(ara), ["at", "until"].map(j).join(", ")), fila: (x) => ({ at: x.at, until: x.until }) },
  amics: { ordre: ["qui", "at"],
    base: (p) => { const u = p.get("usuari") ?? ""; if (!ID.test(u)) throw new Dolent("Falta l'usuari"); return { sql: "SELECT CASE userA WHEN ?1 THEN userB ELSE userA END AS uid, createdAt AS at FROM friendship WHERE ?1 IN (userA, userB)".replaceAll("?1", "?"), args: [u, u] }; },
    fila: (x, g) => ({ qui: g.qui(x.uid), at: x.at }) },
};
const AMB_GENT = (nom: string) => !["correus", "intents", "ips", "errors", "copies", "invitacions"].includes(nom);

// "Firefox, Linux", "app d'Android"
export function dispositiu(ua: string | null): string {
  if (!ua) return "desconegut";
  if (ua.includes("ReheatedNachosAndroid/")) return "app d'Android";
  const nav = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\/|FxiOS/.test(ua) ? "Firefox" : /Chrome\/|CriOS/.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "un altre navegador";
  const sistema = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  return nav + (sistema ? ", " + sistema : "");
}
export const quiEs = (id: string | null) => (id ? gent().qui(id) : null);

// una pàgina d'una llista, o el text de l'error
export function llista(nom: string, p: URLSearchParams, ara = Date.now()): { total: number; ms: number; n: number; pag: number; per: number; files: Fila[] } | string {
  if (!Object.hasOwn(LLISTES, nom)) return "Aquesta llista no hi és";
  const L = LLISTES[nom]!, g = gent(), perNom = AMB_GENT(nom);
  try {
    const base = L.base(p, ara), ordre = p.get("ordre") || L.ordre[0]!, dir = p.get("dir") || (ordre === "qui" ? "asc" : "desc");
    if (!L.ordre.includes(ordre) || (dir !== "asc" && dir !== "desc")) throw new Dolent("Aquest ordre no hi és");
    const cerca = net((p.get("cerca") ?? "").trim()).replace(/^@/, "");
    if (cerca.length > 100) throw new Dolent("El text és massa llarg");
    // la cerca: la persona (o l'altra persona de la fila) o el text. El % i el _ es busquen tal qual
    const uids = perNom ? ["uid", ...(nom === "accions" ? ["uid2"] : [])] : [], like = "%" + cerca.replace(/[\\%_]/g, "\\$&") + "%";
    const w: Tros = !cerca ? { sql: "", args: [] } : { sql: " WHERE (" + [...uids.map((u) => `${u} IN (SELECT value FROM json_each(?))`), ...(L.text ?? []).map((c) => `lower("${c}") LIKE ? ESCAPE '\\'`)].join(" OR ") + ")",
      args: [...uids.map(() => g.troben(cerca)), ...(L.text ?? []).map(() => like)] };
    if (cerca && w.args.length === 0) throw new Dolent("Aquí no s'hi pot buscar");
    const cols = new Set(["ms", "n"].filter((c) => L.ordre.includes(c)));
    const suma = db.query<{ total: number; ms: number; n: number }, Valor[]>(`SELECT COUNT(*) AS total, ${cols.has("ms") ? "COALESCE(SUM(ms), 0)" : 0} AS ms, ${cols.has("n") ? "COALESCE(SUM(n), 0)" : 0} AS n FROM (${base.sql})${w.sql}`).get(...base.args, ...w.args)!;
    if (L.n) { const b = L.n(p, ara); suma.n = db.query<{ n: number }, Valor[]>(`SELECT COUNT(*) AS n FROM (${b.sql})${w.sql}`).get(...b.args, ...w.args)!.n; }
    const pag = Math.min(p.get("pag") ? enter(p.get("pag")!, 1e9) : 1, Math.ceil(suma.total / PER) || 1);
    // (pel nom: la posició de la persona a la llista ordenada; qui ja no hi és, al final)
    const nomDe = ordre === "qui" || ordre === "admin", columna = nomDe ? "o.pos IS NULL, o.pos" : `b."${ordre}"`;
    const segon = L.ordre[0] !== ordre && !["qui", "admin"].includes(L.ordre[0]!) ? `, b."${L.ordre[0]}" DESC` : "";
    const files = db.query<Fila, Valor[]>(`SELECT b.* FROM (SELECT * FROM (${base.sql})${w.sql}) b${nomDe ? " LEFT JOIN (SELECT value AS id, key AS pos FROM json_each(?)) o ON o.id = b.uid" : ""}
      ORDER BY ${columna} ${dir === "asc" ? "ASC" : "DESC"}${segon}${["correus", "intents", "errors", "accions"].includes(nom) ? `, b.id ${dir === "asc" && !segon ? "ASC" : "DESC"}` : perNom ? ", b.uid" : ""} LIMIT ${PER} OFFSET ?`)
      .all(...base.args, ...w.args, ...(nomDe ? [g.ordre] : []), (pag - 1) * PER);
    return { ...suma, pag, per: PER, files: files.map((x) => L.fila(x, g)) };
  } catch (e) { if (e instanceof Dolent) return e.message; throw e; }
}
