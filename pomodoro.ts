// Pomodoro: a dish ("pomodoro") heated in a series of blocks of a fixed length, with an optional
// break between them. Every block is an ordinary timer row, so it counts everywhere like any other
// dish (stats, friends). The `pomodoro` table only holds the plan of the series that is going on.
//
// Each series is also a session (`sessio`): the "parent" dish of the list of finished dishes, whose
// time is the time of its blocks (breaks don't count). It has its own label, comment and rating; its
// blocks point to it (timer.sessioId) and its breaks are kept in `descans`, so the list can show how
// the session went. A session with no block saved (stopped in the first seconds) is thrown away.
//
// While a block runs there is a running timer row (endedAt NULL), and pauses work as usual.
// During a break there is no running row: breakEndsAt says how long it was meant to be. Nothing needs to be
// awake for the series to go on: advance() works out, from the clock, whether the block has reached its
// length. It is called before anything reads or changes the running timer, so the state is always up to date.
//
// A block that reaches its length doesn't end: it goes on adding minutes (timer.overMs says how long it
// was meant to be, and the time beyond that is the extra) until the break is asked for or it is stopped.
// The same goes for the break: it goes on past breakEndsAt until the next block is asked for (nextBlock).
//
// (The seasonal dishes, menjars.ts, can be heated in any of these ways too: what counts is the plan or the minutes, not the food.)
// Popcorn ("crispetes") is a single timer with a length (timer.targetMs), a countdown. It does the same as a
// block when it reaches its length: it goes on adding minutes (overMs) until it is stopped.
import { db } from "./auth";

db.exec(`
  CREATE TABLE IF NOT EXISTS sessio (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    userId  TEXT    NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    food    TEXT    NOT NULL,
    label   TEXT    NOT NULL DEFAULT '',
    blocks  INTEGER NOT NULL,
    blockMs INTEGER NOT NULL,
    breakMs INTEGER NOT NULL,
    comment TEXT    NOT NULL DEFAULT '',
    rating  INTEGER
  );
  CREATE INDEX IF NOT EXISTS sessio_user ON sessio (userId);
  CREATE TABLE IF NOT EXISTS descans (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    sessioId  INTEGER NOT NULL REFERENCES sessio(id) ON DELETE CASCADE,
    startedAt INTEGER NOT NULL,
    endedAt   INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS descans_sessio ON descans (sessioId);
`);
db.exec(`
  CREATE TABLE IF NOT EXISTS pomodoro (
    userId      TEXT PRIMARY KEY,
    blocks      INTEGER NOT NULL,
    blockMs     INTEGER NOT NULL,
    breakMs     INTEGER NOT NULL,
    done        INTEGER NOT NULL DEFAULT 0,
    label       TEXT NOT NULL DEFAULT '',
    food        TEXT NOT NULL,
    breakEndsAt INTEGER
  )`);

const hasColumn = (table: string, col: string) =>
  db.query<{ name: string }, []>(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
const newColumns = !hasColumn("timer", "sessioId");
if (newColumns) db.exec("ALTER TABLE timer ADD COLUMN sessioId INTEGER REFERENCES sessio(id) ON DELETE CASCADE");
db.exec("CREATE INDEX IF NOT EXISTS timer_sessio ON timer (sessioId) WHERE sessioId IS NOT NULL");
if (!hasColumn("timer", "targetMs")) db.exec("ALTER TABLE timer ADD COLUMN targetMs INTEGER");
if (!hasColumn("pomodoro", "sessioId")) db.exec("ALTER TABLE pomodoro ADD COLUMN sessioId INTEGER");

if (!hasColumn("timer", "overMs")) db.exec("ALTER TABLE timer ADD COLUMN overMs INTEGER");
// previMs: a dish that was stopped and goes on (reopen) is a new timer of the same session; this is the time it already
// had, so that the clock and the countdown go on from there. 0 in all the others
if (!hasColumn("timer", "previMs")) db.exec("ALTER TABLE timer ADD COLUMN previMs INTEGER NOT NULL DEFAULT 0");
// once: the popcorn used to end by itself, and `acabat` remembered the last one. Those that had already reached
// their length by then (nobody had looked since) end as they would have, without days of extra time
if (db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'acabat'").get()) db.transaction(() => {
  db.query(`UPDATE timer SET endedAt = startedAt + targetMs, pausedMs = 0
    WHERE endedAt IS NULL AND targetMs IS NOT NULL AND overMs IS NULL AND pausedAt IS NULL AND startedAt + pausedMs + targetMs <= ?`).run(Date.now());
  db.exec("DROP TABLE acabat");
})();

