// Friends ("amics") and account settings. Used by server.ts for /api/friends/* and /api/account/settings.
//
// Privacy rules:
// - Nobody ever sees anybody else's email (only admins, in their panel). People are added by name or by
//   username. Requests are stored by email, but that never leaves the server.
// - A friend only ever sees what the other person shares (settings): their stats, their labels,
//   and whether they are heating a dish right now (all on by default).
//   Comments and ratings are never shared.
// - A friend's friends: how many, and the list (photo, name and username). Somebody who is a
//   friend of a friend but not mine only shows me that (nothing else), and I can send them a request.
// - Anybody with an account can be found by their name or username (never by their email), and is suggested to the
//   friends of their friends, unless they switch it off (settings: findable, on by default). Only their
//   photo, name and username are shown, and how many friends we have in common. Switched off, a request can
//   still be sent to their exact username (then only the username is shown).
// - Nicknames: the name I give a friend (like on Discord) is only mine. Nobody else ever sees it,
//   not even that friend; everywhere I see them, I see the nickname instead of their name.
// - Drawings: only between friends, and only to one who is heating a dish, shares it and doesn't have "no molestar" on. Once closed, they stay
//   in the history of whoever received them, until they delete them (then so is the message) or they stop being friends.
// - The demo account has no friends section.
import { actiu, limit } from "./ajustos";
import { auth, BAD_GENDER, cleanUsername, db, DEMO_EMAIL, GENDERS, setGender, USERNAME, usernameTaken } from "./auth";
import { activeSession, advance } from "./pomodoro";
import { canvia, versio } from "./directe";
import { neveraDe } from "./nevera";
import { rebostDe } from "./rebost";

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

// profile photos: the browser sends 256x256; anything bigger than this is refused
const MAX_AVATAR_BYTES = 300_000;

type Settings = { shareStats: boolean; shareLabels: boolean; shareLive: boolean; shareRebost: boolean; findable: boolean };

