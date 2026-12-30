// L'API pública: /app/api/v1/..., per fer servir reheated nachos des d'altres programes (o d'un microones de debò).
// La documentació és a public/api.html (/app/api): si canvia res d'aquí, s'ha de canviar allà.
//
// - Cada persona es fa les seves claus a la configuració. Una clau és com una contrasenya: només se'n desa el hash i només
//   s'ensenya un cop. Pot ser de només llegir o de llegir i fer canvis, i es pot esborrar quan es vulgui.
// - Amb una clau es pot fer el mateix que a l'app amb els plats, el rebost, els preferits i els amics, amb els mateixos límits i
//   comprovacions: aquí només es tradueixen les peticions a les funcions de sempre. No es pot tocar el compte (correu,
//   contrasenya, foto, configuració, claus), ni entrar al panell d'admin.
// - Els noms i les formes de la v1 no han de canviar: n'hi ha programes que en depenen. Afegir-hi camps, sí.
import { createHash, randomBytes } from "node:crypto";
import { actiu, limit } from "./ajustos";
import { auth, db, DEMO_EMAIL } from "./auth";
import { canvia, flux } from "./directe";
import { deTemporada, disponible, FOODS, NOMS, plats, temporadaDe } from "./menjars";
import { advance, nextBlock, planOf, reopen, takeBreak } from "./pomodoro";
import { avatarFor, avisaAmics, friendsApi, settingsApi, type Me } from "./social";
import type { Eines, Item } from "./server";
import type { Resposta } from "./sincro";

db.exec(`
  CREATE TABLE IF NOT EXISTS api_key (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    userId     TEXT    NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    name       TEXT    NOT NULL,
    hash       TEXT    NOT NULL UNIQUE,     -- sha256 of the key
    hint       TEXT    NOT NULL,            -- its last characters, to tell them apart
    canWrite   INTEGER NOT NULL,
    createdAt  INTEGER NOT NULL,
    lastUsedAt INTEGER
  );
  CREATE INDEX IF NOT EXISTS api_key_user ON api_key (userId);
  -- quantes peticions fa cada clau al dia (UTC), per al panell d'admin
  CREATE TABLE IF NOT EXISTS api_us (
    keyId INTEGER NOT NULL REFERENCES api_key(id) ON DELETE CASCADE,
    day   TEXT    NOT NULL,
    n     INTEGER NOT NULL,
    PRIMARY KEY (keyId, day)
  );
`);
const MAX_NAME = 50;                     // (quantes claus i quantes peticions per minut: ajustos.ts)
const MAX_STREAMS = 4;                   // connexions en directe d'una persona amb claus
const USED_EVERY_MS = 60_000;            // (no cal escriure a la base de dades a cada petició)

type Key = { id: number; name: string; hint: string; canWrite: number; createdAt: number; lastUsedAt: number | null };
type Owner = Me & { username: string | null; mustChangePassword: number; suspes: number };
const q = {
  keys: db.query<Key, [string]>("SELECT id, name, hint, canWrite, createdAt, lastUsedAt FROM api_key WHERE userId = ? ORDER BY createdAt, id"),
  add: db.query<null, [string, string, string, string, number, number]>("INSERT INTO api_key (userId, name, hash, hint, canWrite, createdAt) VALUES (?, ?, ?, ?, ?, ?)"),
  remove: db.query<{ id: number }, [number, string]>("DELETE FROM api_key WHERE id = ? AND userId = ? RETURNING id"),
  byHash: db.query<Key & { userId: string }, [string]>("SELECT id, userId, name, hint, canWrite, createdAt, lastUsedAt FROM api_key WHERE hash = ?"),
  used: db.query<null, [number, number]>("UPDATE api_key SET lastUsedAt = ? WHERE id = ?"),
  owner: db.query<Owner, [string]>("SELECT id, name, username, email, mustChangePassword, suspes FROM user WHERE id = ?"),
  us: db.query<null, [number, string]>("INSERT INTO api_us (keyId, day, n) VALUES (?, ?, 1) ON CONFLICT (keyId, day) DO UPDATE SET n = n + 1"),
};
const hashOf = (key: string) => createHash("sha256").update(key).digest("hex");
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
async function readBody(req: Request): Promise<Record<string, unknown>> {
  try { const b = await req.json(); return b && typeof b === "object" && !Array.isArray(b) ? b as Record<string, unknown> : {}; } catch { return {}; }
}

