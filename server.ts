import { auth, db, BASE, PORT, DEMO_EMAIL, createUserWithTempPassword, resetPassword } from "./auth";
import { banIpByHand, check, clearMailConfig, ipOf, isBanned, logoFile, mailConfig, markSeen, modelMessage, overview, render, sendTest, setMailConfig, unbanIp, type Action } from "./correu";
import { avatarApi, avatarImage, avisaAmics, friendsApi, settingsApi } from "./social";
import { canvia, eventsApi, tancaCanals, versio } from "./directe";
import { POMODORO_FOOD, POPCORN_FOOD, readMinutes, startPopcorn, activeSession, advance, advanceEveryone, endSeries, planOf, readPlan, relabelSeries, reopen, startSeries, stepsOf, takeBreak, tidySessions, unwrapSession } from "./pomodoro";

import { sincronitza, type Resposta } from "./sincro";
import { deTemporada, disponible, FOODS, temporada } from "./menjars";

// old address of the app, redirected to BASE
const OLD_BASE = "/demo";

// sections of the app, each at /app/<name>: same page, the browser shows the matching view.
// To add one: put its name here, and a <section id="vista-<name>"> plus an entry in APARTATS in index.html
const SECTIONS = ["estadistiques", "amics", "configuracio", "canvia-contrasenya", "admin"];
// sections the demo account doesn't have (it is shared by every visitor)
const NOT_FOR_DEMO = ["amics", "configuracio", "canvia-contrasenya"];
// (importId and its unique index stay: they belong to the timers imported earlier from focus-backup files)
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS timer_user_import ON timer (userId, importId) WHERE importId IS NOT NULL");

// ---- dishes "unlocked" by each user: the ones they have ever heated (a finished timer of that dish) ----
// In the selector of the main page they show in colour; the others, in black and white. Kept in a
// table of their own, filled by the database itself whenever a timer is saved (whatever saves it:
// stop, a pomodoro block, an import), so nobody has to look through the timers. Deleting the timers
// doesn't lock the dish again. When it was created, it was filled with what everybody had heated.
db.exec(`
  CREATE TABLE IF NOT EXISTS unlocked_food (
    userId     TEXT    NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    food       TEXT    NOT NULL,
    unlockedAt INTEGER NOT NULL,
    PRIMARY KEY (userId, food)
  );
  CREATE TRIGGER IF NOT EXISTS unlock_on_insert AFTER INSERT ON timer WHEN NEW.endedAt IS NOT NULL
  BEGIN INSERT OR IGNORE INTO unlocked_food (userId, food, unlockedAt) VALUES (NEW.userId, NEW.food, NEW.endedAt); END;
  CREATE TRIGGER IF NOT EXISTS unlock_on_end AFTER UPDATE OF endedAt ON timer WHEN NEW.endedAt IS NOT NULL
  BEGIN INSERT OR IGNORE INTO unlocked_food (userId, food, unlockedAt) VALUES (NEW.userId, NEW.food, NEW.endedAt); END;
`);
if (!db.query<{ one: number }, []>("SELECT 1 AS one FROM unlocked_food LIMIT 1").get()) {
  db.exec(`INSERT OR IGNORE INTO unlocked_food (userId, food, unlockedAt)
           SELECT userId, food, MIN(endedAt) FROM timer WHERE endedAt IS NOT NULL GROUP BY userId, food`);
}
const unlockedOf = db.query<{ food: string }, [string]>("SELECT food FROM unlocked_food WHERE userId = ?");

type Timer = { id: number; label: string; startedAt: number; endedAt: number | null };
// finished timers in the list also carry their private Markdown comment and their rating (1-5)
type Finished = Timer & { food: string; comment: string; rating: number | null };
const MAX_COMMENT = 20_000;
// the running timer also carries its pause state
type Running = Timer & { food?: string; pausedAt: number | null; pausedMs: number; previMs?: number; sessioId?: number | null; comment?: string; targetMs?: number | null; overMs?: number | null };

// ---- the list of finished timers ("tots els plats"): sortable by column and filterable ----
// The SQL is always put together from the fixed fragments below; every value the user sends is
// checked first (type, range, one of a closed list) and then only ever passed as a bound parameter.
const SORT_ORDER = {
  data: { asc: "startedAt ASC", desc: "startedAt DESC" },
  // empty labels always go last, and case doesn't matter
  etiqueta: { asc: "label = '', label COLLATE NOCASE ASC", desc: "label = '', label COLLATE NOCASE DESC" },
  temps: { asc: "ms ASC", desc: "ms DESC" },
} as const;
type Sort = keyof typeof SORT_ORDER;
const MAX_TEXT = 100;
const MAX_MS = 8_640_000_000_000_000;   // the largest date JavaScript can hold
const MAX_MINUTES = 1_000_000;

// The list is made of items: each dish heated on its own, and each pomodoro session as one item (its
// "parent" dish: it starts when its first block starts, and its time is the time of its blocks, breaks
// not counted). A dish that was stopped and went on (blocks = 0) is a session too, but it has the date of the last time it
// went on; primer: when it first started. The filters and the order apply to the items. ?1 is the user's id.
const ITEMS = `(
  SELECT id, 0 AS sessio, label, food, startedAt, endedAt, comment, rating, endedAt - startedAt AS ms, startedAt AS primer
    FROM timer WHERE userId = ?1 AND endedAt IS NOT NULL AND sessioId IS NULL
  UNION ALL
  SELECT s.id, 1, s.label, s.food, CASE s.blocks WHEN 0 THEN MAX(t.startedAt) ELSE MIN(t.startedAt) END, MAX(t.endedAt), s.comment, s.rating,
         SUM(t.endedAt - t.startedAt), MIN(t.startedAt)
    FROM sessio s JOIN timer t ON t.sessioId = s.id AND t.endedAt IS NOT NULL
    WHERE s.userId = ?1 GROUP BY s.id
)`;
type Item = Finished & { sessio: 0 | 1; ms: number; blocks?: number; fil?: ReturnType<typeof stepsOf> };
// a session carries its blocks and breaks (fil), to unfold it in the list, and how many blocks it was planned with
const planned = db.query<{ blocks: number }, [number]>("SELECT blocks FROM sessio WHERE id = ?");
const withSteps = (i: Item): Item => (i.sessio ? { ...i, blocks: planned.get(i.id)?.blocks, fil: stepsOf(i.id) } : i);