export const POMODORO_FOOD = "pomodoro";
export const POPCORN_FOOD = "crispetes";
// minutes of a popcorn timer (whole numbers)
export const POPCORN_MINUTES = [1, 240] as const;
// limits of a series (whole numbers)
export const LIMITS = { blocks: [1, 12], minutes: [1, 240], breakMinutes: [0, 60] } as const;

export type Plan = { blocks: number; blockMs: number; breakMs: number; done: number; label: string; food: string; breakEndsAt: number | null; sessioId: number };
type Row = { id: number; label: string; startedAt: number; pausedAt: number | null; pausedMs: number; previMs: number; targetMs: number | null; overMs: number | null; sessioId: number | null };

const q = {
  plan: db.query<Plan, [string]>("SELECT blocks, blockMs, breakMs, done, label, food, breakEndsAt, sessioId FROM pomodoro WHERE userId = ?"),
  create: db.query<null, [string, number, number, number, string, string, number]>(
    "INSERT OR REPLACE INTO pomodoro (userId, blocks, blockMs, breakMs, done, label, food, breakEndsAt, sessioId) VALUES (?, ?, ?, ?, 0, ?, ?, NULL, ?)"),
  session: db.query<{ id: number }, [string, string, string, number, number, number]>(
    "INSERT INTO sessio (userId, food, label, blocks, blockMs, breakMs) VALUES (?, ?, ?, ?, ?, ?) RETURNING id"),
  relabelSession: db.query<null, [string, number]>("UPDATE sessio SET label = ? WHERE id = ?"),
  breakStart: db.query<null, [number, number, number]>("INSERT INTO descans (sessioId, startedAt, endedAt) VALUES (?, ?, ?)"),
  // the break going on (saved with the end it was meant to have) ends now
  breakEnd: db.query<null, [number, number, number]>("UPDATE descans SET endedAt = MAX(?, startedAt) WHERE sessioId = ? AND endedAt = ?"),
  // sessions left without any block (and that are not going on)
  tidy: db.query<null, [string]>(`DELETE FROM sessio WHERE userId = ?1
    AND NOT EXISTS (SELECT 1 FROM timer t WHERE t.sessioId = sessio.id)
    AND NOT EXISTS (SELECT 1 FROM pomodoro p WHERE p.sessioId = sessio.id)`),
  remove: db.query<null, [string]>("DELETE FROM pomodoro WHERE userId = ?"),
  progress: db.query<null, [number, number | null, string, string]>("UPDATE pomodoro SET done = ?, breakEndsAt = ?, label = ? WHERE userId = ?"),
  relabel: db.query<null, [string, string]>("UPDATE pomodoro SET label = ? WHERE userId = ?"),
  running: db.query<Row, [string]>("SELECT id, label, startedAt, pausedAt, pausedMs, previMs, targetMs, overMs, sessioId FROM timer WHERE userId = ? AND endedAt IS NULL LIMIT 1"),
  start: db.query<{ id: number; label: string; startedAt: number; endedAt: number | null }, [string, string, string, number, number]>(
    "INSERT INTO timer (userId, label, food, startedAt, sessioId) VALUES (?, ?, ?, ?, ?) RETURNING id, label, startedAt, endedAt"),
  everyone: db.query<{ userId: string }, []>("SELECT userId FROM pomodoro"),
  // what has reached its length goes on
  extend: db.query<null, [number, number]>("UPDATE timer SET overMs = ? WHERE id = ?"),
  // an extended block ends when the break is asked for (or when it was paused)
  closeExtended: db.query<null, [number, number]>("UPDATE timer SET endedAt = COALESCE(pausedAt, ?1) - pausedMs, pausedAt = NULL, pausedMs = 0 WHERE id = ?2"),
  startTimed: db.query<{ id: number; label: string; startedAt: number; endedAt: number | null; targetMs: number }, [string, string, string, number, number]>(
    "INSERT INTO timer (userId, label, food, startedAt, targetMs) VALUES (?, ?, ?, ?, ?) RETURNING id, label, startedAt, endedAt, targetMs"),
};