// ---- les claus, des de la configuració (amb la sessió) ----
const llista = (userId: string) => q.keys.all(userId).map((k) => ({ ...k, canWrite: !!k.canWrite }));
export async function clausApi(req: Request, path: string): Promise<Response> {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return json({ error: "No has iniciat sessió" }, 401);
  const u = session.user as typeof session.user & { mustChangePassword?: boolean };
  if (u.mustChangePassword) return json({ error: "Abans has de canviar la contrasenya" }, 403);
  if (u.email === DEMO_EMAIL) return json({ error: "Al compte demo no hi ha claus" }, 403);
  if (req.method === "GET" && path === "/api/account/keys") return json(llista(u.id));
  if (req.method === "POST" && path === "/api/account/keys") {
    const body = await readBody(req);
    const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
    if (!name || name.length > MAX_NAME) return json({ error: `La clau ha de tenir un nom (com a molt, de ${MAX_NAME} caràcters)` }, 400);
    if (typeof body.canWrite !== "boolean") return json({ error: "Falta dir què pot fer la clau" }, 400);
    if (q.keys.all(u.id).length >= limit("claus")) return json({ error: `Com a molt ${limit("claus")} claus: esborra'n alguna que no facis servir` }, 400);
    const key = "rn_" + randomBytes(24).toString("base64url");
    q.add.run(u.id, name, hashOf(key), key.slice(-4), +body.canWrite, Date.now());
    return json({ key, keys: llista(u.id) }, 201);
  }
  const m = path.match(/^\/api\/account\/keys\/(\d{1,15})\/delete$/);
  if (req.method === "POST" && m) return q.remove.get(Number(m[1]), u.id) ? json(llista(u.id)) : json({ error: "No s'ha trobat la clau" }, 404);
  return json({ error: "No trobat" }, 404);
}

// ---- la v1 ----
// (es pot fer servir des de qualsevol web: no hi ha galetes, només la clau)
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, PATCH, DELETE",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-expose-headers": "retry-after",
  "access-control-max-age": "86400",
};
function ambCors(r: Response): Response { for (const [k, v] of Object.entries(CORS)) r.headers.set(k, v); return r; }
const falla = (error: string, status: number) => json({ error }, status);

const fetes = new Map<string, { n: number; fins: number }>();
function massa(userId: string, now = Date.now()): number {
  let f = fetes.get(userId);
  if (!f || f.fins <= now) {
    if (fetes.size > 1000) for (const [k, v] of fetes) if (v.fins <= now) fetes.delete(k);
    fetes.set(userId, f = { n: 0, fins: now + 60_000 });
  }
  return ++f.n > limit("apiMinut") ? Math.ceil((f.fins - now) / 1000) : 0;
}
const fluxos = new Map<string, number>();

export async function apiV1(req: Request, path: string, e: Eines): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try { return ambCors(await respon(req, path.replace(/\/$/, "") || "/", e)); }
  catch (err) { console.error("api:", err); return ambCors(falla("Hi ha hagut un error", 500)); }
}