type TimerFilter = { where: string[]; args: (string | number)[]; order: string };
// reads ?sort, ?dir and the filters; returns an error message if anything is not valid
//   des, fins          start of the period (included) and its end (not included), in ms
//   etiqueta           exact label ("" = without a label)
//   mesDe, menysDe     total time, in whole minutes (more than / less than)
//   estrelles          cap | 1 | 2 | 3 | 4 | 5
//   comentari          si | no
//   text               words inside the comment (case doesn't matter)
// at most this many values of one filter
const MAX_VALUES = 10;
function timerFilter(params: URLSearchParams): TimerFilter | string {
  const sort = params.get("sort") ?? "data", dir = params.get("dir") ?? "desc";
  if (!(sort in SORT_ORDER) || (dir !== "asc" && dir !== "desc")) return "Ordre no vàlid";
  const where: string[] = [], args: (string | number)[] = [];
  const integer = (name: string, max: number) => {
    const v = params.get(name);
    if (v === null || v === "") return null;
    const n = Number(v);
    return /^\d+$/.test(v) && Number.isSafeInteger(n) && n <= max ? n : undefined;
  };

  // every filter but the comment one may come several times: the values of the same filter are joined
  // with OR (any of them), and the different filters with AND (all of them)
  const many = (name: string) => params.getAll(name).filter((v) => v !== "");
  if (["periode", "etiqueta", "plat", "temps", "estrelles"].some((k) => params.getAll(k).length > MAX_VALUES)) return "Massa filtres";
  const anyOf = (parts: string[]) => { if (parts.length) where.push("(" + parts.join(" OR ") + ")"); };
  // a range "a~b" (either side may be empty) of whole numbers up to max; null if it isn't valid
  const range = (v: string, max: number) => {
    const m = /^(\d*)~(\d*)$/.exec(v);
    if (!m || (!m[1] && !m[2])) return null;
    const [a, b] = [m[1] ? Number(m[1]) : null, m[2] ? Number(m[2]) : null];
    if ((a !== null && a > max) || (b !== null && b > max) || (a !== null && b !== null && a >= b)) return null;
    return [a, b] as const;
  };

  // when it started: periode=<from>~<to> (ms; from included, to not)
  const periods: string[] = [];
  for (const v of many("periode")) {
    const r = range(v, MAX_MS);
    if (!r) return "Període no vàlid";
    const [a, b] = r, part: string[] = [];
    if (a !== null) { part.push("startedAt >= ?"); args.push(a); }
    if (b !== null) { part.push("primer < ?"); args.push(b); }
    periods.push("(" + part.join(" AND ") + ")");
  }
  anyOf(periods);

  // etiqueta=<label> ("" = no label: it is sent as etiqueta= and kept, unlike the other empty values)
  const labels = params.getAll("etiqueta");
  if (labels.some((l) => l.length > MAX_TEXT)) return "Etiqueta no vàlida";
  if (labels.length) { where.push(`label IN (${labels.map(() => "?").join(", ")})`); args.push(...labels.map((l) => l.trim())); }

  const foods = many("plat");
  if (foods.some((f) => !FOODS.includes(f))) return "Plat no vàlid";
  if (foods.length) { where.push(`food IN (${foods.map(() => "?").join(", ")})`); args.push(...foods); }

  // time worked: temps=<more than>~<less than> (minutes)
  const times: string[] = [];
  for (const v of many("temps")) {
    const r = range(v, MAX_MINUTES);
    if (!r) return "Temps no vàlid";
    const [a, b] = r, part: string[] = [];
    if (a !== null) { part.push("ms > ?"); args.push(a * 60_000); }
    if (b !== null) { part.push("ms < ?"); args.push(b * 60_000); }
    times.push("(" + part.join(" AND ") + ")");
  }
  anyOf(times);

  const stars = many("estrelles");
  if (stars.some((v) => v !== "cap" && !/^[1-5]$/.test(v))) return "Valoració no vàlida";
  const rated = stars.filter((v) => v !== "cap").map(Number);
  anyOf([...(stars.includes("cap") ? ["rating IS NULL"] : []), ...(rated.length ? [`rating IN (${rated.map(() => "?").join(", ")})`] : [])]);
  args.push(...rated);

  const hasComment = params.get("comentari");
  if (hasComment === "si") where.push("COALESCE(comment, '') <> ''");
  else if (hasComment === "no") where.push("COALESCE(comment, '') = ''");
  else if (hasComment !== null && hasComment !== "") return "Filtre de comentaris no vàlid";

  const text = (params.get("text") ?? "").trim();
  if (text.length > MAX_TEXT) return "Text massa llarg";
  if (text) {
    // % and _ are wildcards in LIKE: they are escaped so they match themselves
    where.push("comment LIKE ? ESCAPE '\\'"); args.push("%" + text.replace(/[\\%_]/g, (c) => "\\" + c) + "%");
  }
  return { where, args, order: SORT_ORDER[sort as Sort][dir] };
}

const q = {
  running: db.query<Running, [string]>(
    // (pausedMs without the time it already had when it was stopped, so that whoever shows the clock counts it too;
    // the comment is the one of its session, if it has one)
    `SELECT t.id, t.label, t.food, t.startedAt, t.endedAt, t.pausedAt, t.pausedMs - t.previMs AS pausedMs, t.previMs, t.sessioId,
       COALESCE(s.comment, t.comment) AS comment, t.targetMs, t.overMs
     FROM timer t LEFT JOIN sessio s ON s.id = t.sessioId WHERE t.userId = ? AND t.endedAt IS NULL LIMIT 1`),
  // (id and sessioId: the page applies to them the changes made offline that haven't been sent yet)
  all: db.query<{ id: number; sessioId: number | null; label: string; food: string; startedAt: number; endedAt: number }, [string]>(
    "SELECT id, sessioId, label, food, startedAt, endedAt FROM timer WHERE userId = ? AND endedAt IS NOT NULL ORDER BY startedAt"),
  // the latest finished item (the "darrer plat escalfat" box), whatever order the list is in
  last: db.query<Item, [string]>(`SELECT * FROM ${ITEMS} ORDER BY startedAt DESC LIMIT 1`),
  start: db.query<Timer, [string, string, string, number]>(
    "INSERT INTO timer (userId, label, food, startedAt) VALUES (?, ?, ?, ?) RETURNING id, label, startedAt, endedAt"),
  // a paused timer ends when it was paused; time spent paused never counts
  stop: db.query<Timer, [number, string, string]>(
    "UPDATE timer SET endedAt = COALESCE(pausedAt, ?1) - pausedMs, pausedAt = NULL, pausedMs = 0, label = ?2 WHERE userId = ?3 AND endedAt IS NULL RETURNING id, label, startedAt, endedAt"),
  discard: db.query<{ id: number }, [number, string]>(
    "DELETE FROM timer WHERE id = ? AND userId = ? AND endedAt IS NULL RETURNING id"),
  pause: db.query<Running, [number, string]>(
    "UPDATE timer SET pausedAt = ? WHERE userId = ? AND endedAt IS NULL AND pausedAt IS NULL RETURNING id, label, startedAt, endedAt, pausedAt, pausedMs"),
  resume: db.query<Running, [number, string]>(
    "UPDATE timer SET pausedMs = pausedMs + MAX(0, ?1 - pausedAt), pausedAt = NULL WHERE userId = ?2 AND endedAt IS NULL AND pausedAt IS NOT NULL RETURNING id, label, startedAt, endedAt, pausedAt, pausedMs"),
  edit: db.query<Finished, [string, number, number, number, string]>(
    "UPDATE timer SET label = ?, startedAt = ?, endedAt = ? WHERE id = ? AND userId = ? AND endedAt IS NOT NULL RETURNING id, label, food, startedAt, endedAt, comment, rating"),
  // also while the timer is running (it can be written from the main page)
  comment: db.query<Finished, [string, number, string]>(
    "UPDATE timer SET comment = ? WHERE id = ? AND userId = ? RETURNING id, label, food, startedAt, endedAt, comment, rating"),
  rate: db.query<Finished, [number | null, number, string]>(
    "UPDATE timer SET rating = ? WHERE id = ? AND userId = ? AND endedAt IS NOT NULL RETURNING id, label, food, startedAt, endedAt, comment, rating"),
  // a pomodoro block carries the comment and the rating of its session
  exportAll: db.query<{ label: string; food: string; startedAt: number; endedAt: number; comment: string; rating: number | null }, [string]>(
    `SELECT t.label, t.food, t.startedAt, t.endedAt, COALESCE(s.comment, t.comment) AS comment, COALESCE(s.rating, t.rating) AS rating
     FROM timer t LEFT JOIN sessio s ON s.id = t.sessioId WHERE t.userId = ? AND t.endedAt IS NOT NULL ORDER BY t.startedAt`),
  remove: db.query<{ id: number }, [number, string]>(
    "DELETE FROM timer WHERE id = ? AND userId = ? AND endedAt IS NOT NULL RETURNING id"),
  relabel: db.query<Running, [string, string]>(
    "UPDATE timer SET label = ? WHERE userId = ? AND endedAt IS NULL RETURNING id, label, startedAt, endedAt, pausedAt, pausedMs"),
};

