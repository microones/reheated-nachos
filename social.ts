// Friends ("amics") and account settings. Used by server.ts for /api/friends/* and /api/account/settings.
//
// Privacy rules:
// - Sending a request never reveals whether an email has an account: the answer is the same either
//   way, and requests are stored by email (if that person signs up later, they will see it).
// - A friend only ever sees what the other person shares (settings): their stats, their labels,
//   whether they are heating a dish right now and their email (all on by default).
//   Comments and ratings are never shared.
// - A friend's friends: how many, and the list (photo and name, never the email). Somebody who is a
//   friend of a friend but not mine only shows me their photo and name (nothing else), and I can send
//   them a request without ever seeing their email.
// - Nicknames: the name I give a friend (like on Discord) is only mine. Nobody else ever sees it,
//   not even that friend; everywhere I see them, I see the nickname instead of their name.
// - The demo account has no friends section.
import { auth, db, DEMO_EMAIL } from "./auth";
import { advance } from "./pomodoro";

db.exec(`
  CREATE TABLE IF NOT EXISTS friend_request (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    fromId    TEXT    NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    toEmail   TEXT    NOT NULL,
    createdAt INTEGER NOT NULL,
    UNIQUE (fromId, toEmail)
  );
  CREATE INDEX IF NOT EXISTS friend_request_to ON friend_request (toEmail);
  -- one row per friendship, with userA < userB
  CREATE TABLE IF NOT EXISTS friendship (
    userA     TEXT    NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    userB     TEXT    NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (userA, userB)
  );
  CREATE INDEX IF NOT EXISTS friendship_b ON friendship (userB);
  -- profile photo: a small square image (the browser crops and shrinks it before sending)
  CREATE TABLE IF NOT EXISTS avatar (
    userId    TEXT    PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
    image     BLOB    NOT NULL,
    type      TEXT    NOT NULL,
    updatedAt INTEGER NOT NULL
  );
  -- what each user shares with their friends; no row = the defaults
  CREATE TABLE IF NOT EXISTS settings (
    userId      TEXT    PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
    shareStats  INTEGER NOT NULL DEFAULT 1,
    shareLabels INTEGER NOT NULL DEFAULT 1,
    shareLive   INTEGER NOT NULL DEFAULT 1
  );
`);

// at most this many friend requests sent per user in 24 hours
const MAX_REQUESTS_PER_DAY = 30;
// profile photos: the browser sends 256x256; anything bigger than this is refused
const MAX_AVATAR_BYTES = 300_000;

type Settings = { shareStats: boolean; shareLabels: boolean; shareLive: boolean; shareEmail: boolean };