// colour theme of the app (only for oneself, never shown to friends): any colour, always stored as
// lowercase "#rrggbb". keepIcon = the logo, the icons and the heating food stay red whatever the theme
export const DEFAULT_THEME = "#f0302a";
const isThemeColour = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/.test(v);
const hasColumn = (table: string, col: string) =>
  db.query<{ name: string }, []>(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
for (const [col, def] of [["theme", `TEXT NOT NULL DEFAULT '${DEFAULT_THEME}'`], ["keepIcon", "INTEGER NOT NULL DEFAULT 0"]]) {
  if (!hasColumn("settings", col)) db.exec(`ALTER TABLE settings ADD COLUMN ${col} ${def}`);
}
// the look is of the account, the same on every device. themeDark = the colour in dark mode ('' = the same one, which the page
// makes lighter if needed). appearance = 'sistema' (each device's own), 'clar', 'fosc' or 'nit' (dark grey) (NULL = never chosen).
// appearanceDark = with 'sistema', which one when the device is dark: 'fosc' or 'nit' (NULL = not asked yet)
for (const col of ["themeDark", "appearance", "appearanceDark"]) if (!hasColumn("settings", col)) db.exec(`ALTER TABLE settings ADD COLUMN ${col} TEXT`);
const APPEARANCES = ["sistema", "clar", "fosc", "nit"], DARK_APPEARANCES = ["fosc", "nit"];
// welcomed: has seen the first pop-up, where a new account chooses how it wants the app (who already had one doesn't need it)
if (!hasColumn("settings", "welcomed"))
  db.exec("ALTER TABLE settings ADD COLUMN welcomed INTEGER NOT NULL DEFAULT 0; INSERT OR IGNORE INTO settings (userId) SELECT id FROM user; UPDATE settings SET welcomed = 1");
// hideEmail: not used any more (since there are usernames, nobody sees anybody's email). When it was added, sharing the
// labels became the default, and it was switched on for everybody
if (!hasColumn("settings", "hideEmail")) {
  db.exec("ALTER TABLE settings ADD COLUMN hideEmail INTEGER NOT NULL DEFAULT 0; UPDATE settings SET shareLabels = 1");
}
// the charts of the stats one doesn't want to see (only for oneself): a comma-separated list of CHARTS
export const CHARTS = ["temps", "plats", "etiquetes", "calendari", "valoracions"] as const;
if (!hasColumn("settings", "hiddenCharts")) db.exec("ALTER TABLE settings ADD COLUMN hiddenCharts TEXT NOT NULL DEFAULT ''");
// chosenCharts: whether they have chosen them; until then, the two pies are hidden. (When it was added, who had
// hidden some had chosen; who had them all had never touched it)
const HIDDEN_BY_DEFAULT = ["plats", "etiquetes"];
if (!hasColumn("settings", "chosenCharts")) {
  db.exec("ALTER TABLE settings ADD COLUMN chosenCharts INTEGER NOT NULL DEFAULT 0; UPDATE settings SET chosenCharts = 1 WHERE hiddenCharts != ''");
}
// the advanced ones are the other way round: only those that somebody has added. They come from the ratings, which nobody
// else ever sees: friends aren't told
const ADVANCED_CHARTS = ["mitjanes", "evolucio"] as const;
if (!hasColumn("settings", "advancedCharts")) db.exec("ALTER TABLE settings ADD COLUMN advancedCharts TEXT NOT NULL DEFAULT ''");
// heatRanges: the cuts of the year's calendar, in minutes ("15,30,60"): 3 for the usual four colours, up to 7 for eight;
// '' = the default ones, which the page
// works out from the days of each person
if (!hasColumn("settings", "heatRanges")) db.exec("ALTER TABLE settings ADD COLUMN heatRanges TEXT NOT NULL DEFAULT ''");
const isHeatRanges = (v: unknown): v is number[] => Array.isArray(v) && v.length >= 3 && v.length <= 7 &&
  v.every((n, i) => Number.isInteger(n) && n >= 1 && n <= 1440 && (i === 0 || n > v[i - 1]));
// shareRebost: friends can see the pantry ("el rebost"): which dishes have been heated, and since when
if (!hasColumn("settings", "shareRebost")) db.exec("ALTER TABLE settings ADD COLUMN shareRebost INTEGER NOT NULL DEFAULT 1");
// hideName: can't be found by name nor suggested to friends of friends (off by default)
if (!hasColumn("settings", "hideName")) db.exec("ALTER TABLE settings ADD COLUMN hideName INTEGER NOT NULL DEFAULT 0");
// dnd ("no molestar"): friends can't send drawings, and see it on the photo. It holds the dish it was switched on
// for (dishOf), so it goes off by itself when that dish ends, however it ends
if (!hasColumn("settings", "dnd")) db.exec("ALTER TABLE settings ADD COLUMN dnd TEXT NOT NULL DEFAULT ''");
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
// drawingPopup: whoever receives a drawing wants it to open by itself in a pop-up (it stays on the main page either way)
if (!hasColumn("settings", "drawingPopup")) db.exec("ALTER TABLE settings ADD COLUMN drawingPopup INTEGER NOT NULL DEFAULT 0");
// little drawings ("dibuixets") sent to a friend who is heating a dish, with a message if they want. The friend sees them
// on the main page until they close them (seenAt), and then in their history until they delete them (deletedAt: the message
// is deleted, and the row only stays for the limit)
db.exec(`
  CREATE TABLE IF NOT EXISTS drawing (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    fromId  TEXT    NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    toId    TEXT    NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    icon    TEXT    NOT NULL,
    message TEXT    NOT NULL DEFAULT '',
    sentAt  INTEGER NOT NULL,
    seenAt  INTEGER
  );
  CREATE INDEX IF NOT EXISTS drawing_to ON drawing (toId, seenAt);
  CREATE INDEX IF NOT EXISTS drawing_from ON drawing (fromId, toId, sentAt);
`);
// (before there was a history, closing one deleted its message: those don't come back)
if (!hasColumn("drawing", "deletedAt")) db.exec("ALTER TABLE drawing ADD COLUMN deletedAt INTEGER; UPDATE drawing SET deletedAt = seenAt");
// the pictures: public/<icon>.png
export const DRAWINGS = ["cor-verd", "cor-vermell", "flama", "gat-actually", "gat-bracos"];
// one to each friend every hour; at most this many are shown at once (the newest), and the message as long as a comment
const DRAWING_EVERY_MS = 3_600_000, MAX_DRAWINGS_SHOWN = 30, HISTORY_PAGE = 30, MAX_MESSAGE = 20_000;
// plain text: without control characters (except line breaks and tabs) nor the ones that turn the text around
const cleanMessage = (v: string) => v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").trim();
// viaId: a request sent from a friend's list of friends (to somebody whose email I don't know): the
// requests I sent show their name or username, never the email
if (!hasColumn("friend_request", "viaId")) db.exec("ALTER TABLE friend_request ADD COLUMN viaId TEXT");
export type Me = { id: string; email: string; name: string };
// (the email only to know which requests are theirs: it is never sent to anybody else)
type Person = { id: string; name: string; username: string | null; email: string; gender?: string | null };

const MAX_SUGGESTED = 5;
// search by name: at least this many letters, this many results, and this many searches per user in an
// hour (so that nobody can get the list of everybody who has an account)
const MIN_SEARCH = 3, MAX_FOUND = 8, MAX_SEARCHES_PER_HOUR = 40;
// who can be found: a confirmed account that hasn't switched it off (not the demo, nor the deleted ones;
// nor a name that is really an email)
const FINDABLE = `SELECT u.id, u.name, u.username, u.email FROM user u LEFT JOIN settings s ON s.userId = u.id
  WHERE u.emailVerified = 1 AND COALESCE(s.hideName, 0) = 0 AND u.email <> '${DEMO_EMAIL}'
    AND u.email NOT LIKE '%@eliminat.invalid' AND u.name NOT LIKE '%@%' AND TRIM(u.name) <> ''`;

const q = {
  avatarAt: db.query<{ updatedAt: number }, [string]>("SELECT updatedAt FROM avatar WHERE userId = ?"),
  avatar: db.query<{ image: Uint8Array; type: string; updatedAt: number }, [string]>("SELECT image, type, updatedAt FROM avatar WHERE userId = ?"),
  saveAvatar: db.query<null, [string, Uint8Array, string, number]>(
    `INSERT INTO avatar (userId, image, type, updatedAt) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (userId) DO UPDATE SET image = ?2, type = ?3, updatedAt = ?4`),
  deleteAvatar: db.query<null, [string]>("DELETE FROM avatar WHERE userId = ?"),
  settings: db.query<{ shareStats: number; shareLabels: number; shareLive: number; shareRebost: number; hideName: number }, [string]>(
    "SELECT shareStats, shareLabels, shareLive, shareRebost, hideName FROM settings WHERE userId = ?"),
  theme: db.query<{ theme: string; themeDark: string | null; appearance: string | null; appearanceDark: string | null; welcomed: number; keepIcon: number; hiddenCharts: string; chosenCharts: number; advancedCharts: string }, [string]>("SELECT theme, themeDark, appearance, appearanceDark, welcomed, keepIcon, hiddenCharts, chosenCharts, advancedCharts FROM settings WHERE userId = ?"),
  saveTheme: db.query<null, [string, string, number, string, number, string | null, string | null, string | null, number, string]>("UPDATE settings SET theme = ?2, keepIcon = ?3, hiddenCharts = ?4, chosenCharts = ?5, themeDark = ?6, appearance = ?7, appearanceDark = ?8, welcomed = ?9, advancedCharts = ?10 WHERE userId = ?1"),
  saveSettings: db.query<null, [string, number, number, number, number, number]>(
    `INSERT INTO settings (userId, shareStats, shareLabels, shareLive, hideName, shareRebost) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT (userId) DO UPDATE SET shareStats = ?2, shareLabels = ?3, shareLive = ?4, hideName = ?5, shareRebost = ?6`),
  heatRanges: db.query<{ heatRanges: string }, [string]>("SELECT heatRanges FROM settings WHERE userId = ?"),
  setHeatRanges: db.query<null, [string, string]>("UPDATE settings SET heatRanges = ? WHERE userId = ?"),
  drawingPopup: db.query<{ drawingPopup: number }, [string]>("SELECT drawingPopup FROM settings WHERE userId = ?"),
  setDrawingPopup: db.query<null, [number, string]>("UPDATE settings SET drawingPopup = ? WHERE userId = ?"),
  dnd: db.query<{ dnd: string }, [string]>("SELECT dnd FROM settings WHERE userId = ?"),
  setDnd: db.query<null, [string, string]>("UPDATE settings SET dnd = ? WHERE userId = ?"),
  runningId: db.query<{ id: number }, [string]>("SELECT id FROM timer WHERE userId = ? AND endedAt IS NULL LIMIT 1"),
  rename: db.query<null, [string, number, string]>("UPDATE user SET name = ?, updatedAt = ? WHERE id = ?"),
  setUsername: db.query<null, [string, number, string]>("UPDATE user SET username = ?, updatedAt = ? WHERE id = ?"),
  userByUsername: db.query<Person, [string]>("SELECT id, name, username, email, gender FROM user WHERE username = ?"),
  userById: db.query<Person, [string]>("SELECT id, name, username, email, gender FROM user WHERE id = ?"),
  friends: db.query<Person & { since: number }, [string]>(`
    SELECT u.id, u.name, u.username, u.email, u.gender, f.createdAt AS since FROM friendship f
    JOIN user u ON u.id = CASE WHEN f.userA = ?1 THEN f.userB ELSE f.userA END
    WHERE f.userA = ?1 OR f.userB = ?1 ORDER BY u.name COLLATE NOCASE`),
  areFriends: db.query<{ n: number }, [string, string]>("SELECT COUNT(*) AS n FROM friendship WHERE userA = ? AND userB = ?"),
  befriend: db.query<null, [string, string, number]>("INSERT OR IGNORE INTO friendship (userA, userB, createdAt) VALUES (?, ?, ?)"),
  unfriend: db.query<{ userA: string }, [string, string]>("DELETE FROM friendship WHERE userA = ? AND userB = ? RETURNING userA"),
  received: db.query<{ id: number; fromId: string; fromName: string; fromUsername: string | null; createdAt: number }, [string]>(`
    SELECT r.id, r.fromId, u.name AS fromName, u.username AS fromUsername, r.createdAt FROM friend_request r
    JOIN user u ON u.id = r.fromId WHERE r.toEmail = ? ORDER BY r.createdAt DESC`),
  sent: db.query<{ id: number; toEmail: string; viaId: string | null; viaName: string | null; viaUsername: string | null; createdAt: number }, [string]>(
    `SELECT r.id, r.toEmail, r.viaId, u.name AS viaName, u.username AS viaUsername, r.createdAt FROM friend_request r
     LEFT JOIN user u ON u.id = r.viaId WHERE r.fromId = ? ORDER BY r.createdAt DESC`),
  sendRequestVia: db.query<null, [string, string, number, string]>(
    "INSERT OR IGNORE INTO friend_request (fromId, toEmail, createdAt, viaId) VALUES (?, ?, ?, ?)"),
  // somebody is a friend of a friend of mine
  common: db.query<{ one: number }, [string, string]>(`
    SELECT 1 AS one FROM friendship a JOIN friendship b
      ON (CASE WHEN a.userA = ?1 THEN a.userB ELSE a.userA END) = (CASE WHEN b.userA = ?2 THEN b.userB ELSE b.userA END)
    WHERE (a.userA = ?1 OR a.userB = ?1) AND (b.userA = ?2 OR b.userB = ?2) LIMIT 1`),
  everyFindable: db.query<Person, []>(FINDABLE),
  findable: db.query<{ id: string }, [string]>(FINDABLE + " AND u.id = ?"),
  // the friends of my friends who aren't mine, with how many friends we have in common (most first)
  friendsOfFriends: db.query<{ id: string; common: number }, [string]>(`
    WITH pairs AS (SELECT userA AS a, userB AS b FROM friendship UNION ALL SELECT userB, userA FROM friendship),
         mine AS (SELECT b AS id FROM pairs WHERE a = ?1)
    SELECT p.b AS id, COUNT(*) AS common FROM pairs p JOIN mine ON mine.id = p.a
    WHERE p.b <> ?1 AND p.b NOT IN (SELECT id FROM mine) GROUP BY p.b ORDER BY common DESC, p.b`),
  nicknames: db.query<{ targetId: string; nickname: string }, [string]>("SELECT targetId, nickname FROM friend_nickname WHERE ownerId = ?"),
  setNickname: db.query<null, [string, string, string, number]>(
    `INSERT INTO friend_nickname (ownerId, targetId, nickname, updatedAt) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (ownerId, targetId) DO UPDATE SET nickname = ?3, updatedAt = ?4`),
  clearNickname: db.query<null, [string, string]>("DELETE FROM friend_nickname WHERE ownerId = ? AND targetId = ?"),
  friendCount: db.query<{ n: number }, [string]>("SELECT COUNT(*) AS n FROM friendship WHERE userA = ?1 OR userB = ?1"),
  // a request between two people, in one direction (by the email it was sent to)
  requestTo: db.query<{ id: number }, [string, string]>("SELECT id FROM friend_request WHERE fromId = ? AND toEmail = ?"),
  // the same, but only if I sent it to them by name or username (not by typing an email, as it could be done before)
  requestVia: db.query<{ id: number }, [string, string]>("SELECT id FROM friend_request WHERE fromId = ? AND viaId = ?"),
  request: db.query<{ id: number; fromId: string; toEmail: string }, [number]>("SELECT id, fromId, toEmail FROM friend_request WHERE id = ?"),
  deleteRequest: db.query<null, [number]>("DELETE FROM friend_request WHERE id = ?"),
  deleteBetween: db.query<null, [string, string, string, string]>(
    "DELETE FROM friend_request WHERE (fromId = ? AND toEmail = ?) OR (fromId = ? AND toEmail = ?)"),
  sentToday: db.query<{ n: number }, [string, number]>("SELECT COUNT(*) AS n FROM friend_request WHERE fromId = ? AND createdAt > ?"),
  // what a friend may see of someone: finished timers (no comments or ratings), the running one,
  // and the time since a given moment (for "this week, together, you have...")
  timers: db.query<{ sessioId: number | null; label: string; food: string; startedAt: number; endedAt: number }, [string]>(
    "SELECT sessioId, label, food, startedAt, endedAt FROM timer WHERE userId = ? AND endedAt IS NOT NULL ORDER BY startedAt"),
  running: db.query<{ label: string; food: string; startedAt: number; pausedAt: number | null; pausedMs: number }, [string]>(
    "SELECT label, food, startedAt, pausedAt, pausedMs - previMs AS pausedMs FROM timer WHERE userId = ? AND endedAt IS NULL LIMIT 1"),
  since: db.query<{ ms: number | null }, [string, number]>(
    "SELECT SUM(endedAt - startedAt) AS ms FROM timer WHERE userId = ? AND endedAt IS NOT NULL AND startedAt >= ?"),
  finished: db.query<{ n: number; ms: number | null; last: number | null }, [string]>(
    "SELECT COUNT(*) AS n, SUM(endedAt - startedAt) AS ms, MAX(endedAt) AS last FROM timer WHERE userId = ? AND endedAt IS NOT NULL"),
  drawings: db.query<{ id: number; fromId: string; name: string; gender: string | null; icon: string; message: string; sentAt: number }, [string, number]>(`
    SELECT d.id, d.fromId, u.name, u.gender, d.icon, d.message, d.sentAt FROM drawing d JOIN user u ON u.id = d.fromId
    WHERE d.toId = ? AND d.seenAt IS NULL ORDER BY d.sentAt DESC, d.id DESC LIMIT ?`),
  idByEmail: db.query<{ id: string }, [string]>("SELECT id FROM user WHERE email = ? COLLATE NOCASE"),
  drawingHistory: db.query<{ id: number; fromId: string; name: string; gender: string | null; icon: string; message: string; sentAt: number }, [string, number, number]>(`
    SELECT d.id, d.fromId, u.name, u.gender, d.icon, d.message, d.sentAt FROM drawing d JOIN user u ON u.id = d.fromId
    WHERE d.toId = ? AND d.deletedAt IS NULL ORDER BY d.sentAt DESC, d.id DESC LIMIT ? OFFSET ?`),
  lastDrawing: db.query<{ at: number | null }, [string, string]>("SELECT MAX(sentAt) AS at FROM drawing WHERE fromId = ? AND toId = ?"),
  sendDrawing: db.query<null, [string, string, string, string, number]>("INSERT INTO drawing (fromId, toId, icon, message, sentAt) VALUES (?, ?, ?, ?, ?)"),
  seeDrawing: db.query<{ id: number }, [number, number, string]>("UPDATE drawing SET seenAt = COALESCE(seenAt, ?) WHERE id = ? AND toId = ? AND deletedAt IS NULL RETURNING id"),
  deleteDrawing: db.query<{ id: number }, [number, number, string]>(
    "UPDATE drawing SET deletedAt = ?1, seenAt = COALESCE(seenAt, ?1), message = '' WHERE id = ?2 AND toId = ?3 AND deletedAt IS NULL RETURNING id"),
  forgetDrawings: db.query<null, [number]>("DELETE FROM drawing WHERE deletedAt IS NOT NULL AND sentAt < ?"),
  deleteDrawings: db.query<null, [string, string]>("DELETE FROM drawing WHERE (fromId = ?1 AND toId = ?2) OR (fromId = ?2 AND toId = ?1)"),
  lastEnded: db.query<{ at: number | null }, [string]>("SELECT MAX(endedAt) AS at FROM timer WHERE userId = ?"),
  // has heated anything since then (finished or still running)
  activeSince: db.query<{ one: number }, [string, number]>(
    "SELECT 1 AS one FROM timer WHERE userId = ? AND startedAt >= ? LIMIT 1"),
};

// a friend counts as "actiu recentment" if they heated something in the last 8 days
const RECENT_MS = 8 * 86_400_000;

function themeOf(userId: string) {
  const t = q.theme.get(userId);
  return { theme: t && isThemeColour(t.theme) ? t.theme : DEFAULT_THEME, themeDark: t?.themeDark ?? null, appearance: t?.appearance ?? null, appearanceDark: t?.appearanceDark ?? null, welcomed: !!t?.welcomed, keepIcon: !!t?.keepIcon,
    hiddenCharts: t?.chosenCharts ? t.hiddenCharts.split(",").filter((c) => (CHARTS as readonly string[]).includes(c)) : HIDDEN_BY_DEFAULT,
    advancedCharts: ADVANCED_CHARTS.filter((c) => t?.advancedCharts.split(",").includes(c)) };
}

function heatRangesOf(userId: string): number[] | null {
  const ranges = (q.heatRanges.get(userId)?.heatRanges ?? "").split(",").map(Number);
  return isHeatRanges(ranges) ? ranges : null;
}

// the dish going on, or "" (a whole pomodoro session, breaks included, is one)
function dishOf(userId: string): string {
  advance(userId);
  const session = activeSession(userId), timer = session === null ? q.runningId.get(userId) : null;
  return session !== null ? "s" + session : timer ? "t" + timer.id : "";
}
const drawingPopupOf = (userId: string) => !!q.drawingPopup.get(userId)?.drawingPopup;
function dndOf(userId: string): boolean {
  const dish = q.dnd.get(userId)?.dnd;
  return !!dish && dish === dishOf(userId);
}

export function settingsOf(userId: string): Settings {
  const s = q.settings.get(userId);
  return s
    ? { shareStats: !!s.shareStats, shareLabels: !!s.shareLabels, shareLive: !!s.shareLive, shareRebost: !!s.shareRebost, findable: !s.hideName }
    : { shareStats: true, shareLabels: true, shareLive: true, shareRebost: true, findable: true };
}

const json = (data: unknown, status = 200) => Response.json(data, { status });
async function readBody(req: Request): Promise<Record<string, unknown>> {
  try { return ((await req.json()) ?? {}) as Record<string, unknown>; } catch { return {}; }
}
const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
const areFriends = (a: string, b: string) => (q.areFriends.get(...pair(a, b))?.n ?? 0) > 0;
const friendOfFriend = (me: string, other: string) => me !== other && !!q.common.get(me, other);
// (whether anybody can be found by name at all is switched from the admin panel)
const isFindable = (id: string) => actiu("cerca") && !!q.findable.get(id);
// people I can see (photo and name) and send a request to without knowing their email
const canMeet = (me: string, other: string) => me !== other && (friendOfFriend(me, other) || isFindable(other));

// the words of a name, without accents or capitals
const words = (v: string) => v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const searches = new Map<string, number[]>();   // when each user has searched in the last hour (in memory)
function tooManySearches(userId: string, now = Date.now()) {
  const recent = (searches.get(userId) ?? []).filter((t) => t > now - 3_600_000);
  if (recent.length >= MAX_SEARCHES_PER_HOUR) return true;
  searches.set(userId, [...recent, now]);
  return false;
}
// how I stand with somebody: "jo", "amic", "enviada" (I asked them), "rebuda" (they asked me) or "cap"
function relation(me: Me, other: { id: string; email: string }) {
  if (other.id === me.id) return "jo";
  if (areFriends(me.id, other.id)) return "amic";
  // (a request sent by typing an email isn't mentioned: it would tell whose email that is)
  if (q.requestVia.get(me.id, other.id)) return "enviada";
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

// ---- telling the friends' open pages (directe.ts) ----
// Only when something that they can see has changed, so that nobody can tell when somebody who doesn't share it starts or stops
const lastShown = new Map<string, string>();
export function avisaAmics(userId: string, always = false) {
  const s = settingsOf(userId);
  const shown = JSON.stringify([liveOf(userId, s), s.shareStats ? q.finished.get(userId) : null, s.shareLive && dndOf(userId)]);
  if (always || shown !== (lastShown.get(userId) ?? "[null,null,false]")) {
    lastShown.set(userId, shown);
    for (const f of q.friends.all(userId)) canvia(f.id, "amics");
  }
}

// how long until I can send them another drawing (0 = now)
const drawingWait = (from: string, to: string) => Math.max(0, (q.lastDrawing.get(from, to)?.at ?? 0) + DRAWING_EVERY_MS - Date.now());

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
  if (req.method === "DELETE") { q.deleteAvatar.run(u.id); canvia(u.id, "amics"); avisaAmics(u.id, true); return json({ avatar: null }); }
  if (req.method !== "POST") return json({ error: "No trobat" }, 404);
  if (Number(req.headers.get("content-length") || 0) > MAX_AVATAR_BYTES) return json({ error: "La foto és massa gran" }, 413);
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > MAX_AVATAR_BYTES) return json({ error: "La foto és massa gran" }, 413);
  const type = imageType(bytes);
  if (!type) return json({ error: "La foto ha de ser JPEG, PNG o WebP" }, 400);
  const now = Date.now();
  q.saveAvatar.run(u.id, bytes, type, now);
  canvia(u.id, "amics");
  avisaAmics(u.id, true);
  return json({ avatar: now });
}