// timers stopped before this much time worked are thrown away instead of saved
const MIN_MS = 10_000;

const cleanLabel = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 100) : "");
const json = (data: unknown, status = 200) => Response.json(data, { status });

async function readBody(req: Request): Promise<Record<string, unknown>> {
  try { return ((await req.json()) ?? {}) as Record<string, unknown>; } catch { return {}; }
}

// ---- admin panel API: only for users with isAdmin ----
// per user: finished dishes (a pomodoro session is one) and their time (total and last 7 days), last dish, whether they are heating one
// now (paused doesn't count), friends, and when they last used the app. Never comments, ratings or labels
type AdminUser = {
  id: string; email: string; name: string; username: string | null; createdAt: string; isAdmin: number; mustChangePassword: number;
  plats: number; totalMs: number; weekMs: number; lastAt: number | null; running: number; amics: number; lastSeen: string | null;
  avatar: number | null;
};
const listUsers = db.query<AdminUser, [number]>(`
  SELECT u.id, u.email, u.name, u.username, u.createdAt, u.isAdmin, u.mustChangePassword, u.emailVerified,
         COUNT(DISTINCT COALESCE('s' || t.sessioId, t.id)) AS plats,
         COALESCE(SUM(t.endedAt - t.startedAt), 0) AS totalMs,
         COALESCE(SUM(CASE WHEN t.startedAt >= ?1 THEN t.endedAt - t.startedAt END), 0) AS weekMs,
         MAX(t.startedAt) AS lastAt,
         (SELECT COUNT(*) FROM timer r WHERE r.userId = u.id AND r.endedAt IS NULL AND r.pausedAt IS NULL) AS running,
         (SELECT COUNT(*) FROM friendship f WHERE f.userA = u.id OR f.userB = u.id) AS amics,
         (SELECT MAX(s.updatedAt) FROM session s WHERE s.userId = u.id) AS lastSeen,
         (SELECT a.updatedAt FROM avatar a WHERE a.userId = u.id) AS avatar
  FROM user u LEFT JOIN timer t ON t.userId = u.id AND t.endedAt IS NOT NULL
  GROUP BY u.id ORDER BY u.createdAt`);
const findUser = db.query<{ id: string; email: string }, [string]>("SELECT id, email FROM user WHERE id = ?");
const emailTaken = db.query<{ id: string }, [string, string]>("SELECT id FROM user WHERE lower(email) = ? AND id <> ?");

async function adminApi(req: Request, path: string): Promise<Response> {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return json({ error: "No has iniciat sessió" }, 401);
  const me = session.user as typeof session.user & { isAdmin?: boolean; mustChangePassword?: boolean };
  if (!me.isAdmin) return json({ error: "No tens permís" }, 403);
  if (me.mustChangePassword) return json({ error: "Abans has de canviar la contrasenya" }, 403);

  // how the app is doing: visits, new accounts, emails, banned IPs (correu.ts)
  if (req.method === "GET" && path === "/api/admin/overview") return json(overview());
  if (req.method === "POST" && path === "/api/admin/ban") {
    const { ip, hours } = await readBody(req);
    try { banIpByHand(typeof ip === "string" ? ip : "", Number(hours)); return json({ ok: true }); }
    catch (e) { return json({ error: (e as Error).message }, 400); }
  }
  // the sender of the emails: which address (never its password), set it, remove it, send the model to oneself
  if (req.method === "GET" && path === "/api/admin/mail") return json(mailConfig());
  if (req.method === "POST" && path === "/api/admin/mail") {
    const { user, pass } = await readBody(req);
    try { await setMailConfig(typeof user === "string" ? user : "", typeof pass === "string" ? pass : ""); return json(mailConfig()); }
    catch (e) { return json({ error: (e as Error).message }, 400); }
  }
  if (req.method === "POST" && path === "/api/admin/mail/remove") { clearMailConfig(); return json(mailConfig()); }
  const appUrl = (process.env.BETTER_AUTH_URL ?? `http://localhost:${PORT}`) + BASE + "/";
  if (req.method === "POST" && path === "/api/admin/mail/test") {
    try { await sendTest(me.email, me.name, appUrl); return json({ ok: true, to: me.email }); }
    catch (e) { return json({ error: (e as Error).message }, 400); }
  }
  // the model as a page (the logo from the next route instead of the attachment)
  if (req.method === "GET" && path === "/api/admin/mail/preview") {
    const html = render(modelMessage(me.name, appUrl)).html.replace("cid:logo", `${BASE}/api/admin/mail/logo`);
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }
  if (req.method === "GET" && path === "/api/admin/mail/logo") return new Response(logoFile(), { headers: { "content-type": "image/png" } });
  if (req.method === "POST" && path === "/api/admin/unban") {
    const { ip } = await readBody(req);
    if (typeof ip !== "string" || ip.length > 100) return json({ error: "Falta la IP" }, 400);
    unbanIp(ip);
    return json({ ok: true });
  }
  if (req.method === "GET" && path === "/api/admin/users") { advanceEveryone(); return json(listUsers.all(Date.now() - 7 * 86_400_000)); }
  if (req.method === "POST" && path === "/api/admin/users") {
    const { email, name } = await readBody(req);
    if (typeof email !== "string") return json({ error: "Falta el correu" }, 400);
    try {
      const { user, password } = await createUserWithTempPassword(email, typeof name === "string" ? name : "");
      return json({ email: user.email, password }, 201);
    } catch (e) {
      return json({ error: (e as Error).message }, 400);
    }
  }
  // change somebody's name and email (also one's own; not the demo account's, nor a deleted one's)
  const e = path.match(/^\/api\/admin\/users\/([\w-]+)\/edit$/);
  if (req.method === "POST" && e) {
    const id = e[1]!;
    const target = findUser.get(id);
    if (!target) return json({ error: "Aquest usuari no existeix" }, 404);
    if (target.email === DEMO_EMAIL) return json({ error: "El compte demo està protegit" }, 403);
    if (target.email.endsWith("@" + DELETED_EMAIL_DOMAIN)) return json({ error: "Aquest compte està eliminat" }, 400);
    const body = await readBody(req);
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!name) return json({ error: "El nom no pot quedar buit" }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return json({ error: "El correu no és vàlid" }, 400);
    if (email === DEMO_EMAIL || email.endsWith("@" + DELETED_EMAIL_DOMAIN)) return json({ error: "Aquest correu no es pot fer servir" }, 400);
    if (emailTaken.get(email, id)) return json({ error: "Aquest correu ja és d'un altre usuari" }, 409);
    const ctx = await auth.$context;
    // (the friend requests sent to the old address follow it: a trigger in correu.ts)
    await ctx.internalAdapter.updateUser(id, { name, email });
    return json({ ok: true, name, email });
  }
  const m = path.match(/^\/api\/admin\/users\/([\w-]+)\/(reset|delete)$/);
  if (req.method === "POST" && m) {
    const [, id, action] = m as unknown as [string, string, string];
    const target = findUser.get(id);
    if (!target) return json({ error: "Aquest usuari no existeix" }, 404);
    if (id === me.id) return json({ error: "No ho pots fer amb el teu propi compte" }, 400);
    if (target.email === DEMO_EMAIL) return json({ error: "El compte demo està protegit" }, 403);
    if (action === "reset" && target.email.endsWith("@" + DELETED_EMAIL_DOMAIN)) return json({ error: "Aquest compte està eliminat" }, 400);
    if (action === "reset") return json({ password: await resetPassword(id) });
    deleteAccount(id);
    return json({ ok: true });
  }
  return json({ error: "No trobat" }, 404);
}