async function respon(req: Request, path: string, e: Eines): Promise<Response> {
  if (!actiu("api")) return falla("Ara l'API està aturada", 503);
  const key = /^Bearer\s+(rn_[\w-]{32})$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  const k = key ? q.byHash.get(hashOf(key)) : null, u = k && q.owner.get(k.userId);
  if (!k || !u) return falla("Falta la clau, o no és vàlida. Cal la capçalera Authorization: Bearer rn_...", 401);
  if (u.suspes) return falla("Aquest compte està suspès", 403);
  if (u.mustChangePassword) return falla("Abans has de canviar la contrasenya a l'app", 403);
  const now = Date.now(), espera = massa(u.id, now);
  q.us.run(k.id, new Date(now).toISOString().slice(0, 10));
  if (espera) { const r = falla(`Massa peticions: com a molt ${limit("apiMinut")} per minut`, 429); r.headers.set("retry-after", String(espera)); return r; }
  if (now - (k.lastUsedAt ?? 0) > USED_EVERY_MS) q.used.run(now, k.id);
  const llegir = req.method === "GET";
  if (!llegir && !k.canWrite) return falla("Aquesta clau només pot llegir", 403);
  const qui: Me = { id: u.id, email: u.email.toLowerCase(), name: u.name }, params = new URL(req.url).searchParams;

  if (llegir && path === "/events") {
    const seus = fluxos.get(u.id) ?? 0;
    if (seus >= MAX_STREAMS) return falla("Massa connexions obertes", 429);
    fluxos.set(u.id, seus + 1);
    req.signal.addEventListener("abort", () => { const n = (fluxos.get(u.id) ?? 1) - 1; if (n > 0) fluxos.set(u.id, n); else fluxos.delete(u.id); }, { once: true });
    return flux(req, u.id, true);
  }
  if (llegir && path === "/me") {
    const c = await (await settingsApi(req, qui)).json() as Record<string, unknown>;
    return json({ id: u.id, name: u.name, username: u.username, color: c.theme, colorDark: c.themeDark || null, doNotDisturb: c.dnd, key: { name: k.name, canWrite: !!k.canWrite } });
  }
  if (req.method === "POST" && path === "/me/do-not-disturb") {
    const { on } = await readBody(req);
    if (typeof on !== "boolean") return falla('Falta "on": true o false', 400);
    if (on && !estat(u.id, e, now).food) return falla("Només es pot activar mentre s'escalfa un plat", 409);
    const c = await (await settingsApi(ambCos(req, { dnd: on }), qui)).json() as Record<string, unknown>;
    return json({ doNotDisturb: c.dnd });
  }
  if (path === "/timer" || path.startsWith("/timer/")) return timer(req, path, u.id, e, now);
  if (path === "/dishes" || path.startsWith("/dishes/")) return dishes(req, path, params, u.id, e, now);
  if (llegir && path === "/stats") return stats(params, u.id, e, now);
  if (llegir && path === "/pantry") return json({ foods: pantry(e.rebost(u.id), now) });
  if (path === "/favourites" || /^\/favourites\/\d+$/.test(path)) {
    const id = path.split("/")[2];
    if (req.method === "DELETE" && id) return preferits(await e.recipes(ambCos(req, {}), `/api/recipes/${id}/delete`, u.id));
    if (!id && (llegir || req.method === "POST")) return preferits(await e.recipes(req, "/api/recipes", u.id));
    return falla("No trobat", 404);
  }
  if (path === "/friends" || path.startsWith("/friends/") || path === "/drawings" || path.startsWith("/drawings/")) return friends(req, path, params, qui, now);
  return falla("No trobat", 404);
}
const ambCos = (req: Request, cos: unknown) => new Request(req.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cos) });
function haCanviat(userId: string) { canvia(userId, "plats"); avisaAmics(userId); }
const error = (r: Resposta) => falla((r.data as { error?: string }).error ?? "No s'ha pogut fer", r.status);