// ---- /api/avatar/<id>: a photo, only for its owner and their friends ----
export async function avatarImage(req: Request, id: string): Promise<Response> {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return json({ error: "No has iniciat sessió" }, 401);
  // (admins too: the admin panel shows everybody's)
  return avatarFor(session.user.id, id, !!(session.user as { isAdmin?: boolean }).isAdmin, session.user.email === DEMO_EMAIL);
}
// (also for friends of friends and for whoever can be found by name: they show up in lists)
export function avatarFor(viewer: string, id: string, isAdmin = false, isDemo = false): Response {
  const a = id === viewer || isAdmin || areFriends(viewer, id) || (!isDemo && canMeet(viewer, id)) ? q.avatar.get(id) : null;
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
export const BAD_USERNAME = "El nom d'usuari ha de tenir entre 3 i 20 caràcters: lletres sense accent, números, punts i guions baixos.";
export const USERNAME_TAKEN = "Aquest nom d'usuari ja està agafat.";
// (who: already known, with a key of the API; if not, whoever is signed in)
export async function settingsApi(req: Request, who?: Me): Promise<Response> {
  const u = who ?? await me(req);
  if (u instanceof Response) return u;
  if (req.method === "GET") return json({ name: u.name, username: q.userById.get(u.id)?.username ?? null, gender: q.userById.get(u.id)?.gender ?? null, email: u.email, avatar: avatarOf(u.id), ...settingsOf(u.id), ...themeOf(u.id), drawingPopup: drawingPopupOf(u.id), heatRanges: heatRangesOf(u.id), dnd: dndOf(u.id) });
  if (req.method !== "POST") return json({ error: "No trobat" }, 404);
  const body = await readBody(req);
  if (body.theme !== undefined && !isThemeColour(body.theme)) return json({ error: "Color no vàlid" }, 400);
  if (body.themeDark !== undefined && body.themeDark !== "" && !isThemeColour(body.themeDark)) return json({ error: "Color no vàlid" }, 400);
  if (body.appearance !== undefined && !APPEARANCES.includes(body.appearance as string)) return json({ error: "Mode no vàlid" }, 400);
  if (body.appearanceDark !== undefined && !DARK_APPEARANCES.includes(body.appearanceDark as string)) return json({ error: "Mode no vàlid" }, 400);
  if (body.keepIcon !== undefined && typeof body.keepIcon !== "boolean") return json({ error: "Valor no vàlid" }, 400);
  if (body.hiddenCharts !== undefined && !(Array.isArray(body.hiddenCharts) && body.hiddenCharts.every((c) => (CHARTS as readonly unknown[]).includes(c))))
    return json({ error: "Gràfiques no vàlides" }, 400);
  if (body.advancedCharts !== undefined && !(Array.isArray(body.advancedCharts) && body.advancedCharts.every((c) => (ADVANCED_CHARTS as readonly unknown[]).includes(c))))
    return json({ error: "Gràfiques no vàlides" }, 400);
  // (null = back to the default ones)
  if (body.heatRanges !== undefined && body.heatRanges !== null && !isHeatRanges(body.heatRanges))
    return json({ error: "Els rangs han de ser minuts, de menys a més (com a molt, 1440)." }, 400);
  if (body.gender !== undefined && !GENDERS.includes(body.gender as string)) return json({ error: BAD_GENDER }, 400);
  if (body.username !== undefined) {
    const username = cleanUsername(body.username);
    if (!USERNAME.test(username)) return json({ error: BAD_USERNAME }, 400);
    if (usernameTaken(username, u.id)) return json({ error: USERNAME_TAKEN }, 409);
    if (q.userById.get(u.id)?.username !== username) q.setUsername.run(username, Date.now(), u.id);
  }
  if (typeof body.gender === "string") setGender(u.id, body.gender);
  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : "";
    if (!name) return json({ error: "El nom no pot quedar buit" }, 400);
    q.rename.run(name, Date.now(), u.id);
  }
  const s = settingsOf(u.id);
  for (const k of ["shareStats", "shareLabels", "shareLive", "shareRebost", "findable"] as const) {
    if (typeof body[k] === "boolean") s[k] = body[k] as boolean;
  }
  q.saveSettings.run(u.id, +s.shareStats, +s.shareLabels, +s.shareLive, +!s.findable, +s.shareRebost);
  if (body.heatRanges !== undefined) q.setHeatRanges.run(body.heatRanges === null ? "" : (body.heatRanges as number[]).join(","), u.id);
  if (typeof body.drawingPopup === "boolean") q.setDrawingPopup.run(+body.drawingPopup, u.id);
  if (typeof body.dnd === "boolean") q.setDnd.run(body.dnd ? dishOf(u.id) : "", u.id);
  const t = themeOf(u.id);
  if (typeof body.theme === "string") t.theme = body.theme;
  if (typeof body.themeDark === "string") t.themeDark = body.themeDark;
  if (typeof body.appearance === "string") t.appearance = body.appearance;
  if (typeof body.appearanceDark === "string") t.appearanceDark = body.appearanceDark;
  if (body.welcomed === true) t.welcomed = true;
  if (typeof body.keepIcon === "boolean") t.keepIcon = body.keepIcon;
  if (Array.isArray(body.hiddenCharts)) t.hiddenCharts = CHARTS.filter((c) => (body.hiddenCharts as unknown[]).includes(c));
  if (Array.isArray(body.advancedCharts)) t.advancedCharts = ADVANCED_CHARTS.filter((c) => (body.advancedCharts as unknown[]).includes(c));
  // the page sends the charts with everything else: the same as before is not a choice
  const chosen = !!q.theme.get(u.id)?.chosenCharts || t.hiddenCharts.join() !== HIDDEN_BY_DEFAULT.join();
  q.saveTheme.run(u.id, t.theme, +t.keepIcon, t.hiddenCharts.join(","), +chosen, t.themeDark, t.appearance, t.appearanceDark, +t.welcomed, t.advancedCharts.join(","));
  const now = q.userById.get(u.id);
  // (dnd and drawingPopup come with the friends)
  canvia(u.id, "compte");
  canvia(u.id, "amics");
  avisaAmics(u.id, true);
  return json({ name: now?.name ?? u.name, username: now?.username ?? null, gender: now?.gender ?? null, email: u.email, avatar: avatarOf(u.id), ...s, ...t, drawingPopup: drawingPopupOf(u.id), heatRanges: heatRangesOf(u.id), dnd: dndOf(u.id) });
}