// change the password (needs the current one) and clear the "must change password" mark
async function passwordApi(req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ error: "No trobat" }, 404);
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return json({ error: "No has iniciat sessió" }, 401);
  if (session.user.email === DEMO_EMAIL) return json({ error: "Al compte demo no es pot canviar la contrasenya" }, 403);
  const { currentPassword, newPassword } = await readBody(req);
  if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
    return json({ error: "Falten contrasenyes" }, 400);
  }
  if (newPassword === currentPassword) return json({ error: "La contrasenya nova ha de ser diferent de l'actual" }, 400);
  let headers: Headers;
  try {
    // signs out every other device; the new session cookie comes back in these headers
    ({ headers } = await auth.api.changePassword({
      body: { currentPassword, newPassword, revokeOtherSessions: true },
      headers: req.headers,
      returnHeaders: true,
    }));
  } catch (e) {
    const code = (e as { body?: { code?: string } }).body?.code;
    const msg: Record<string, string> = {
      INVALID_PASSWORD: "La contrasenya actual no és correcta.",
      PASSWORD_TOO_SHORT: "La contrasenya nova ha de tenir almenys 8 caràcters.",
      PASSWORD_TOO_LONG: "La contrasenya nova és massa llarga.",
    };
    return json({ error: (code && msg[code]) || "No s'ha pogut canviar la contrasenya" }, 400);
  }
  const ctx = await auth.$context;
  await ctx.internalAdapter.updateUser(session.user.id, { mustChangePassword: false });
  const res = json({ ok: true });
  for (const c of headers.getSetCookie()) res.headers.append("set-cookie", c);
  return res;
}

// ---- deleting an account (one's own, or from the admin panel): nothing that says whose it was is left ----
// Almost everything goes with the user (ON DELETE CASCADE). The rest: the friend requests sent to their
// address, the addresses they had before, and the log of emails, which stays (the daily limit counts them)
// without the address. An old address may be somebody else's by now: theirs isn't touched.
// (Until December 2026 deleting one's own account kept the dishes under eliminat-<id>@eliminat.invalid, noted
// in deleted_user. Those accounts can be deleted for good from the admin panel.)
db.exec(`
  CREATE TABLE IF NOT EXISTS deleted_user (
    userId    TEXT    PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
    deletedAt INTEGER NOT NULL
  );
`);
export const DELETED_EMAIL_DOMAIN = "eliminat.invalid";
export const deleteAccount = db.transaction((id: string) => {
  const emails = db.query<{ email: string }, [string]>(
    `SELECT lower(email) AS email FROM user WHERE id = ?1 UNION SELECT oldEmail FROM email_change WHERE userId = ?1 UNION SELECT newEmail FROM email_change WHERE userId = ?1`).all(id);
  for (const { email } of emails) {
    if (emailTaken.get(email, id)) continue;
    db.query("DELETE FROM friend_request WHERE toEmail = ?").run(email);
    db.query("UPDATE mail_log SET toEmail = '', ip = '' WHERE toEmail = ?").run(email);
  }
  db.query("DELETE FROM email_change WHERE userId = ?").run(id);
  db.query("UPDATE friend_request SET viaId = NULL WHERE viaId = ?").run(id);
  db.query("DELETE FROM verification WHERE value = ?").run(id);
  db.query("DELETE FROM session WHERE userId = ?").run(id);
  db.query("DELETE FROM account WHERE userId = ?").run(id);
  const friends = db.query<{ id: string }, [string]>("SELECT CASE userA WHEN ?1 THEN userB ELSE userA END AS id FROM friendship WHERE ?1 IN (userA, userB)").all(id);
  db.query("DELETE FROM user WHERE id = ?").run(id);
  tancaCanals(id);
  for (const f of friends) canvia(f.id, "amics");
});

// ---- favourite recipes: a dish with everything needed to start it again (label; blocks and break; minutes) ----
// The main page lists them when the microwave is clicked. Only the owner sees them.
db.exec(`
  CREATE TABLE IF NOT EXISTS recipe (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    userId       TEXT    NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    food         TEXT    NOT NULL,
    label        TEXT    NOT NULL DEFAULT '',
    blocks       INTEGER,            -- pomodoro
    minutes      INTEGER,            -- pomodoro (each block) and popcorn (the timer)
    breakMinutes INTEGER,            -- pomodoro
    createdAt    INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS recipe_user ON recipe (userId, createdAt);
`);
const MAX_RECIPES = 20;
type Recipe = { id: number; food: string; label: string; blocks: number | null; minutes: number | null; breakMinutes: number | null };
const recipesOf = db.query<Recipe, [string]>("SELECT id, food, label, blocks, minutes, breakMinutes FROM recipe WHERE userId = ? ORDER BY createdAt, id");