// ---- el plat que s'escalfa ----
function estat(userId: string, e: Eines, now: number) {
  advance(userId, now);
  const r = e.running(userId), p = planOf(userId);
  const buit = { now, state: "idle", mode: null, food: null, label: null, comment: null, startedAt: null, elapsedMs: 0, targetMs: null, remainingMs: null, overMs: 0, endsAt: null, pomodoro: null };
  if (!r && !p) return buit;
  // (blockMs i breakMs: el que han de durar. block: quin bloc és o, al descans, quin ve després)
  const pomodoro = p ? { block: p.done + 1, blocks: p.blocks, blockMs: p.blockMs, breakMs: p.breakMs } : null;
  if (!r) {
    const inici = p!.breakEndsAt! - p!.breakMs, fet = Math.max(0, now - inici);
    return { ...buit, state: "break", mode: "pomodoro", food: p!.food, label: p!.label, comment: e.comment(p!.sessioId), startedAt: inici, elapsedMs: fet, targetMs: p!.breakMs,
      remainingMs: Math.max(0, p!.breakMs - fet), overMs: Math.max(0, fet - p!.breakMs), endsAt: p!.breakEndsAt, pomodoro };
  }
  const fet = Math.max(0, (r.pausedAt ?? now) - r.startedAt - r.pausedMs), objectiu = r.targetMs ?? p?.blockMs ?? null;
  return { ...buit, state: r.pausedAt ? "paused" : "running", mode: p ? "pomodoro" : r.targetMs ? "timer" : "stopwatch", food: r.food ?? "natxos", label: r.label, comment: r.comment ?? "",
    startedAt: r.startedAt, elapsedMs: fet, targetMs: objectiu, remainingMs: objectiu === null ? null : Math.max(0, objectiu - fet), overMs: objectiu === null ? 0 : Math.max(0, fet - objectiu),
    endsAt: objectiu === null || r.pausedAt ? null : now + objectiu - fet, pomodoro };
}
async function timer(req: Request, path: string, userId: string, e: Eines, now: number): Promise<Response> {
  const ara = () => json(estat(userId, e, Date.now()));
  if (path === "/timer" && req.method === "GET") return ara();
  if (req.method !== "POST") return falla("No trobat", 404);
  const body = await readBody(req), que = path.slice("/timer/".length);
  advance(userId, now);
  let r: Resposta;
  if (que === "start") {
    // un preferit: el plat amb tot el que porta
    if (body.favourite !== undefined) {
      const f = ((await (await e.recipes(new Request(req.url), "/api/recipes", userId)).json()) as Preferit[]).find((x) => x.id === body.favourite);
      if (!f) return falla("No s'ha trobat el preferit", 404);
      Object.assign(body, { food: f.food, label: body.label ?? f.label }, f.blocks ? { pomodoro: { blocks: f.blocks, minutes: f.minutes, breakMinutes: f.breakMinutes } } : f.minutes ? { minutes: f.minutes } : {});
    }
    const { food, label, minutes, pomodoro } = body;
    r = e.start(userId, { ...(food !== undefined && { food }), label, ...(minutes !== undefined && { minutes }), ...(pomodoro !== undefined && { pomodoro }) }, now);
  } else if (que === "stop") {
    const abans = planOf(userId)?.sessioId ?? null, id = e.running(userId)?.id;
    r = e.stop(userId, typeof body.label === "string" ? body.label : undefined, now);
    if (r.status < 300) {
      haCanviat(userId);
      // (de menys de 10 segons no es desa; un pomodoro que ja tenia blocs, sí: els altres blocs)
      const sessio = abans ?? sessioDe(userId, id);
      const d = sessio ? e.dish(userId, 1, sessio) : id ? e.dish(userId, 0, id) : null;
      return json({ saved: !!d, dish: d && plat(d), timer: estat(userId, e, Date.now()) });
    }
  } else if (que === "pause" || que === "resume") r = e.pause(userId, que === "resume", now);
  else if (que === "break") r = takeBreak(userId, now) ? { status: 200, data: {} } : { status: 409, data: { error: "Ara no toca cap descans" } };
  else if (que === "block") r = nextBlock(userId, now) ? { status: 200, data: {} } : { status: 409, data: { error: "Ara no hi ha cap descans" } };
  else if (que === "label") {
    if (typeof body.label !== "string") return falla('Falta "label"', 400);
    r = e.label(userId, body.label);
  } else if (que === "comment") {
    const sessio = planOf(userId)?.sessioId, id = e.running(userId)?.id;
    if (!sessio && !id) return falla("No hi ha cap plat en marxa", 409);
    r = e.item(userId, sessio ? `/api/sessions/${sessio}/comment` : `/api/timers/${id}/comment`, { comment: body.comment }) ?? { status: 404, data: {} };
  } else return falla("No trobat", 404);
  if (r.status >= 300) return error(r);
  haCanviat(userId);
  return ara();
}
const sessioDe = (userId: string, id?: number) => id === undefined ? null : db.query<{ sessioId: number | null }, [number, string]>("SELECT sessioId FROM timer WHERE id = ? AND userId = ?").get(id, userId)?.sessioId ?? null;