// ---- /api/friends/* ----
export async function friendsApi(req: Request, path: string, who?: Me): Promise<Response> {
  const u = who ?? await me(req);
  if (u instanceof Response) return u;

  // everything the friends page needs. ?since=<ms> (start of the viewer's week, in their time zone)
  // adds how much each friend who shares their stats has heated since then
  // my nicknames for my friends (only mine: nickname = null if I gave them none)
  const nicks = new Map(q.nicknames.all(u.id).map((n) => [n.targetId, n.nickname]));
  const nick = (id: string) => nicks.get(id) ?? null;
  // something between the two of us has changed
  const both = (id: string | undefined) => { canvia(u.id, "amics"); if (id) canvia(id, "amics"); };

  if (req.method === "GET" && path === "/api/friends") {
    const version = versio(u.id, "amics"), since = Number(new URL(req.url).searchParams.get("since"));
    const friends = q.friends.all(u.id).map((f) => {
      const s = settingsOf(f.id);
      return {
        id: f.id, name: f.name, username: f.username, gender: f.gender ?? null, nickname: nick(f.id), avatar: avatarOf(f.id),
        live: liveOf(f.id, s),
        drawingWait: drawingWait(u.id, f.id),
        dnd: dndOf(f.id),
        weekMs: s.shareStats && Number.isSafeInteger(since) && since > 0 ? q.since.get(f.id, since)?.ms ?? 0 : null,
        // only told if they share their stats (otherwise it would say when they use the app)
        recent: s.shareStats ? !!q.activeSince.get(f.id, Date.now() - RECENT_MS) : false,
        // when their last dish ended, to sort them (also only if they share their stats)
        lastAt: s.shareStats ? q.lastEnded.get(f.id)?.at ?? null : null,
      };
    });
    // people I may know: friends of my friends, except those with a request between us already
    const suggested = [];
    for (const { id, common } of q.friendsOfFriends.all(u.id)) {
      const p = isFindable(id) ? q.userById.get(id) : null;
      if (!p || relation(u, p) !== "cap") continue;
      suggested.push({ id, name: p.name, username: p.username, avatar: avatarOf(id), relation: "cap", common });
      if (suggested.length === MAX_SUGGESTED) break;
    }
    return json({
      versio: version,
      avatar: avatarOf(u.id),
      dnd: dndOf(u.id),
      drawingPopup: drawingPopupOf(u.id),
      canDraw: actiu("dibuixets"),
      friends,
      suggested,
      drawings: q.drawings.all(u.id, MAX_DRAWINGS_SHOWN).map(({ fromId, ...d }) => ({ ...d, name: nick(fromId) ?? d.name })),
      received: q.received.all(u.email).map(({ id, fromName, fromUsername }) => ({ id, name: fromName, username: fromUsername })),
      // sent by name or username: to whom (the name, only of whoever lets others see it); the old ones, by email: the one I typed
      sent: q.sent.all(u.id).map(({ id, toEmail, viaId, viaName, viaUsername }) =>
        (viaId ? { id, name: viaName && (canMeet(u.id, viaId) || !viaUsername) ? viaName : "@" + viaUsername, to: viaId } : { id, email: toEmail })),
    });
  }

  // look for people by name or username: every word written has to be the beginning of a word of their name,
  // or everything written (with or without the @), the beginning of their username. With the @, only the username.
  // Whoever can't be found by name only appears with the exact username, and without their name or photo.
  // (POST, so that the names don't end up in the logs of the server)
  if (req.method === "POST" && path === "/api/friends/search") {
    const { name } = await readBody(req);
    const wanted = typeof name === "string" ? words(name.slice(0, 100)) : [];
    const typed = typeof name === "string" ? name.slice(0, 100).trim().toLowerCase() : "";
    const start = typed.replace(/^@+/, ""), onlyUsername = start !== typed;
    if (wanted.join("").length < MIN_SEARCH && !USERNAME.test(start)) return json({ error: `Escriu almenys ${MIN_SEARCH} lletres` }, 400);
    if (tooManySearches(u.id)) return json({ error: "Has fet massa cerques. Torna-ho a provar d'aquí a una estona." }, 429);
    const common = new Map(q.friendsOfFriends.all(u.id).map((f) => [f.id, f.common]));
    const found = (actiu("cerca") ? q.everyFindable.all() : [])
      .filter((p) => { const w = words(p.name); return p.id !== u.id && p.username !== start && (p.username?.startsWith(start) || (!onlyUsername && wanted.length > 0 && wanted.every((x) => w.some((y) => y.startsWith(x))))); })
      .sort((a, b) => (common.get(b.id) ?? 0) - (common.get(a.id) ?? 0) || a.name.localeCompare(b.name, "ca"));
    const exact = USERNAME.test(start) ? q.userByUsername.get(start) : null;
    if (exact) found.unshift(exact);
    return json(found.slice(0, MAX_FOUND).map((p) => p.id !== u.id && !areFriends(u.id, p.id) && !canMeet(u.id, p.id)
      ? { id: p.id, name: "@" + p.username, username: null, nickname: null, avatar: null, relation: relation(u, p), common: 0, hidden: true }
      : ({ id: p.id, name: p.name, username: p.username, nickname: nick(p.id), avatar: avatarOf(p.id), relation: relation(u, p), common: common.get(p.id) ?? 0 })));
  }

  // send a request: with { id }, to a friend of a friend or somebody found by name; with { username }, to whoever
  // told me theirs, also if they can't be found by name (then I only see the username until they accept)
  if (req.method === "POST" && path === "/api/friends/request") {
    const body = await readBody(req);
    // (pages open since before there were usernames)
    if (body.email !== undefined) return json({ error: "Ara els amics s'afegeixen amb el nom d'usuari, no amb el correu." }, 400);
    let other: Person | null;
    if (body.username !== undefined) {
      const username = typeof body.username === "string" ? body.username.trim().replace(/^@/, "").toLowerCase() : "";
      // (it says who exists, so it counts as a search)
      if (tooManySearches(u.id)) return json({ error: "Has fet massa cerques. Torna-ho a provar d'aquí a una estona." }, 429);
      other = USERNAME.test(username) ? q.userByUsername.get(username) : null;
      if (!other) return json({ error: "No hi ha ningú amb aquest nom d'usuari." }, 404);
      if (other.id === u.id) return json({ error: "Aquest és el teu nom d'usuari." }, 400);
    } else {
      other = typeof body.id === "string" && canMeet(u.id, body.id) ? q.userById.get(body.id) : null;
      if (!other) return json({ error: "No pots enviar-li una sol·licitud" }, 404);
    }
    if (areFriends(u.id, other.id)) return json({ error: "Ja sou amics" }, 409);
    const to = other.email.toLowerCase();
    const theirs = q.requestTo.get(other.id, u.email);
    if (theirs) {
      db.transaction(() => {
        q.befriend.run(...pair(u.id, other.id), Date.now());
        q.deleteBetween.run(other.id, u.email, u.id, to);
      })();
      both(other.id);
      return json({ ok: true, friend: { id: other.id, name: other.name, gender: other.gender ?? null } });
    }
    if (!q.requestTo.get(u.id, to) && (q.sentToday.get(u.id, Date.now() - 86_400_000)?.n ?? 0) >= limit("amistats")) {
      return json({ error: "Has enviat massa sol·licituds avui. Torna-ho a provar demà." }, 429);
    }
    q.sendRequestVia.run(u.id, to, Date.now(), other.id);
    both(other.id);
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
    both(action === "cancel" ? q.idByEmail.get(r.toEmail)?.id : r.fromId);
    return json({ ok: true });
  }

  // a friend's friends: photo, name and username, and how I stand with each of them
  m = path.match(/^\/api\/friends\/([\w-]+)\/friends$/);
  if (req.method === "GET" && m) {
    const id = m[1]!;
    if (id === u.id || !areFriends(u.id, id)) return json({ error: "No és amic teu" }, 404);
    return json(q.friends.all(id).map((f) => ({ id: f.id, name: f.name, username: f.username, nickname: nick(f.id), avatar: avatarOf(f.id), relation: relation(u, f) })));
  }

  // everything I've been sent and haven't deleted, newest first: ?offset=<n>
  if (req.method === "GET" && path === "/api/friends/drawings") {
    const offset = Number(new URL(req.url).searchParams.get("offset") ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0) return json({ error: "Valor no vàlid" }, 400);
    const found = q.drawingHistory.all(u.id, HISTORY_PAGE + 1, offset);
    return json({ drawings: found.slice(0, HISTORY_PAGE).map(({ fromId, ...d }) => ({ ...d, name: nick(fromId) ?? d.name })), more: found.length > HISTORY_PAGE });
  }

  // a friend's profile, with only what they share. Somebody who is only a friend of a friend, or
  // who can be found by name: their photo, name and username, and nothing else
  m = path.match(/^\/api\/friends\/([\w-]+)$/);
  if (req.method === "GET" && m) {
    const id = m[1]!;
    const f = id !== u.id && areFriends(u.id, id) ? q.userById.get(id) : null;
    if (!f) {
      const other = canMeet(u.id, id) ? q.userById.get(id) : null;
      if (!other) return json({ error: "No és amic teu" }, 404);
      return json({ id: other.id, name: other.name, username: other.username, avatar: avatarOf(other.id), friend: false, relation: relation(u, other) });
    }
    const s = settingsOf(f.id), rebost = s.shareRebost ? rebostDe(f.id) : null;
    return json({
      id: f.id, name: f.name, username: f.username, gender: f.gender ?? null, nickname: nick(f.id), avatar: avatarOf(f.id), friend: true,
      friendCount: q.friendCount.get(f.id)?.n ?? 0,
      shareStats: s.shareStats, shareLabels: s.shareLabels,
      // the charts they chose to see are the ones everybody sees on their profile
      hiddenCharts: themeOf(f.id).hiddenCharts,
      heatRanges: s.shareStats ? heatRangesOf(f.id) : null,
      live: liveOf(f.id, s),
      // which dishes they have heated, and when for the first time (null: they don't share it)
      rebost, nevera: rebost && neveraDe(f.id, rebost),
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
    canvia(u.id, "amics");
    return json({ nickname: n || null });
  }

  m = path.match(/^\/api\/friends\/([\w-]+)\/remove$/);
  if (req.method === "POST" && m) {
    if (!q.unfriend.get(...pair(u.id, m[1]!))) return json({ error: "No és amic teu" }, 404);
    q.deleteDrawings.run(u.id, m[1]!);
    both(m[1]!);
    return json({ ok: true });
  }

  // send a drawing to a friend who is heating a dish
  m = path.match(/^\/api\/friends\/([\w-]+)\/drawing$/);
  if (req.method === "POST" && m) {
    const id = m[1]!;
    const { icon, message = "" } = await readBody(req);
    if (id === u.id || !areFriends(u.id, id)) return json({ error: "No és amic teu" }, 404);
    if (!actiu("dibuixets")) return json({ error: "Ara no es poden enviar dibuixets." }, 403);
    if (typeof icon !== "string" || !DRAWINGS.includes(icon)) return json({ error: "Tria un dibuixet" }, 400);
    if (typeof message !== "string") return json({ error: "El missatge no és vàlid" }, 400);
    const text = cleanMessage(message);
    if (text.length > MAX_MESSAGE) return json({ error: `El missatge no pot passar de ${MAX_MESSAGE} caràcters` }, 400);
    if (!liveOf(id, settingsOf(id))) return json({ error: "Ara mateix no escalfa cap plat." }, 409);
    if (dndOf(id)) return json({ error: "Ara té activat el mode no molestar." }, 409);
    if (drawingWait(u.id, id)) return json({ error: "Només es pot enviar un dibuixet per hora." }, 409);
    q.forgetDrawings.run(Date.now() - DRAWING_EVERY_MS);
    q.sendDrawing.run(u.id, id, icon, text, Date.now());
    both(id);
    return json({ ok: true });
  }

  // I've closed one I was sent (it stays in the history), or deleted it for good
  m = path.match(/^\/api\/friends\/drawings\/(\d+)\/(seen|delete)$/);
  if (req.method === "POST" && m) {
    if (!(m[2] === "seen" ? q.seeDrawing : q.deleteDrawing).get(Date.now(), Number(m[1]), u.id)) return json({ error: "No trobat" }, 404);
    canvia(u.id, "amics");
    return json({ ok: true });
  }
  return json({ error: "No trobat" }, 404);
}