async function recipesApi(req: Request, path: string): Promise<Response> {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return json({ error: "Cal iniciar sessió" }, 401);
  const userId = session.user.id;
  if (req.method === "GET" && path === "/api/recipes") return json(recipesOf.all(userId));
  if (req.method !== "POST") return json({ error: "No trobat" }, 404);
  if (session.user.email === DEMO_EMAIL) return json({ error: "Al compte demo no es poden desar plats preferits" }, 403);
  const del = path.match(/^\/api\/recipes\/(\d+)\/delete$/);
  if (del) {
    db.query("DELETE FROM recipe WHERE id = ? AND userId = ?").run(Number(del[1]), userId);
    canvia(userId, "compte");
    return json(recipesOf.all(userId));
  }
  if (path !== "/api/recipes") return json({ error: "No trobat" }, 404);
  // the same checks as starting the dish
  const body = await readBody(req);
  const { food } = body;
  const no = foodError(food, body, Date.now());
  if (no) return json({ error: no }, 400);
  let blocks: number | null = null, minutes: number | null = null, breakMinutes: number | null = null;
  if (body.pomodoro !== undefined) {
    const plan = readPlan(body.pomodoro);
    if (typeof plan === "string") return json({ error: plan }, 400);
    [blocks, minutes, breakMinutes] = [plan.blocks, plan.blockMs / 60_000, plan.breakMs / 60_000];
  } else if (body.minutes !== undefined) {
    const ms = readMinutes(body.minutes);
    if (typeof ms === "string") return json({ error: ms }, 400);
    minutes = ms / 60_000;
  }
  const label = cleanLabel(body.label);
  const list = recipesOf.all(userId);
  // the same recipe twice is pointless: it stays once
  if (list.some((r) => r.food === food && r.label === label && r.blocks === blocks && r.minutes === minutes && r.breakMinutes === breakMinutes)) return json(list);
  if (list.length >= MAX_RECIPES) return json({ error: `Com a molt ${MAX_RECIPES} plats preferits` }, 400);
  db.query("INSERT INTO recipe (userId, food, label, blocks, minutes, breakMinutes, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(userId, food as string, label, blocks, minutes, breakMinutes, Date.now());
  canvia(userId, "compte");
  return json(recipesOf.all(userId), 201);
}

async function deleteAccountApi(req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ error: "No trobat" }, 404);
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return json({ error: "No has iniciat sessió" }, 401);
  const u = session.user as typeof session.user & { isAdmin?: boolean };
  if (u.email === DEMO_EMAIL) return json({ error: "El compte demo no es pot eliminar" }, 403);
  // so the app is never left without anybody who can open the admin panel
  if (u.isAdmin) return json({ error: "Un compte d'administrador no es pot eliminar des d'aquí" }, 403);
  const { password } = await readBody(req);
  if (typeof password !== "string" || !password) return json({ error: "Falta la contrasenya" }, 400);
  const ctx = await auth.$context;
  const hash = (await ctx.internalAdapter.findAccounts(u.id)).find((a) => a.providerId === "credential")?.password;
  if (!hash || !(await ctx.password.verify({ hash, password }))) return json({ error: "La contrasenya no és correcta." }, 400);
  deleteAccount(u.id);
  // the session cookie is now worthless; clear it in the browser too
  const res = json({ ok: true });
  // (over https Better Auth uses the __Secure- name, which can only be cleared with Secure)
  res.headers.append("set-cookie", "better-auth.session_token=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax");
  res.headers.append("set-cookie", "__Secure-better-auth.session_token=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax");
  return res;
}

// ---- what can be done to a dish, at a given time (`now`): used by the routes below and by the sync (sincro.ts) ----
const res = (data: unknown, status = 200): Resposta => ({ status, data });
const send = (r: Resposta) => json(r.data, r.status);

// what is wrong with a dish that somebody wants to start (or keep as a favourite), if anything. The usual dishes have
// their own way of counting: the pomodoro always comes with its blocks, the popcorn with its minutes, and the nachos
// with nothing. The seasonal ones take any of the three, but only on their days (`today`: always the server's clock)
function foodError(food: unknown, body: Record<string, unknown>, today: number): string | null {
  if (typeof food !== "string" || !FOODS.includes(food)) return "Aquest menjar no existeix";
  if (deTemporada(food)) {
    if (!disponible(food, today)) return "Aquest plat ara no és de temporada";
    return body.pomodoro !== undefined && body.minutes !== undefined ? "Un plat no pot anar per blocs i amb temporitzador alhora" : null;
  }
  if (food !== POMODORO_FOOD && body.pomodoro !== undefined) return "Aquest menjar no va per blocs";
  if (food !== POPCORN_FOOD && body.minutes !== undefined) return "Aquest menjar no té temporitzador";
  if (food === POMODORO_FOOD && body.pomodoro === undefined) return "Falten els blocs del pomodoro";
  if (food === POPCORN_FOOD && body.minutes === undefined) return "Falten els minuts del temporitzador";
  return null;
}

// (now: when it was started, which may come from a device; today: the server's clock)
function startPlat(userId: string, body: Record<string, unknown>, now: number, today = Date.now()): Resposta {
  if (q.running.get(userId) || planOf(userId)) return res({ error: "Ja hi ha un cronòmetre en marxa" }, 409);
  const { label, food = "natxos" } = body;
  const no = foodError(food, body, today);
  if (no || typeof food !== "string") return res({ error: no }, 400);
  if (body.minutes !== undefined) {
    const ms = readMinutes(body.minutes);
    if (typeof ms === "string") return res({ error: ms }, 400);
    return res(startPopcorn(userId, cleanLabel(label), food, ms, now), 201);
  }
  if (body.pomodoro === undefined) return res(q.start.get(userId, cleanLabel(label), food, now), 201);
  const plan = readPlan(body.pomodoro);
  if (typeof plan === "string") return res({ error: plan }, 400);
  const t = startSeries(userId, plan, cleanLabel(label), food, now);
  return res({ ...t, pomodoro: planOf(userId) ?? null }, 201);
}

// (label undefined: it keeps the one it has)
function stopPlat(userId: string, label: string | undefined, now: number): Resposta {
  // stopping a pomodoro ends the whole series (the blocks already done stay saved)
  const series = planOf(userId);
  if (series) endSeries(userId, now);
  // under MIN_MS of time worked (pauses don't count), the timer isn't kept
  const r = q.running.get(userId);
  if (!r && series) { tidySessions(userId); return res({ seriesEnded: true }); }
  if (r && (r.pausedAt ?? now) - r.pausedMs - (r.previMs ?? 0) - r.startedAt < MIN_MS) {
    q.discard.get(r.id, userId);
    if (r.sessioId) unwrapSession(userId, r.sessioId);   // it had only gone on for a moment: the dish is as it was
    tidySessions(userId);   // a session whose only block is this one goes too
    return res({ discarded: true });
  }
  const t = q.stop.get(now, label === undefined ? r?.label ?? "" : cleanLabel(label), userId);
  if (t && label !== undefined && r?.sessioId && !series) relabelAll(r.sessioId, cleanLabel(label));
  return t ? res(t) : res({ error: "No hi ha cap cronòmetre en marxa" }, 409);
}
// the label of a dish that went on is the same in all its parts
function relabelAll(sessioId: number, label: string) { sq.relabel.run(label, sessioId); sq.relabelBlocks.run(label, sessioId); }

function pausePlat(userId: string, resume: boolean, now: number): Resposta {
  const t = (resume ? q.resume : q.pause).get(now, userId);
  if (t) return res(t);
  if (planOf(userId)) return res({ error: "Durant el descans no es pot posar en pausa" }, 409);
  return q.running.get(userId)
    ? res({ error: resume ? "No està en pausa" : "Ja està en pausa" }, 409)
    : res({ error: "No hi ha cap cronòmetre en marxa" }, 409);
}

function labelPlat(userId: string, label: unknown): Resposta {
  // a pomodoro keeps the label for its next blocks (also during a break)
  const series = planOf(userId);
  if (series) relabelSeries(userId, cleanLabel(label));
  const t = q.relabel.get(cleanLabel(label), userId);
  const session = series ? null : activeSession(userId);
  if (session !== null) relabelAll(session, cleanLabel(label));
  if (!t && series) return res({ label: cleanLabel(label) });
  return t ? res(t) : res({ error: "No hi ha cap cronòmetre en marxa" }, 409);
}