// ---- els plats acabats ----
// id: "t<id>" un plat, "s<id>" un que té parts (un pomodoro, o un que es va aturar i continuar)
const plat = (i: Item) => ({
  id: (i.sessio ? "s" : "t") + i.id, food: i.food, label: i.label, startedAt: i.startedAt, endedAt: i.endedAt, durationMs: i.ms, rating: i.rating, comment: i.comment ?? "",
  ...(i.sessio ? { parts: (i.fil ?? []).map((p) => ({ id: p.id, type: p.tipus === "bloc" ? "block" : "break", startedAt: p.startedAt, endedAt: p.endedAt, continues: !!p.segueix })) } : {}),
});
// un nombre enter d'un paràmetre: el de defecte si no hi és, null si no val
function enter(params: URLSearchParams, nom: string, def: number, min: number, max: number): number | null {
  const v = params.get(nom);
  if (v === null || v === "") return def;
  const n = Number(v);
  return /^\d{1,16}$/.test(v) && Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
}
class NoVal extends Error { constructor(public r: Resposta) { super(); } }
async function dishes(req: Request, path: string, params: URLSearchParams, userId: string, e: Eines, now: number): Promise<Response> {
  if (path === "/dishes" && req.method === "GET") {
    const limit = enter(params, "limit", 50, 1, 200), offset = enter(params, "offset", 0, 0, 1e9), des = enter(params, "from", 0, 0, 8e15), fins = enter(params, "to", 0, 0, 8e15);
    if (limit === null || offset === null || des === null || fins === null) return falla("Paràmetres no vàlids", 400);
    const f = new URLSearchParams({ dir: params.get("order") === "asc" ? "asc" : "desc" });
    if (des || fins) f.set("periode", `${des || ""}~${fins || ""}`);
    for (const l of params.getAll("label")) f.append("etiqueta", l);
    for (const l of params.getAll("excludeLabel")) f.append("exclou", l);
    for (const x of params.getAll("food")) f.append("plat", x);
    if (params.get("text")) f.set("text", params.get("text")!);
    const r = e.dishes(userId, f, limit, offset);
    return typeof r === "string" ? falla(r, 400) : json({ total: r.total, durationMs: r.ms, dishes: r.items.map(plat) });
  }
  const m = /^\/dishes\/([ts])(\d{1,15})(\/continue)?$/.exec(path);
  if (!m) return falla("No trobat", 404);
  const sessio = m[1] === "s" ? 1 : 0, id = Number(m[2]), base = `/api/${sessio ? "sessions" : "timers"}/${id}/`;
  if (m[3]) {
    if (req.method !== "POST") return falla("No trobat", 404);
    const no = reopen(userId, m[1]! + id);
    if (no) return falla(no, 409);
    haCanviat(userId);
    return json(estat(userId, e, Date.now()));
  }
  const d = e.dish(userId, sessio, id);
  if (!d) return falla("No s'ha trobat el plat", 404);
  if (req.method === "GET") return json(plat(d));
  if (req.method === "DELETE") {
    const r = e.item(userId, base + "delete", {})!;
    if (r.status >= 300) return error(r);
    haCanviat(userId);
    return json({ ok: true });
  }
  if (req.method !== "PATCH") return falla("No trobat", 404);
  // o es canvia tot, o res
  const body = await readBody(req);
  const fes = (que: string, cos: Record<string, unknown>) => { const r = e.item(userId, base + que, cos, now)!; if (r.status >= 300) throw new NoVal(r); };
  try {
    db.transaction(() => {
      if (body.rating !== undefined) fes("rating", { rating: body.rating });
      if (body.comment !== undefined) fes("comment", { comment: body.comment });
      if (body.label !== undefined && typeof body.label !== "string") throw new NoVal({ status: 400, data: { error: "L'etiqueta no és vàlida" } });
      const label = body.label ?? d.label;
      if (!sessio && (body.label !== undefined || body.startedAt !== undefined || body.endedAt !== undefined)) fes("edit", { label, startedAt: body.startedAt ?? d.startedAt, endedAt: body.endedAt ?? d.endedAt });
      if (sessio && (body.startedAt !== undefined || body.endedAt !== undefined)) throw new NoVal({ status: 400, data: { error: 'Aquest plat té parts: les hores es canvien amb "parts"' } });
      if (sessio && (body.label !== undefined || body.parts !== undefined)) {
        if (body.parts !== undefined && !(Array.isArray(body.parts) && body.parts.every((p) => p && typeof p === "object" && (p.type === "block" || p.type === "break")))) throw new NoVal({ status: 400, data: { error: '"parts" no és vàlid' } });
        const de = (tipus: string) => ((body.parts ?? []) as Record<string, unknown>[]).filter((p) => p.type === tipus).map((p) => ({ id: p.id, ...(p.startedAt !== undefined && { startedAt: p.startedAt }), ...(p.durationMs !== undefined && { ms: p.durationMs }) }));
        fes("edit", { label, blocks: de("block"), descansos: de("break") });
      }
    })();
  } catch (err) { if (err instanceof NoVal) return error(err.r); throw err; }
  haCanviat(userId);
  return json(plat(e.dish(userId, sessio, id)!));
}