// colour theme of the app (only for oneself, never shown to friends): any colour, always stored as
// lowercase "#rrggbb". keepIcon = the logo, the icons and the heating food stay red whatever the theme
export const DEFAULT_THEME = "#f0302a";
const isThemeColour = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/.test(v);
const hasColumn = (table: string, col: string) =>
  db.query<{ name: string }, []>(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
for (const [col, def] of [["theme", `TEXT NOT NULL DEFAULT '${DEFAULT_THEME}'`], ["keepIcon", "INTEGER NOT NULL DEFAULT 0"]]) {
  if (!hasColumn("settings", col)) db.exec(`ALTER TABLE settings ADD COLUMN ${col} ${def}`);
}
// hideEmail: the email is not shown to friends (off by default). When it was added, sharing the
// labels became the default, and it was switched on for everybody
if (!hasColumn("settings", "hideEmail")) {
  db.exec("ALTER TABLE settings ADD COLUMN hideEmail INTEGER NOT NULL DEFAULT 0; UPDATE settings SET shareLabels = 1");
}
// the charts of the stats one doesn't want to see (only for oneself): a comma-separated list of CHARTS
export const CHARTS = ["temps", "plats", "etiquetes", "calendari"] as const;
if (!hasColumn("settings", "hiddenCharts")) db.exec("ALTER TABLE settings ADD COLUMN hiddenCharts TEXT NOT NULL DEFAULT ''");
// the nickname that ownerId gives targetId (only ownerId sees it)
db.exec(`
  CREATE TABLE IF NOT EXISTS friend_nickname (
    ownerId   TEXT    NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    targetId  TEXT    NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    nickname  TEXT    NOT NULL,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (ownerId, targetId)
  );
`);
const MAX_NICKNAME = 50;
// viaId: a request sent from a friend's list of friends (to somebody whose email I don't know): the
// requests I sent show their name, never the email
if (!hasColumn("friend_request", "viaId")) db.exec("ALTER TABLE friend_request ADD COLUMN viaId TEXT");
type Me = { id: string; email: string; name: string };

const q = {
  avatarAt: db.query<{ updatedAt: number }, [string]>("SELECT updatedAt FROM avatar WHERE userId = ?"),
  avatar: db.query<{ image: Uint8Array; type: string; updatedAt: number }, [string]>("SELECT image, type, updatedAt FROM avatar WHERE userId = ?"),
  saveAvatar: db.query<null, [string, Uint8Array, string, number]>(
    `INSERT INTO avatar (userId, image, type, updatedAt) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (userId) DO UPDATE SET image = ?2, type = ?3, updatedAt = ?4`),
  deleteAvatar: db.query<null, [string]>("DELETE FROM avatar WHERE userId = ?"),
  settings: db.query<{ shareStats: number; shareLabels: number; shareLive: number; hideEmail: number }, [string]>(
    "SELECT shareStats, shareLabels, shareLive, hideEmail FROM settings WHERE userId = ?"),
  theme: db.query<{ theme: string; keepIcon: number; hiddenCharts: string }, [string]>("SELECT theme, keepIcon, hiddenCharts FROM settings WHERE userId = ?"),
  saveTheme: db.query<null, [string, string, number, string]>("UPDATE settings SET theme = ?2, keepIcon = ?3, hiddenCharts = ?4 WHERE userId = ?1"),
  saveSettings: db.query<null, [string, number, number, number, number]>(
    `INSERT INTO settings (userId, shareStats, shareLabels, shareLive, hideEmail) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT (userId) DO UPDATE SET shareStats = ?2, shareLabels = ?3, shareLive = ?4, hideEmail = ?5`),
  rename: db.query<null, [string, number, string]>("UPDATE user SET name = ?, updatedAt = ? WHERE id = ?"),
  userByEmail: db.query<{ id: string; name: string; email: string }, [string]>("SELECT id, name, email FROM user WHERE email = ?"),
  userById: db.query<{ id: string; name: string; email: string }, [string]>("SELECT id, name, email FROM user WHERE id = ?"),
  friends: db.query<{ id: string; name: string; email: string; since: number }, [string]>(`
    SELECT u.id, u.name, u.email, f.createdAt AS since FROM friendship f
    JOIN user u ON u.id = CASE WHEN f.userA = ?1 THEN f.userB ELSE f.userA END
    WHERE f.userA = ?1 OR f.userB = ?1 ORDER BY u.name COLLATE NOCASE`),
  areFriends: db.query<{ n: number }, [string, string]>("SELECT COUNT(*) AS n FROM friendship WHERE userA = ? AND userB = ?"),
  befriend: db.query<null, [string, string, number]>("INSERT OR IGNORE INTO friendship (userA, userB, createdAt) VALUES (?, ?, ?)"),
  unfriend: db.query<{ userA: string }, [string, string]>("DELETE FROM friendship WHERE userA = ? AND userB = ? RETURNING userA"),
  received: db.query<{ id: number; fromId: string; fromName: string; fromEmail: string; createdAt: number }, [string]>(`
    SELECT r.id, r.fromId, u.name AS fromName, u.email AS fromEmail, r.createdAt FROM friend_request r
    JOIN user u ON u.id = r.fromId WHERE r.toEmail = ? ORDER BY r.createdAt DESC`),
  sent: db.query<{ id: number; toEmail: string; viaId: string | null; viaName: string | null; createdAt: number }, [string]>(
    `SELECT r.id, r.toEmail, r.viaId, u.name AS viaName, r.createdAt FROM friend_request r
     LEFT JOIN user u ON u.id = r.viaId WHERE r.fromId = ? ORDER BY r.createdAt DESC`),
  sendRequestVia: db.query<null, [string, string, number, string]>(
    "INSERT OR IGNORE INTO friend_request (fromId, toEmail, createdAt, viaId) VALUES (?, ?, ?, ?)"),
  // somebody is a friend of a friend of mine
  common: db.query<{ one: number }, [string, string]>(`
    SELECT 1 AS one FROM friendship a JOIN friendship b
      ON (CASE WHEN a.userA = ?1 THEN a.userB ELSE a.userA END) = (CASE WHEN b.userA = ?2 THEN b.userB ELSE b.userA END)
    WHERE (a.userA = ?1 OR a.userB = ?1) AND (b.userA = ?2 OR b.userB = ?2) LIMIT 1`),
  nicknames: db.query<{ targetId: string; nickname: string }, [string]>("SELECT targetId, nickname FROM friend_nickname WHERE ownerId = ?"),
  setNickname: db.query<null, [string, string, string, number]>(
    `INSERT INTO friend_nickname (ownerId, targetId, nickname, updatedAt) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (ownerId, targetId) DO UPDATE SET nickname = ?3, updatedAt = ?4`),
  clearNickname: db.query<null, [string, string]>("DELETE FROM friend_nickname WHERE ownerId = ? AND targetId = ?"),
  friendCount: db.query<{ n: number }, [string]>("SELECT COUNT(*) AS n FROM friendship WHERE userA = ?1 OR userB = ?1"),
  // a request between two people, in one direction (by the email it was sent to)
  requestTo: db.query<{ id: number }, [string, string]>("SELECT id FROM friend_request WHERE fromId = ? AND toEmail = ?"),
  request: db.query<{ id: number; fromId: string; toEmail: string }, [number]>("SELECT id, fromId, toEmail FROM friend_request WHERE id = ?"),
  sendRequest: db.query<null, [string, string, number]>("INSERT OR IGNORE INTO friend_request (fromId, toEmail, createdAt) VALUES (?, ?, ?)"),
  deleteRequest: db.query<null, [number]>("DELETE FROM friend_request WHERE id = ?"),
  deleteBetween: db.query<null, [string, string, string, string]>(
    "DELETE FROM friend_request WHERE (fromId = ? AND toEmail = ?) OR (fromId = ? AND toEmail = ?)"),
  sentToday: db.query<{ n: number }, [string, number]>("SELECT COUNT(*) AS n FROM friend_request WHERE fromId = ? AND createdAt > ?"),
  // what a friend may see of someone: finished timers (no comments or ratings), the running one,
  // and the time since a given moment (for "this week, together, you have...")
  timers: db.query<{ label: string; food: string; startedAt: number; endedAt: number }, [string]>(
    "SELECT label, food, startedAt, endedAt FROM timer WHERE userId = ? AND endedAt IS NOT NULL ORDER BY startedAt"),
  running: db.query<{ label: string; food: string; startedAt: number; pausedAt: number | null; pausedMs: number }, [string]>(
    "SELECT label, food, startedAt, pausedAt, pausedMs FROM timer WHERE userId = ? AND endedAt IS NULL LIMIT 1"),
  since: db.query<{ ms: number | null }, [string, number]>(
    "SELECT SUM(endedAt - startedAt) AS ms FROM timer WHERE userId = ? AND endedAt IS NOT NULL AND startedAt >= ?"),
  // has heated anything since then (finished or still running)
  activeSince: db.query<{ one: number }, [string, number]>(
    "SELECT 1 AS one FROM timer WHERE userId = ? AND startedAt >= ? LIMIT 1"),
};

// a friend counts as "actiu recentment" if they heated something in the last 8 days
const RECENT_MS = 8 * 86_400_000;

function themeOf(userId: string) {
  const t = q.theme.get(userId);
  return { theme: t && isThemeColour(t.theme) ? t.theme : DEFAULT_THEME, keepIcon: !!t?.keepIcon,
    hiddenCharts: (t?.hiddenCharts ?? "").split(",").filter((c) => (CHARTS as readonly string[]).includes(c)) };
}

export function settingsOf(userId: string): Settings {
  const s = q.settings.get(userId);
  return s
    ? { shareStats: !!s.shareStats, shareLabels: !!s.shareLabels, shareLive: !!s.shareLive, shareEmail: !s.hideEmail }
    : { shareStats: true, shareLabels: true, shareLive: true, shareEmail: true };
}

const json = (data: unknown, status = 200) => Response.json(data, { status });
async function readBody(req: Request): Promise<Record<string, unknown>> {
  try { return ((await req.json()) ?? {}) as Record<string, unknown>; } catch { return {}; }
}
const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
const areFriends = (a: string, b: string) => (q.areFriends.get(...pair(a, b))?.n ?? 0) > 0;
const friendOfFriend = (me: string, other: string) => me !== other && !!q.common.get(me, other);
// the email of a friend, unless they hide it
const emailOf = (u: { id: string; email: string }) => (settingsOf(u.id).shareEmail ? u.email : null);
// how I stand with somebody: "jo", "amic", "enviada" (I asked them), "rebuda" (they asked me) or "cap"
function relation(me: Me, other: { id: string; email: string }) {
  if (other.id === me.id) return "jo";
  if (areFriends(me.id, other.id)) return "amic";
  if (q.requestTo.get(me.id, other.email.toLowerCase())) return "enviada";
  if (q.requestTo.get(other.id, me.email)) return "rebuda";
  return "cap";
}

// signed in, not the demo account, password already changed
async function me(req: Request): Promise<Me | Response> {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return json({ error: "No has iniciat sessió" }, 401);
  const u = session.user as typeof session.user & { mustChangePassword?: boolean };
  if (u.mustChangePassword) return json({ error: "Abans has de canviar la contrasenya" }, 403);
  if (u.email === DEMO_EMAIL) return json({ error: "Al compte demo no hi ha amics ni configuració" }, 403);
  return { id: u.id, email: u.email.toLowerCase(), name: u.name };
}

// the running timer as a friend may see it (only if they share it; the label only if they share labels)
// (first brings their pomodoro up to date, if they have one going: the blocks and the stats that come after
// it in the same answer are then right too)
function liveOf(userId: string, s: Settings) {
  advance(userId);
  if (!s.shareLive) return null;
  const r = q.running.get(userId);
  if (!r) return null;
  return { startedAt: r.startedAt, pausedAt: r.pausedAt, pausedMs: r.pausedMs, food: r.food, label: s.shareLabels ? r.label : null };
}

// version of someone's photo (when it changed), or null if they have none: the browser asks for
// api/avatar/<id>?v=<version>, so a new photo is never hidden by the cache
const avatarOf = (userId: string) => q.avatarAt.get(userId)?.updatedAt ?? null;

// only these formats, checked by their first bytes (not by what the browser says)
function imageType(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  const txt = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  if (txt(0, 4) === "RIFF" && txt(8, 4) === "WEBP") return "image/webp";
  return null;
}

// ---- /api/account/avatar: put (POST, the image bytes as the body) or remove (DELETE) my photo ----
export async function avatarApi(req: Request): Promise<Response> {
  const u = await me(req);
  if (u instanceof Response) return u;
  if (req.method === "DELETE") { q.deleteAvatar.run(u.id); return json({ avatar: null }); }
  if (req.method !== "POST") return json({ error: "No trobat" }, 404);
  if (Number(req.headers.get("content-length") || 0) > MAX_AVATAR_BYTES) return json({ error: "La foto és massa gran" }, 413);
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > MAX_AVATAR_BYTES) return json({ error: "La foto és massa gran" }, 413);
  const type = imageType(bytes);
  if (!type) return json({ error: "La foto ha de ser JPEG, PNG o WebP" }, 400);
  const now = Date.now();
  q.saveAvatar.run(u.id, bytes, type, now);
  return json({ avatar: now });
}