// the clocks of the devices are never exact
const CLOCK_SLACK = 60_000;
// a session with the changes sent ({ blocks?, descansos? }: [{ id, startedAt?, ms? }]) to the start and the time of its
// blocks and breaks. Returns the ones that change, or what is wrong: they must stay in the same order, without one
// starting before the previous one has ended, and nothing can end in the future
function editSteps(id: number, body: Record<string, unknown>, now: number): ReturnType<typeof stepsOf> | string {
  const steps = stepsOf(id, now), changed = new Set<(typeof steps)[number]>();
  for (const [tipus, list] of [["bloc", body.blocks ?? []], ["descans", body.descansos ?? []]] as const) {
    if (!Array.isArray(list) || list.length > 1000) return "Sessions no vàlides";
    for (const c of list) {
      if (!c || typeof c !== "object") return "Sessions no vàlides";
      const s = steps.find((x) => x.tipus === tipus && x.id === c.id);
      if (!s || changed.has(s)) return "No s'ha trobat la sessió o el descans";
      const { startedAt = s.startedAt, ms = s.endedAt - s.startedAt } = c;
      if (!Number.isSafeInteger(startedAt) || startedAt <= 0 || startedAt > MAX_MS) return "L'hora d'inici no és vàlida";
      if (!Number.isSafeInteger(ms) || ms < (tipus === "bloc" ? 1000 : 0) || ms > MAX_MINUTES * 60_000) return "El temps no és vàlid";
      s.startedAt = startedAt; s.endedAt = startedAt + ms;
      changed.add(s);
    }
  }
  // (if only the label changes, the times are left as they are)
  if (!changed.size) return [];
  const free = planned.get(id)?.blocks === 0;
  let block = 0, rest = 0;
  const names = steps.map((s) => s.tipus === "descans" ? `descans ${++rest}` : free ? `sessió ${++block}` : s.segueix && block ? `bloc ${block} (continuació)` : `bloc ${++block}`);
  for (const [i, s] of steps.entries()) {
    if (i && s.startedAt < steps[i - 1]!.endedAt) return `Hores incoherents: "${names[i]}" comença abans que acabi "${names[i - 1]}"`;
    if (s.endedAt > now + CLOCK_SLACK) return `Hores incoherents: "${names[i]}" acaba en el futur`;
  }
  return [...changed];
}

// finished dishes and sessions, one by one; null if the path is not one of these
function itemApi(userId: string, path: string, body: Record<string, unknown>, now = Date.now()): Resposta | null {
  // edit, comment, rate or delete a finished timer: /api/timers/<id>/edit, .../comment, .../rating, .../delete
  const m = path.match(/^\/api\/timers\/(\d+)\/(edit|comment|rating|delete)$/);
  if (m) {
    const id = Number(m[1]);
    if (m[2] === "rating") {
      // 1 to 5 stars; null takes the rating away
      const { rating } = body;
      if (rating !== null && !(Number.isInteger(rating) && (rating as number) >= 1 && (rating as number) <= 5)) {
        return res({ error: "La valoració ha de ser d'1 a 5 estrelles" }, 400);
      }
      const t = q.rate.get(rating as number | null, id, userId);
      return t ? res(t) : res({ error: "No s'ha trobat el cronòmetre" }, 404);
    }
    if (m[2] === "comment") {
      const { comment } = body;
      if (typeof comment !== "string") return res({ error: "Falta el comentari" }, 400);
      if (comment.length > MAX_COMMENT) return res({ error: `El comentari no pot passar de ${MAX_COMMENT} caràcters` }, 400);
      // the one of a session (written while it is heating) belongs to the whole session
      const session = sq.sessionOf.get(id, userId)?.sessioId;
      if (session) { sq.comment.run(comment.replace(/\s+$/, ""), session); return res({ id, comment: comment.replace(/\s+$/, "") }); }
      const t = q.comment.get(comment.replace(/\s+$/, ""), id, userId);
      return t ? res(t) : res({ error: "No s'ha trobat el cronòmetre" }, 404);
    }
    if (m[2] === "delete") {
      if (!q.remove.get(id, userId)) return res({ error: "No s'ha trobat el cronòmetre" }, 404);
      tidySessions(userId);
      return res({ ok: true });
    }
    const { label, startedAt, endedAt } = body;
    const ok = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
    if (!ok(startedAt) || !ok(endedAt)) return res({ error: "La data o el temps no són vàlids" }, 400);
    if (endedAt < startedAt) return res({ error: "El temps no pot ser negatiu" }, 400);
    const old = sq.sessionOf.get(id, userId);
    if (old?.sessioId) return res({ error: "Aquest plat és part d'una sessió" }, 409);
    if (old && (old.startedAt !== startedAt || old.endedAt !== endedAt) && endedAt > now + CLOCK_SLACK) return res({ error: "El plat no pot acabar en el futur" }, 400);
    const t = q.edit.get(cleanLabel(label), startedAt, endedAt, id, userId);
    return t ? res(t) : res({ error: "No s'ha trobat el cronòmetre" }, 404);
  }

  // a pomodoro session (the parent dish): /api/sessions/<id>/edit (the label, also of its blocks, and
  // the start and the time of the blocks and breaks sent: { label, blocks?, descansos?: [{ id, startedAt?, ms? }] }),
  // .../comment, .../rating, .../delete (with its blocks and breaks). The one going on can't be edited or deleted
  const ms = path.match(/^\/api\/sessions\/(\d+)\/(edit|comment|rating|delete)$/);
  if (ms) {
    const id = Number(ms[1]);
    if (!sq.owns.get(id, userId)) return res({ error: "No s'ha trobat la sessió" }, 404);
    const item = () => { const i = sq.item.get(userId, id); return i ? res(withSteps(i)) : res({ ok: true }); };
    if (ms[2] === "rating") {
      const { rating } = body;
      if (rating !== null && !(Number.isInteger(rating) && (rating as number) >= 1 && (rating as number) <= 5)) {
        return res({ error: "La valoració ha de ser d'1 a 5 estrelles" }, 400);
      }
      sq.rate.run(rating as number | null, id);
      return item();
    }
    if (ms[2] === "comment") {
      const { comment } = body;
      if (typeof comment !== "string") return res({ error: "Falta el comentari" }, 400);
      if (comment.length > MAX_COMMENT) return res({ error: `El comentari no pot passar de ${MAX_COMMENT} caràcters` }, 400);
      sq.comment.run(comment.replace(/\s+$/, ""), id);
      return item();
    }
    if (activeSession(userId) === id) return res({ error: "Aquesta sessió encara no ha acabat" }, 409);
    if (ms[2] === "delete") { sq.remove.run(id); return res({ ok: true }); }
    const { label } = body;
    const steps = editSteps(id, body, now);
    if (typeof steps === "string") return res({ error: steps }, 400);
    db.transaction(() => {
      relabelAll(id, cleanLabel(label));
      for (const s of steps) (s.tipus === "bloc" ? sq.blockTime : sq.breakTime).run(s.startedAt, s.endedAt, s.id, id);
    })();
    return item();
  }
  return null;
}

export const OPERACIONS = { start: startPlat, stop: stopPlat, pause: pausePlat, label: labelPlat, item: itemApi };

async function timersApi(req: Request, path: string): Promise<Response> {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return json({ error: "No has iniciat sessió" }, 401);
  const userId = session.user.id;
  if ((session.user as { mustChangePassword?: boolean }).mustChangePassword) {
    return json({ error: "Abans has de canviar la contrasenya" }, 403);
  }
  const r = await timersOf(req, path, userId);
  // my other devices and my friends (what they can see of it), at once
  if (req.method === "POST" && r.ok && session.user.email !== DEMO_EMAIL) { canvia(userId, "plats"); avisaAmics(userId); }
  return r;
}