// checks the numbers sent to start a series; returns the plan or an error message
export function readPlan(v: unknown): { blocks: number; blockMs: number; breakMs: number } | string {
  if (!v || typeof v !== "object") return "Falten els blocs del pomodoro";
  const o = v as Record<string, unknown>;
  for (const [k, [min, max]] of Object.entries(LIMITS)) {
    const n = o[k];
    if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) return "Blocs del pomodoro no vàlids";
  }
  return { blocks: o.blocks as number, blockMs: (o.minutes as number) * 60_000, breakMs: (o.breakMinutes as number) * 60_000 };
}

// checks the minutes sent to start a popcorn timer; returns its length (ms) or an error message
export function readMinutes(v: unknown): number | string {
  const [min, max] = POPCORN_MINUTES;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) return "Minuts del temporitzador no vàlids";
  return v * 60_000;
}
export const startPopcorn = (userId: string, label: string, food: string, targetMs: number, now = Date.now()) =>
  q.startTimed.get(userId, label, food, now, targetMs)!;

// ends an extended block and starts the break (or the next block, without breaks), when there are blocks left
export const takeBreak = db.transaction((userId: string, now = Date.now()): boolean => {
  const p = q.plan.get(userId), r = q.running.get(userId);
  if (!p || !r || r.overMs === null || p.done + 1 >= p.blocks) return false;
  q.closeExtended.run(now, r.id);
  if (p.breakMs > 0) { q.progress.run(p.done + 1, now + p.breakMs, r.label, userId); q.breakStart.run(p.sessioId, now, now + p.breakMs); }
  else { q.progress.run(p.done + 1, null, r.label, userId); q.start.run(userId, r.label, p.food, now, p.sessioId); }
  return true;
});

// ends the break, whenever it is asked for, and starts the next block
export const nextBlock = db.transaction((userId: string, now = Date.now()): boolean => {
  const p = q.plan.get(userId);
  if (!p || p.breakEndsAt === null || q.running.get(userId)) return false;
  q.breakEnd.run(now, p.sessioId, p.breakEndsAt);
  q.progress.run(p.done, null, p.label, userId);
  q.start.run(userId, p.label, p.food, now, p.sessioId);
  return true;
});

// starts a series: its session, its plan and its first block (returned)
export const startSeries = db.transaction((userId: string, plan: { blocks: number; blockMs: number; breakMs: number }, label: string, food: string, now = Date.now()) => {
  const { id } = q.session.get(userId, food, label, plan.blocks, plan.blockMs, plan.breakMs)!;
  q.create.run(userId, plan.blocks, plan.blockMs, plan.breakMs, label, food, id);
  return q.start.get(userId, label, food, now, id)!;
});
// ends the series (stopped): a break going on ends now. The block running, if any, is saved or
// thrown away by the caller, which then calls tidySessions
export function endSeries(userId: string, now = Date.now()) {
  const p = q.plan.get(userId);
  if (p?.sessioId && p.breakEndsAt !== null) q.breakEnd.run(now, p.sessioId, p.breakEndsAt);
  q.remove.run(userId);
}
export const tidySessions = (userId: string) => q.tidy.run(userId);
export const planOf = (userId: string) => q.plan.get(userId);
export function relabelSeries(userId: string, label: string) {
  const p = q.plan.get(userId);
  q.relabel.run(label, userId);
  if (p?.sessioId) q.relabelSession.run(label, p.sessioId);
}