// ---- /api/avatar/<id>: a photo, only for its owner and their friends ----
export async function avatarImage(req: Request, id: string): Promise<Response> {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return json({ error: "No has iniciat sessió" }, 401);
  // (also for friends of friends: they show up in a friend's list of friends)
  // (and for admins: the admin panel shows everybody's)
  const viewer = session.user.id, isAdmin = !!(session.user as { isAdmin?: boolean }).isAdmin;
  const a = id === viewer || isAdmin || areFriends(viewer, id) || friendOfFriend(viewer, id) ? q.avatar.get(id) : null;
  if (!a) return json({ error: "No trobat" }, 404);
  return new Response(a.image, { headers: {
    "content-type": a.type,
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'",
    // the address changes (?v=) with each new photo; private: only this browser keeps it
    "cache-control": "private, max-age=31536000, immutable",
  } });
}

// ---- /api/account/settings: visible name and what is shared with friends ----
export async function settingsApi(req: Request): Promise<Response> {
  const u = await me(req);
  if (u instanceof Response) return u;
  if (req.method === "GET") return json({ name: u.name, email: u.email, avatar: avatarOf(u.id), ...settingsOf(u.id), ...themeOf(u.id) });
  if (req.method !== "POST") return json({ error: "No trobat" }, 404);
  const body = await readBody(req);
  if (body.theme !== undefined && !isThemeColour(body.theme)) return json({ error: "Color no vàlid" }, 400);
  if (body.keepIcon !== undefined && typeof body.keepIcon !== "boolean") return json({ error: "Valor no vàlid" }, 400);
  if (body.hiddenCharts !== undefined && !(Array.isArray(body.hiddenCharts) && body.hiddenCharts.every((c) => (CHARTS as readonly unknown[]).includes(c))))
    return json({ error: "Gràfiques no vàlides" }, 400);
  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : "";
    if (!name) return json({ error: "El nom no pot quedar buit" }, 400);
    q.rename.run(name, Date.now(), u.id);
  }
  const s = settingsOf(u.id);
  for (const k of ["shareStats", "shareLabels", "shareLive", "shareEmail"] as const) {
    if (typeof body[k] === "boolean") s[k] = body[k] as boolean;
  }
  q.saveSettings.run(u.id, +s.shareStats, +s.shareLabels, +s.shareLive, +!s.shareEmail);
  const t = themeOf(u.id);
  if (typeof body.theme === "string") t.theme = body.theme;
  if (typeof body.keepIcon === "boolean") t.keepIcon = body.keepIcon;
  if (Array.isArray(body.hiddenCharts)) t.hiddenCharts = CHARTS.filter((c) => (body.hiddenCharts as unknown[]).includes(c));
  q.saveTheme.run(u.id, t.theme, +t.keepIcon, t.hiddenCharts.join(","));
  return json({ name: q.userById.get(u.id)?.name ?? u.name, email: u.email, avatar: avatarOf(u.id), ...s, ...t });
}