async function timersOf(req: Request, path: string, userId: string): Promise<Response> {
  // the app asks for its timers every time it opens: that's a visit (one a day per user, for the admin panel)
  if (req.method === "GET" && path === "/api/timers") markSeen(userId);
  // a pomodoro going on: the next block starts when the break has ended, before anything else
  advance(userId);
  // the series, if there is one: { blocks, blockMs, breakMs, done, label, food, breakEndsAt } (breakEndsAt: in a break)
  const pomodoro = () => planOf(userId) ?? null;

  // every finished timer, for the stats (grouped in the browser, in the viewer's time zone)
  // every finished timer (for the charts); with the same filters as /api/timers, only the ones that match
  if (req.method === "GET" && path === "/api/timers/all") {
    const params = new URL(req.url).searchParams;
    const f = timerFilter(params);
    if (typeof f === "string") return json({ error: f }, 400);
    if (!f.where.length) return json(q.all.all(userId));
    // the timers of the items that match (all the blocks of a session that matches)
    return json(db.query<{ sessioId: number | null; label: string; food: string; startedAt: number; endedAt: number }, (string | number)[]>(
      `SELECT t.sessioId, t.label, t.food, t.startedAt, t.endedAt FROM timer t JOIN (SELECT id, sessio FROM ${ITEMS} WHERE ${f.where.join(" AND ")}) i
         ON (i.sessio = 0 AND t.id = i.id) OR (i.sessio = 1 AND t.sessioId = i.id)
       WHERE t.userId = ?1 AND t.endedAt IS NOT NULL ORDER BY t.startedAt`)
      .all(userId, ...f.args));
  }
  if (req.method === "GET" && path === "/api/timers") {
    // ?limit=N: how many finished timers to send (0 = all of them)
    // ?sort=data|etiqueta|temps and ?dir=asc|desc: the order of the list (default: newest first); filters: see timerFilter
    const params = new URL(req.url).searchParams;
    const n = Number(params.get("limit") ?? 10);
    const limit = Number.isSafeInteger(n) && n > 0 ? n : -1;
    const f = timerFilter(params);
    if (typeof f === "string") return json({ error: f }, 400);
    const where = f.where.length ? "WHERE " + f.where.join(" AND ") : "";
    const args = [userId, ...f.args];
    const recent = db.query<Item, (string | number)[]>(
      `SELECT * FROM ${ITEMS} ${where} ORDER BY ${f.order}, startedAt DESC LIMIT ?`).all(...args, limit).map(withSteps);
    // how many match and their time in total (for "mostra'n més" and the summary of the filters)
    const sum = db.query<{ n: number; ms: number | null }, (string | number)[]>(
      `SELECT COUNT(*) AS n, SUM(ms) AS ms FROM ${ITEMS} ${where}`).get(...args);
    const last = q.last.get(userId);
    return json({ versio: versio(userId, "plats"), running: q.running.get(userId), pomodoro: pomodoro(), recent, last: last ? withSteps(last) : null, total: sum?.n ?? 0, totalMs: sum?.ms ?? 0,
      unlocked: unlockedOf.all(userId).map((u) => u.food), temporada: temporada(Date.now()) });
  }
  if (req.method === "POST" && path === "/api/timers/start") return send(startPlat(userId, await readBody(req), Date.now()));
  // what was done on a device, with the time of each thing (also without a connection): see sincro.ts
  if (req.method === "POST" && path === "/api/timers/sync") {
    return send(sincronitza(userId, await readBody(req), OPERACIONS));
  }
  // go on with a dish that was stopped, as another part of it: { clau: "t<id>" | "s<id>" }
  if (req.method === "POST" && path === "/api/timers/reopen") {
    const no = reopen(userId, (await readBody(req)).clau);
    return no ? json({ error: no }, 409) : json({ ok: true });
  }
  // from an extended block to its break (or to the next block, without breaks)
  if (req.method === "POST" && path === "/api/timers/break") {
    return takeBreak(userId) ? json({ pomodoro: pomodoro() }) : json({ error: "Ara no toca cap descans" }, 409);
  }
  if (req.method === "POST" && path === "/api/timers/stop") {
    const { label } = await readBody(req);
    return send(stopPlat(userId, cleanLabel(label), Date.now()));
  }
  if (req.method === "POST" && (path === "/api/timers/pause" || path === "/api/timers/resume")) return send(pausePlat(userId, path.endsWith("resume"), Date.now()));
  if (req.method === "POST" && path === "/api/timers/label") return send(labelPlat(userId, (await readBody(req)).label));

  // every finished timer as a standard CSV file (RFC 4180), to use in other apps
  if (req.method === "GET" && path === "/api/timers/export") {
    const cell = (v: string | number) => (/[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const hms = (ms: number) => {
      const t = Math.round(ms / 1000);
      return `${Math.floor(t / 3600)}:${String(Math.floor(t / 60) % 60).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
    };
    const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
    const rows = q.exportAll.all(userId).map((t) => [iso(t.startedAt), iso(t.endedAt), t.label, t.food, hms(t.endedAt - t.startedAt), Math.round((t.endedAt - t.startedAt) / 1000), t.rating ?? "", t.comment]);
    const csv = [["inici", "fi", "etiqueta", "plat", "durada", "durada_segons", "valoracio", "comentari"], ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
    const name = `reheated-nachos-${new Date().toISOString().slice(0, 10)}.csv`;
    return new Response(csv, { headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "no-store",
    } });
  }

  if (req.method === "POST") {
    const r = itemApi(userId, path, await readBody(req));
    if (r) return send(r);
  }
  return json({ error: "No trobat" }, 404);
}

const sq = {
  owns: db.query<{ id: number }, [number, string]>("SELECT id FROM sessio WHERE id = ? AND userId = ?"),
  item: db.query<Item, [string, number]>(`SELECT * FROM ${ITEMS} WHERE sessio = 1 AND id = ?2`),
  rate: db.query<null, [number | null, number]>("UPDATE sessio SET rating = ? WHERE id = ?"),
  comment: db.query<null, [string, number]>("UPDATE sessio SET comment = ? WHERE id = ?"),
  relabel: db.query<null, [string, number]>("UPDATE sessio SET label = ? WHERE id = ?"),
  relabelBlocks: db.query<null, [string, number]>("UPDATE timer SET label = ? WHERE sessioId = ?"),
  sessionOf: db.query<{ sessioId: number | null; startedAt: number; endedAt: number | null }, [number, string]>("SELECT sessioId, startedAt, endedAt FROM timer WHERE id = ? AND userId = ?"),
  blockTime: db.query<null, [number, number, number, number]>("UPDATE timer SET startedAt = ?, endedAt = ? WHERE id = ? AND sessioId = ? AND endedAt IS NOT NULL"),
  breakTime: db.query<null, [number, number, number, number]>("UPDATE descans SET startedAt = ?, endedAt = ? WHERE id = ? AND sessioId = ?"),
  // its blocks and breaks go with it (ON DELETE CASCADE)
  remove: db.query<null, [number]>("DELETE FROM sessio WHERE id = ?"),
};

// nginx appends the visitor's real IP at the end of X-Forwarded-For; anything before it
// was sent by the client and can be faked. Better Auth (rate limiting) only trusts a
// single value, so keep just the last one. Only nginx can reach this server (127.0.0.1).
function withClientIp(req: Request): Request {
  const xff = req.headers.get("x-forwarded-for");
  if (!xff || !xff.includes(",")) return req;
  const headers = new Headers(req.headers);
  headers.set("x-forwarded-for", xff.split(",").pop()!.trim());
  return new Request(req, { headers });
}

// ---- public demo ----
// Better Auth endpoints that would change or delete the account: refused for the demo user
const ACCOUNT_CHANGES = /^\/api\/auth\/(change-password|set-password|change-email|update-user|delete-user|unlink-account)\/?$/;

const isDemo = async (req: Request) => (await auth.api.getSession({ headers: req.headers }))?.user.email === DEMO_EMAIL;

// each visit to /app/demo creates a session: at most DEMO_LIMIT per IP and minute
const DEMO_LIMIT = 10;
const demoVisits = new Map<string, { n: number; until: number }>();
function demoAllowed(req: Request): boolean {
  const ip = withClientIp(req).headers.get("x-forwarded-for") ?? "local";
  const now = Date.now();
  for (const [k, v] of demoVisits) if (v.until < now) demoVisits.delete(k);
  const v = demoVisits.get(ip) ?? { n: 0, until: now + 60_000 };
  v.n++;
  demoVisits.set(ip, v);
  return v.n <= DEMO_LIMIT;
}

// signs in as the demo user and goes to the app. Someone already signed in keeps their own session.
async function demoSignIn(req: Request): Promise<Response> {
  const home = new Response(null, { status: 302, headers: { location: `${BASE}/`, "cache-control": "no-store" } });
  if (await auth.api.getSession({ headers: req.headers })) return home;
  if (!demoAllowed(req)) return new Response("Massa intents seguits. Espera una mica i torna-ho a provar.", { status: 429 });
  try {
    const { headers } = await auth.api.demoSignIn({ headers: req.headers, returnHeaders: true });
    for (const c of headers.getSetCookie()) home.headers.append("set-cookie", c);
    return home;
  } catch (e) {
    console.error("demo:", (e as Error).message);
    return new Response("La demo no està disponible ara mateix.", { status: 503 });
  }
}

// ---- before anything that sends email (correu.ts has the limits and the reasons) ----
const SENDS_EMAIL: Record<string, Action> = {
  "/api/auth/sign-up/email": "registre",
  "/api/auth/request-password-reset": "recupera",
  "/api/auth/send-verification-email": "reenvia",
  "/api/auth/change-email": "canvi",
};
// the forms send what's in their hidden field (only bots fill it in) in this header
const TRAP_HEADER = "x-web";
const same = () => json({ status: true });   // what a request that sends email answers when it worked
async function guardEmail(req: Request, path: string): Promise<Response | null> {
  const ip = ipOf(req);
  if (isBanned(ip)) return json({ error: "No és possible ara mateix." }, 403);
  const action = SENDS_EMAIL[path.replace(/\/$/, "")];
  if (!action || req.method !== "POST") return null;
  const body = await req.clone().json().catch(() => ({}));
  const raw = body?.email ?? body?.newEmail;
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : undefined;
  switch (check(ip, action, !!req.headers.get(TRAP_HEADER), email)) {
    case null: return null;
    // a bot: it believes it worked
    case "parany": return same();
    case "ban": return json({ error: "No és possible ara mateix." }, 403);
    case "limit": return json({ error: "Massa intents. Torna-ho a provar demà." }, 429);
    case "temporal": return json({ error: "Fes servir un correu que no sigui temporal." }, 400);
  }
}

const page = Bun.file(new URL("./public/index.html", import.meta.url));

const privacy = Bun.file(new URL("./public/privacitat.html", import.meta.url));

Bun.serve({
  port: PORT,
  hostname: process.env.HOST ?? "127.0.0.1",
  async fetch(req, server) {
    const full = new URL(req.url).pathname;
    if (full === OLD_BASE || full.startsWith(`${OLD_BASE}/`)) return Response.redirect(`${BASE}/`, 301);
    if (full === BASE) return Response.redirect(`${BASE}/`, 301);
    if (!full.startsWith(`${BASE}/`)) return new Response("No trobat", { status: 404 });
    const path = full.slice(BASE.length);
    if (path.startsWith("/api/auth/")) {
      if (ACCOUNT_CHANGES.test(path) && (await isDemo(req))) return json({ error: "El compte demo no es pot modificar" }, 403);
      const blocked = await guardEmail(withClientIp(req), path);
      if (blocked) return blocked;
      return auth.handler(withClientIp(req));
    }
    // public: the privacy page, and how to delete the account
    if (path === "/privacitat") return new Response(privacy, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
    if (path === "/demo" || path === "/demo/") return demoSignIn(req);
    if (path.startsWith("/api/admin/")) return adminApi(req, path);
    // (it stays open: without its usual limit of seconds without sending anything)
    if (path === "/api/events" && req.method === "GET") { server.timeout(req, 0); return eventsApi(req); }
    if (path.startsWith("/api/timers") || path.startsWith("/api/sessions/")) return timersApi(req, path);
    if (path === "/api/account/password") return passwordApi(req);
    if (path === "/api/account/delete") return deleteAccountApi(req);
    if (path === "/api/account/settings") return settingsApi(req);
    if (path === "/api/recipes" || path.startsWith("/api/recipes/")) return recipesApi(req, path);
    if (path === "/api/account/avatar") return avatarApi(req);
    const avatar = path.match(/^\/api\/avatar\/([\w-]+)$/);
    if (avatar && req.method === "GET") return avatarImage(req, avatar[1]!);
    if (path === "/api/friends" || path.startsWith("/api/friends/")) return friendsApi(req, path);
    // no-cache: the browser always checks for a newer page (otherwise phones keep showing old versions)
    if (path === "/") return new Response(page, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
    const section = path.match(/^\/([\w-]+)\/?$/)?.[1];
    if (section && SECTIONS.includes(section)) {
      // sections need a session: without one, go to the main page, which shows the sign-in form
      const session = await auth.api.getSession({ headers: req.headers });
      if (!session) return Response.redirect(`${BASE}/`, 302);
      if (NOT_FOR_DEMO.includes(section) && session.user.email === DEMO_EMAIL) return Response.redirect(`${BASE}/`, 302);
      // the admin panel, only for admins (who have already chosen their own password)
      const me = session.user as typeof session.user & { isAdmin?: boolean; mustChangePassword?: boolean };
      if (section === "admin" && (!me.isAdmin || me.mustChangePassword)) return Response.redirect(`${BASE}/`, 302);
      if (path.endsWith("/")) return Response.redirect(`${BASE}/${section}`, 301);
      return new Response(page, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
    }
    // installable web app (PWA): manifest and service worker, never cached so updates show up at once
    if (path === "/manifest.webmanifest" || path === "/sw.js" || path === "/fora-linia.js") {
      const type = path.endsWith(".js") ? "text/javascript; charset=utf-8" : "application/manifest+json";
      return new Response(Bun.file(new URL(`./public${path}`, import.meta.url)), { headers: { "content-type": type, "cache-control": "no-cache" } });
    }
    // images next to the page (only plain file names, no subfolders)
    if (/^\/[\w-]+\.(webp|png|ico|svg|mp3)$/.test(path)) {
      const img = Bun.file(new URL(`./public${path}`, import.meta.url));
      if (await img.exists()) return new Response(img, { headers: { "cache-control": "public, max-age=86400" } });
    }
    return new Response("No trobat", { status: 404 });
  },
});

console.log(`reheated nachos a http://localhost:${PORT}${BASE}/`);