// ---- estadístiques: el temps d'un període, per etiqueta, per plat i per dia ----
function stats(params: URLSearchParams, userId: string, e: Eines, now: number): Response {
  const des = enter(params, "from", 0, 0, 8e15), fins = enter(params, "to", now, 0, 8e15), tz = params.get("tz") || "Europe/Madrid";
  if (des === null || fins === null) return falla("Paràmetres no vàlids", 400);
  let dia: Intl.DateTimeFormat;
  try { dia = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }); } catch { return falla("Zona horària no vàlida", 400); }
  const plats = new Set<string>(), sumes = { byLabel: new Map<string, number>(), byFood: new Map<string, number>(), byDay: new Map<string, number>() };
  let total = 0;
  for (const t of e.timers(userId)) {
    if (t.startedAt < des || t.startedAt >= fins) continue;
    const ms = t.endedAt - t.startedAt;
    total += ms;
    plats.add(t.sessioId ? "s" + t.sessioId : "t" + t.id);
    for (const [mapa, clau] of [[sumes.byLabel, t.label], [sumes.byFood, t.food], [sumes.byDay, dia.format(t.startedAt)]] as [Map<string, number>, string][]) mapa.set(clau, (mapa.get(clau) ?? 0) + ms);
  }
  const llistat = (mapa: Map<string, number>, nom: string) => [...mapa].map(([k, ms]) => ({ [nom]: k, durationMs: ms }));
  const perTemps = (a: { durationMs?: unknown }, b: { durationMs?: unknown }) => Number(b.durationMs) - Number(a.durationMs);
  return json({ from: des, to: fins, tz, dishes: plats.size, durationMs: total, byLabel: llistat(sumes.byLabel, "label").sort(perTemps), byFood: llistat(sumes.byFood, "food").sort(perTemps), byDay: llistat(sumes.byDay, "day") });
}

// ---- el rebost: els bloquejats no diuen quins són, com a l'app ----
const pantry = (rebost: Record<string, number>, now: number) => FOODS.map((f) => {
  const unlockedAt = rebost[f] ?? null, si = unlockedAt !== null || disponible(f, now);
  // (un que ara es pot escalfar surt al selector, i per començar-lo cal saber-ne l'id)
  return { id: si ? f : null, name: si ? NOMS[f] ?? f : null, unlockedAt, seasonal: deTemporada(f), season: si ? temporadaDe(f)?.nom ?? null : null, availableNow: disponible(f, now) || (unlockedAt !== null && !plats()[f]!.amagat) };
});