// ---- going on with a dish that was stopped (by mistake, for example) ----
// It becomes a session, like the ones of the pomodoro, with a new timer for each time it goes on: each one has its own
// start and its own time. In a session that isn't a pomodoro, sessio.blocks is 0. A pomodoro goes on with the block it
// was in (another timer of the same block), or with its break
type Part = { id: number; sessioId: number | null; label: string; food: string; startedAt: number; endedAt: number; targetMs: number | null; overMs: number | null; previMs: number };
const PART = "SELECT id, sessioId, label, food, startedAt, endedAt, targetMs, overMs, previMs FROM timer WHERE endedAt IS NOT NULL";
const ro = {
  dish: db.query<Part, [number, string]>(`${PART} AND id = ? AND userId = ?`),
  parts: db.query<Part, [number, string]>(`${PART} AND sessioId = ? AND userId = ? ORDER BY startedAt DESC, id DESC`),
  // the dish becomes the first part of a session, which takes its comment and its rating
  wrap: db.query<{ id: number }, [number]>(`INSERT INTO sessio (userId, food, label, blocks, blockMs, breakMs, comment, rating)
    SELECT userId, food, label, 0, 0, 0, COALESCE(comment, ''), rating FROM timer WHERE id = ? RETURNING id`),
  wrapped: db.query<null, [number, number]>("UPDATE timer SET sessioId = ?, comment = '', rating = NULL WHERE id = ?"),
  // and back: when only one part is left
  unwrap: db.query<null, [number]>(`UPDATE timer SET (comment, rating) = (SELECT comment, rating FROM sessio WHERE id = ?1), sessioId = NULL
    WHERE sessioId = ?1 AND (SELECT blocks FROM sessio WHERE id = ?1) = 0 AND (SELECT COUNT(*) FROM timer WHERE sessioId = ?1) = 1`),
  session: db.query<{ food: string; label: string; blocks: number; blockMs: number; breakMs: number }, [number]>("SELECT food, label, blocks, blockMs, breakMs FROM sessio WHERE id = ?"),
  lastBreak: db.query<{ id: number; startedAt: number }, [number]>("SELECT id, startedAt FROM descans WHERE sessioId = ? ORDER BY startedAt DESC LIMIT 1"),
  breakUntil: db.query<null, [number, number]>("UPDATE descans SET endedAt = ? WHERE id = ?"),
  goOn: db.query<null, [string, string, string, number, number, number | null, number | null, number]>(
    "INSERT INTO timer (userId, label, food, startedAt, sessioId, targetMs, overMs, previMs) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"),
};
// a dish becomes the first part of a session (returned)
export function wrapDish(id: number): number { const s = ro.wrap.get(id)!.id; ro.wrapped.run(s, id); return s; }
export function unwrapSession(userId: string, id: number) { ro.unwrap.run(id); q.tidy.run(userId); }
// clau: "t<id>" a dish (or any timer of a session), "s<id>" a session. Returns what is wrong, if anything
export const reopen = db.transaction((userId: string, clau: unknown, now = Date.now()): string | null => {
  if (q.running.get(userId) || q.plan.get(userId)) return "Ja hi ha un plat al microones";
  const m = typeof clau === "string" ? /^([ts])(\d{1,15})$/.exec(clau) : null;
  const dish = m?.[1] === "t" ? ro.dish.get(Number(m[2]), userId) : null;
  let id = m?.[1] === "s" ? Number(m[2]) : dish?.sessioId ?? null;
  const parts = id !== null ? ro.parts.all(id, userId) : dish ? [dish] : [], last = parts[0];
  if (!last) return "No s'ha trobat el plat";
  if (last.endedAt > now) return "Aquest plat acaba en el futur: no es pot continuar";
  if (id === null) id = wrapDish(last.id);
  const s = ro.session.get(id)!;
  if (s.blocks > 0) {
    const done = Math.min(parts.filter((p) => !p.previMs).length, s.blocks), b = ro.lastBreak.get(id);
    q.create.run(userId, s.blocks, s.blockMs, s.breakMs, s.label, s.food, id);
    // stopped during a break (or a block thrown away for being too short): what is left of the break, or the next block
    if (b && b.startedAt > last.startedAt && done < s.blocks) {
      const end = b.startedAt + s.breakMs;
      q.progress.run(done, end > now ? end : null, s.label, userId);
      if (end > now) ro.breakUntil.run(end, b.id);
      else q.start.run(userId, s.label, s.food, now, id);
      return null;
    }
    q.progress.run(Math.max(done, 1) - 1, null, s.label, userId);
  }
  // the time it already had: of all the parts or, in a pomodoro, of the ones of this block
  let before = 0;
  for (const p of parts) { before += p.endedAt - p.startedAt; if (!p.previMs) break; }
  ro.goOn.run(userId, s.label, s.food, now, id, last.targetMs, last.overMs, Math.max(before, 1));
  return null;
});

// brings everything up to `now`: lets the block or the popcorn that has reached its length go on
export const advance = db.transaction((userId: string, now = Date.now()) => {
  const p = q.plan.get(userId), r = q.running.get(userId);
  if (r) {
    const length = p ? p.blockMs : r.targetMs;
    // paused or already extended: nothing to do until something is asked
    if (length !== null && r.pausedAt === null && r.overMs === null && now >= r.startedAt + r.pausedMs - r.previMs + length) q.extend.run(length, r.id);
  } else if (p && p.breakEndsAt === null) {
    // the block was stopped or thrown away some other way: the series is over
    q.remove.run(userId);
    q.tidy.run(userId);
  }
});