// ---- /api/friends/* ----
export async function friendsApi(req: Request, path: string): Promise<Response> {
  const u = await me(req);
  if (u instanceof Response) return u;

  // everything the friends page needs. ?since=<ms> (start of the viewer's week, in their time zone)
  // adds how much each friend who shares their stats has heated since then
  // my nicknames for my friends (only mine: nickname = null if I gave them none)
  const nicks = new Map(q.nicknames.all(u.id).map((n) => [n.targetId, n.nickname]));
  const nick = (id: string) => nicks.get(id) ?? null;

  if (req.method === "GET" && path === "/api/friends") {
    const since = Number(new URL(req.url).searchParams.get("since"));
    const friends = q.friends.all(u.id).map((f) => {
      const s = settingsOf(f.id);
      return {
        id: f.id, name: f.name, nickname: nick(f.id), email: s.shareEmail ? f.email : null, avatar: avatarOf(f.id),
        live: liveOf(f.id, s),
        weekMs: s.shareStats && Number.isSafeInteger(since) && since > 0 ? q.since.get(f.id, since)?.ms ?? 0 : null,
        // only told if they share their stats (otherwise it would say when they use the app)
        recent: s.shareStats ? !!q.activeSince.get(f.id, Date.now() - RECENT_MS) : false,
      };
    });
    return json({
      avatar: avatarOf(u.id),
      friends,
      received: q.received.all(u.email).map(({ id, fromId, fromName, fromEmail }) => ({ id, name: fromName, email: emailOf({ id: fromId, email: fromEmail }) })),
      // sent from a friend's list: by name (I never saw their email); by email: the one I typed
      sent: q.sent.all(u.id).map(({ id, toEmail, viaId, viaName }) => (viaId ? { id, name: viaName ?? "" } : { id, email: toEmail })),
    });
  }

  // send a request. The answer is the same whether or not that email has an account.
  // With { id } instead: to a friend of a friend (from a friend's list of friends), whose email I don't know
  if (req.method === "POST" && path === "/api/friends/request") {
    const body = await readBody(req);
    if (body.id !== undefined) {
      const other = typeof body.id === "string" && friendOfFriend(u.id, body.id) ? q.userById.get(body.id) : null;
      if (!other) return json({ error: "No pots enviar-li una sol·licitud" }, 404);
      if (areFriends(u.id, other.id)) return json({ error: "Ja sou amics" }, 409);
      const to = other.email.toLowerCase();
      const theirs = q.requestTo.get(other.id, u.email);
      if (theirs) {
        db.transaction(() => {
          q.befriend.run(...pair(u.id, other.id), Date.now());
          q.deleteBetween.run(other.id, u.email, u.id, to);
        })();
        return json({ ok: true, friend: { id: other.id, name: other.name } });
      }
      if (!q.requestTo.get(u.id, to) && (q.sentToday.get(u.id, Date.now() - 86_400_000)?.n ?? 0) >= MAX_REQUESTS_PER_DAY) {
        return json({ error: "Has enviat massa sol·licituds avui. Torna-ho a provar demà." }, 429);
      }
      q.sendRequestVia.run(u.id, to, Date.now(), other.id);
      return json({ ok: true });
    }
    const { email } = body;
    const to = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || to.length > 200) return json({ error: "El correu no és vàlid" }, 400);
    if (to === u.email) return json({ error: "Aquest és el teu correu" }, 400);
    const other = q.userByEmail.get(to);
    if (other && areFriends(u.id, other.id)) return json({ error: "Ja sou amics" }, 409);
    // they had already asked me: we become friends straight away
    const theirs = other && q.received.all(u.email).find((r) => r.fromId === other.id);
    if (other && theirs) {
      db.transaction(() => {
        q.befriend.run(...pair(u.id, other.id), Date.now());
        q.deleteBetween.run(other.id, u.email, u.id, to);
      })();
      return json({ ok: true, friend: { id: other.id, name: other.name } });
    }
    if ((q.sentToday.get(u.id, Date.now() - 86_400_000)?.n ?? 0) >= MAX_REQUESTS_PER_DAY) {
      return json({ error: "Has enviat massa sol·licituds avui. Torna-ho a provar demà." }, 429);
    }
    q.sendRequest.run(u.id, to, Date.now());
    return json({ ok: true });
  }

  // accept or reject a request I received; cancel one I sent
  let m = path.match(/^\/api\/friends\/requests\/(\d+)\/(accept|reject|cancel)$/);
  if (req.method === "POST" && m) {
    const r = q.request.get(Number(m[1]));
    const action = m[2];
    const mine = r && (action === "cancel" ? r.fromId === u.id : r.toEmail === u.email);
    if (!r || !mine) return json({ error: "No s'ha trobat la sol·licitud" }, 404);
    if (action === "accept") {
      db.transaction(() => {
        q.befriend.run(...pair(u.id, r.fromId), Date.now());
        const from = q.userById.get(r.fromId);
        q.deleteBetween.run(r.fromId, u.email, u.id, from?.email.toLowerCase() ?? "");
      })();
    } else q.deleteRequest.run(r.id);
    return json({ ok: true });
  }

  // a friend's friends: photo and name (never the email), and how I stand with each of them
  m = path.match(/^\/api\/friends\/([\w-]+)\/friends$/);
  if (req.method === "GET" && m) {
    const id = m[1]!;
    if (id === u.id || !areFriends(u.id, id)) return json({ error: "No és amic teu" }, 404);
    return json(q.friends.all(id).map((f) => ({ id: f.id, name: f.name, nickname: nick(f.id), avatar: avatarOf(f.id), relation: relation(u, f) })));
  }

  // a friend's profile, with only what they share. Somebody who is only a friend of a friend: their
  // photo and name, and nothing else
  m = path.match(/^\/api\/friends\/([\w-]+)$/);
  if (req.method === "GET" && m) {
    const id = m[1]!;
    const f = id !== u.id && areFriends(u.id, id) ? q.userById.get(id) : null;
    if (!f) {
      const other = friendOfFriend(u.id, id) ? q.userById.get(id) : null;
      if (!other) return json({ error: "No és amic teu" }, 404);
      return json({ id: other.id, name: other.name, avatar: avatarOf(other.id), friend: false, relation: relation(u, other) });
    }
    const s = settingsOf(f.id);
    return json({
      id: f.id, name: f.name, nickname: nick(f.id), email: s.shareEmail ? f.email : null, avatar: avatarOf(f.id), friend: true,
      friendCount: q.friendCount.get(f.id)?.n ?? 0,
      shareStats: s.shareStats, shareLabels: s.shareLabels,
      // the charts they chose to see are the ones everybody sees on their profile
      hiddenCharts: themeOf(f.id).hiddenCharts,
      live: liveOf(f.id, s),
      timers: s.shareStats ? q.timers.all(f.id).map((t) => ({ ...t, label: s.shareLabels ? t.label : "" })) : null,
    });
  }

  // give a friend a nickname, or take it away ("")
  m = path.match(/^\/api\/friends\/([\w-]+)\/nickname$/);
  if (req.method === "POST" && m) {
    const id = m[1]!;
    if (id === u.id || !areFriends(u.id, id)) return json({ error: "No és amic teu" }, 404);
    const { nickname } = await readBody(req);
    if (typeof nickname !== "string") return json({ error: "Falta el nom" }, 400);
    const n = nickname.trim().replace(/\s+/g, " ");
    if (n.length > MAX_NICKNAME) return json({ error: `El nom no pot passar de ${MAX_NICKNAME} caràcters` }, 400);
    if (n) q.setNickname.run(u.id, id, n, Date.now()); else q.clearNickname.run(u.id, id);
    return json({ nickname: n || null });
  }

  m = path.match(/^\/api\/friends\/([\w-]+)\/remove$/);
  if (req.method === "POST" && m) {
    return q.unfriend.get(...pair(u.id, m[1]!)) ? json({ ok: true }) : json({ error: "No és amic teu" }, 404);
  }
  return json({ error: "No trobat" }, 404);
}