type Preferit = { id: number; food: string; label: string; blocks: number | null; minutes: number | null; breakMinutes: number | null };
async function preferits(r: Response): Promise<Response> {
  const d = await r.json() as Preferit[] | { error: string };
  if (!Array.isArray(d)) return json(d, r.status);
  return json({ favourites: d.map((f) => ({ id: f.id, food: f.food, label: f.label, minutes: f.blocks ? null : f.minutes, pomodoro: f.blocks ? { blocks: f.blocks, minutes: f.minutes, breakMinutes: f.breakMinutes } : null })) }, r.status);
}

// ---- els amics: el mateix que es veu a l'app ----
type Viu = { startedAt: number; pausedAt: number | null; pausedMs: number; food: string; label: string | null } | null;
const viu = (l: Viu, now: number) => l && { state: l.pausedAt ? "paused" : "running", food: l.food, label: l.label, startedAt: l.startedAt, elapsedMs: Math.max(0, (l.pausedAt ?? now) - l.startedAt - l.pausedMs) };
async function friends(req: Request, path: string, params: URLSearchParams, qui: Me, now: number): Promise<Response> {
  const get = req.method === "GET", post = req.method === "POST", esborra = req.method === "DELETE";
  const demana = (ruta: string, r = req) => friendsApi(r, ruta, qui);
  if (get && path === "/friends") {
    const since = enter(params, "since", now - 7 * 86_400_000, 1, 8e15);
    if (since === null) return falla("Paràmetres no vàlids", 400);
    const d = await (await demana("/api/friends", new Request(new URL("?since=" + since, req.url).href))).json() as any;
    return json({ since,
      friends: d.friends.map((f: any) => ({ id: f.id, name: f.name, username: f.username, nickname: f.nickname, hasPhoto: !!f.avatar, live: viu(f.live, now), doNotDisturb: f.dnd, durationMs: f.weekMs, lastEndedAt: f.lastAt, canDrawInMs: f.drawingWait })),
      requests: { received: d.received, sent: d.sent }, suggested: d.suggested.map((s: any) => ({ id: s.id, name: s.name, username: s.username, common: s.common })) });
  }
  if (get && path === "/drawings") return demana("/api/friends/drawings");
  let m = /^\/drawings\/(\d{1,15})(\/seen)?$/.exec(path);
  if (m) return m[2] ? post ? demana(`/api/friends/drawings/${m[1]}/seen`) : falla("No trobat", 404) : esborra ? demana(`/api/friends/drawings/${m[1]}/delete`, ambCos(req, {})) : falla("No trobat", 404);
  if (post && path === "/friends/search") return demana("/api/friends/search");
  if (post && path === "/friends/requests") return demana("/api/friends/request");
  if (post && /^\/friends\/requests\/\d{1,15}\/(accept|reject|cancel)$/.test(path)) return demana("/api" + path);
  m = /^\/friends\/([\w-]{8,64})(?:\/(friends|photo|drawing|nickname))?$/.exec(path);
  if (!m) return falla("No trobat", 404);
  const base = "/api/friends/" + m[1];
  if (get && m[2] === "photo") return avatarFor(qui.id, m[1]!);
  if (get && m[2] === "friends") return demana(base + "/friends");
  if (post && (m[2] === "drawing" || m[2] === "nickname")) return demana(`${base}/${m[2]}`);
  if (esborra && !m[2]) return demana(base + "/remove", ambCos(req, {}));
  if (!get || m[2]) return falla("No trobat", 404);
  const r = await demana(base), f = await r.json() as any;
  if (!r.ok) return json(f, r.status);
  if (!f.friend) return json({ id: f.id, name: f.name, username: f.username, friend: false });
  return json({ id: f.id, name: f.name, username: f.username, nickname: f.nickname, friend: true, friendCount: f.friendCount, hasPhoto: !!f.avatar, live: viu(f.live, now),
    // (null: no ho comparteix)
    pantry: f.rebost && pantry(f.rebost, now), timers: f.timers && f.timers.map((t: any) => ({ food: t.food, label: f.shareLabels ? t.label : null, startedAt: t.startedAt, endedAt: t.endedAt })) });
}