// for the lists that show everybody at once (admin panel)
export function advanceEveryone(now = Date.now()) {
  for (const { userId } of q.everyone.all()) advance(userId, now);
}

// ---- the sessions, as the "parent" dishes of the list ----
// (id: of the block's timer, or of the break)
// segueix: it goes on with the block before it, which had been stopped
export type Step = { id: number; tipus: "bloc" | "descans"; startedAt: number; endedAt: number; segueix: 0 | 1 };
// (a break going on, up to now: its end is still the one it was meant to have)
const steps = db.query<Step, [number, number, number, number]>(`
  SELECT id, 'bloc' AS tipus, startedAt, endedAt, previMs > 0 AS segueix FROM timer WHERE sessioId = ?1 AND endedAt IS NOT NULL
  UNION ALL
  SELECT id, 'descans', startedAt, CASE WHEN endedAt = (SELECT breakEndsAt FROM pomodoro p WHERE p.sessioId = ?3) THEN ?2 ELSE MIN(endedAt, ?2) END, 0
    FROM descans WHERE sessioId = ?3 AND startedAt < ?4
  ORDER BY startedAt, endedAt`);
// its blocks and breaks, in order (a break going on, up to now)
export const stepsOf = (sessioId: number, now = Date.now()) => steps.all(sessioId, now, sessioId, now);
// the session that is going on, if any (it can't be deleted or edited from the list meanwhile)
export const activeSession = (userId: string) => q.plan.get(userId)?.sessioId ?? q.running.get(userId)?.sessioId ?? null;

// ---- once: the blocks saved before sessions existed are grouped into sessions ----
// Consecutive pomodoro blocks with the same label and less than an hour between them are taken as
// one session; the time between them, as its breaks (pauses included: they were not kept apart)
if (newColumns) db.transaction(() => {
  type Old = { id: number; userId: string; label: string; food: string; startedAt: number; endedAt: number | null };
  const rows = db.query<Old, [string]>(
    "SELECT id, userId, label, food, startedAt, endedAt FROM timer WHERE food = ? AND sessioId IS NULL ORDER BY userId, startedAt").all(POMODORO_FOOD);
  const groups: Old[][] = [];
  for (const r of rows) {
    const g = groups.at(-1), prev = g?.at(-1);
    if (g && prev && prev.userId === r.userId && prev.label === r.label && prev.endedAt !== null && r.startedAt - prev.endedAt < 3_600_000) g.push(r);
    else groups.push([r]);
  }
  const link = db.query<null, [number, number]>("UPDATE timer SET sessioId = ? WHERE id = ?");
  const last = new Map<string, number>();
  for (const g of groups) {
    const done = g.filter((r) => r.endedAt !== null);
    const blockMs = Math.max(60_000, ...done.map((r) => r.endedAt! - r.startedAt));
    const first = g[0]!, { id } = q.session.get(first.userId, first.food, g.at(-1)!.label, g.length, blockMs, 0)!;
    g.forEach((r, i) => {
      link.run(id, r.id);
      const prev = g[i - 1];
      if (prev?.endedAt && prev.endedAt < r.startedAt) q.breakStart.run(id, prev.endedAt, r.startedAt);
    });
    last.set(first.userId, id);
  }
  // a series going on right now keeps going in its user's latest session
  for (const [userId, id] of last) db.query("UPDATE pomodoro SET sessioId = ? WHERE userId = ? AND sessioId IS NULL").run(id, userId);
  // a series in a break whose blocks were all thrown away has no session yet
  for (const p of db.query<{ userId: string; blocks: number; blockMs: number; breakMs: number; label: string; food: string }, []>(
    "SELECT userId, blocks, blockMs, breakMs, label, food FROM pomodoro WHERE sessioId IS NULL").all()) {
    const { id } = q.session.get(p.userId, p.food, p.label, p.blocks, p.blockMs, p.breakMs)!;
    db.query("UPDATE pomodoro SET sessioId = ? WHERE userId = ?").run(id, p.userId);
  }
})();
