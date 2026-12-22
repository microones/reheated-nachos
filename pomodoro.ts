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
// During a break there is no running row: breakEndsAt says when the next block starts.
// Nothing needs to be awake for the series to go on: advance() works out, from the clock, which
// blocks have ended (and saves them) and starts the next ones. It is called before anything reads
// or changes the running timer, so the state is always up to date.
//
// Popcorn ("crispetes") is the same without breaks: a single timer with a length (timer.targetMs),
// a countdown. advance() also ends it, exactly when it reaches its length (pauses don't count).
//
// Going on ("segueix escalfant"): a block or a popcorn timer that has just ended by itself can be opened
// again, as if it had never ended: the time since then counts. It then has no end (timer.overMs says how
// long it was meant to be, and the time beyond that is the extra) until it is stopped, or, if there are
// blocks left, until the break is asked for. `acabat` remembers the one that can be opened again.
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
db.exec(`
  CREATE TABLE IF NOT EXISTS acabat (
    userId    TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
    timerId   INTEGER NOT NULL,
    startedAt INTEGER NOT NULL,
    lengthMs  INTEGER NOT NULL,
    at        INTEGER NOT NULL      -- when it ended on the clock (pauses included)
  )`);
// how long after the end of the last block (or the popcorn) it can be opened again
export const GO_ON_MS = 30 * 60_000;

export const POMODORO_FOOD = "pomodoro";
export const POPCORN_FOOD = "crispetes";
// minutes of a popcorn timer (whole numbers)
export const POPCORN_MINUTES = [1, 240] as const;
// limits of a series (whole numbers)
export const LIMITS = { blocks: [1, 12], minutes: [1, 240], breakMinutes: [0, 60] } as const;

export type Plan = { blocks: number; blockMs: number; breakMs: number; done: number; label: string; food: string; breakEndsAt: number | null; sessioId: number };
type Row = { id: number; label: string; startedAt: number; pausedAt: number | null; pausedMs: number; overMs: number | null };

const q = {
  plan: db.query<Plan, [string]>("SELECT blocks, blockMs, breakMs, done, label, food, breakEndsAt, sessioId FROM pomodoro WHERE userId = ?"),
  create: db.query<null, [string, number, number, number, string, string, number]>(
    "INSERT OR REPLACE INTO pomodoro (userId, blocks, blockMs, breakMs, done, label, food, breakEndsAt, sessioId) VALUES (?, ?, ?, ?, 0, ?, ?, NULL, ?)"),
  session: db.query<{ id: number }, [string, string, string, number, number, number]>(
    "INSERT INTO sessio (userId, food, label, blocks, blockMs, breakMs) VALUES (?, ?, ?, ?, ?, ?) RETURNING id"),
  relabelSession: db.query<null, [string, number]>("UPDATE sessio SET label = ? WHERE id = ?"),
  breakStart: db.query<null, [number, number, number]>("INSERT INTO descans (sessioId, startedAt, endedAt) VALUES (?, ?, ?)"),
  // stopped during a break: the break ends now
  breakCut: db.query<null, [number, number, number]>("UPDATE descans SET endedAt = ? WHERE sessioId = ? AND endedAt > ?"),
  // sessions left without any block (and that are not going on)
  tidy: db.query<null, [string]>(`DELETE FROM sessio WHERE userId = ?1
    AND NOT EXISTS (SELECT 1 FROM timer t WHERE t.sessioId = sessio.id)
    AND NOT EXISTS (SELECT 1 FROM pomodoro p WHERE p.sessioId = sessio.id)`),
  remove: db.query<null, [string]>("DELETE FROM pomodoro WHERE userId = ?"),
  progress: db.query<null, [number, number | null, string, string]>("UPDATE pomodoro SET done = ?, breakEndsAt = ?, label = ? WHERE userId = ?"),
  relabel: db.query<null, [string, string]>("UPDATE pomodoro SET label = ? WHERE userId = ?"),
  running: db.query<Row, [string]>("SELECT id, label, startedAt, pausedAt, pausedMs, overMs FROM timer WHERE userId = ? AND endedAt IS NULL LIMIT 1"),
  // a block that reached its length ends exactly then (startedAt + its length; pauses don't count)
  close: db.query<null, [number, number]>("UPDATE timer SET endedAt = startedAt + ?, pausedAt = NULL, pausedMs = 0 WHERE id = ?"),
  start: db.query<{ id: number; label: string; startedAt: number; endedAt: number | null }, [string, string, string, number, number]>(
    "INSERT INTO timer (userId, label, food, startedAt, sessioId) VALUES (?, ?, ?, ?, ?) RETURNING id, label, startedAt, endedAt"),
  everyone: db.query<{ userId: string }, []>(
    "SELECT userId FROM pomodoro UNION SELECT userId FROM timer WHERE endedAt IS NULL AND targetMs IS NOT NULL AND overMs IS NULL"),
  // popcorn: the running timer with a length, if it has reached it (not while paused)
  popcornDone: db.query<{ id: number; targetMs: number; startedAt: number; pausedMs: number }, [string, number]>(
    "SELECT id, targetMs, startedAt, pausedMs FROM timer WHERE userId = ? AND endedAt IS NULL AND targetMs IS NOT NULL AND overMs IS NULL AND pausedAt IS NULL AND startedAt + pausedMs + targetMs <= ?"),
  // the one that has just ended by itself, and only if nobody has edited or deleted it since
  ended: db.query<{ timerId: number; startedAt: number; lengthMs: number; at: number; label: string; food: string; sessioId: number | null }, [string]>(
    `SELECT a.timerId, a.startedAt, a.lengthMs, a.at, t.label, t.food, t.sessioId FROM acabat a
       JOIN timer t ON t.id = a.timerId AND t.userId = a.userId AND t.startedAt = a.startedAt AND t.endedAt = a.startedAt + a.lengthMs
     WHERE a.userId = ?`),
  remember: db.query<null, [string, number, number, number, number]>("INSERT OR REPLACE INTO acabat (userId, timerId, startedAt, lengthMs, at) VALUES (?, ?, ?, ?, ?)"),
  forget: db.query<null, [string]>("DELETE FROM acabat WHERE userId = ?"),
  reopen: db.query<null, [number, number, number]>("UPDATE timer SET endedAt = NULL, pausedAt = NULL, pausedMs = ?, overMs = ? WHERE id = ?"),
  sessionPlan: db.query<{ blocks: number; blockMs: number; breakMs: number; label: string; food: string }, [number]>(
    "SELECT blocks, blockMs, breakMs, label, food FROM sessio WHERE id = ?"),
  noBreak: db.query<null, [number, number]>("DELETE FROM descans WHERE sessioId = ? AND startedAt = ?"),
  // an extended block ends when the break is asked for (or when it was paused)
  closeExtended: db.query<null, [number, number]>("UPDATE timer SET endedAt = COALESCE(pausedAt, ?) - pausedMs, pausedAt = NULL, pausedMs = 0 WHERE id = ?"),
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
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) return "Minuts de les crispetes no vàlids";
  return v * 60_000;
}
export const startPopcorn = (userId: string, label: string, food: string, targetMs: number, now = Date.now()) =>
  q.startTimed.get(userId, label, food, now, targetMs)!;

// ---- going on after the end ----
// starting another dish or stopping by hand: there's nothing to go on with any more
export const forgetEnded = (userId: string) => { q.forget.run(userId); };
// what can be opened again now, if anything: { since: when it ended, until: until when it can be }.
// Between blocks, during the break; after the last one (or the popcorn), for GO_ON_MS
// (clau: "t<id>" o "s<id de la sessió>"; plat i serie: el que cal a la pàgina per reobrir-lo ella mateixa sense connexió)
export type GoOn = { since: number; until: number; food: string; clau: string; plat: { id: number; label: string; startedAt: number; lengthMs: number };
  serie: { blocks: number; blockMs: number; breakMs: number; sessioId: number } | null };
export function canGoOn(userId: string, now = Date.now()): GoOn | null {
  const e = q.ended.get(userId);
  if (!e || q.running.get(userId)) return null;
  const p = q.plan.get(userId);
  if (p && p.sessioId !== e.sessioId) return null;
  const until = p?.breakEndsAt ?? e.at + GO_ON_MS;
  if (now >= until) return null;
  const s = e.sessioId !== null ? q.sessionPlan.get(e.sessioId) : null;
  return { since: e.at, until, food: e.food, clau: e.sessioId !== null ? "s" + e.sessioId : "t" + e.timerId,
    plat: { id: e.timerId, label: e.label, startedAt: e.startedAt, lengthMs: e.lengthMs },
    serie: s ? { blocks: s.blocks, blockMs: s.blockMs, breakMs: s.breakMs, sessioId: e.sessioId! } : null };
}
export const goOn = db.transaction((userId: string, now = Date.now()): boolean => {
  if (!canGoOn(userId, now)) return false;
  const e = q.ended.get(userId)!, p = q.plan.get(userId);
  if (p) {
    // the break never happened, and the block isn't done yet
    q.noBreak.run(p.sessioId, e.at);
    q.progress.run(p.done - 1, null, p.label, userId);
  } else if (e.sessioId !== null) {
    // the series was over: it is back in its last block
    const s = q.sessionPlan.get(e.sessioId)!;
    q.create.run(userId, s.blocks, s.blockMs, s.breakMs, s.label, s.food, e.sessioId);
    q.progress.run(s.blocks - 1, null, s.label, userId);
  }
  // the pauses it had: what the clock says minus its length
  q.reopen.run(e.at - e.startedAt - e.lengthMs, e.lengthMs, e.timerId);
  q.forget.run(userId);
  return true;
});
// ends an extended block and starts the break, when there are blocks left
export const takeBreak = db.transaction((userId: string, now = Date.now()): boolean => {
  const p = q.plan.get(userId), r = q.running.get(userId);
  if (!p || !r || r.overMs === null || p.done + 1 >= p.blocks) return false;
  q.closeExtended.run(now, r.id);
  if (p.breakMs > 0) { q.progress.run(p.done + 1, now + p.breakMs, r.label, userId); q.breakStart.run(p.sessioId, now, now + p.breakMs); }
  else { q.progress.run(p.done + 1, null, r.label, userId); q.start.run(userId, r.label, p.food, now, p.sessioId); }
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
  if (p?.sessioId) q.breakCut.run(now, p.sessioId, now);
  q.remove.run(userId);
}
export const tidySessions = (userId: string) => q.tidy.run(userId);
export const planOf = (userId: string) => q.plan.get(userId);
export function relabelSeries(userId: string, label: string) {
  const p = q.plan.get(userId);
  q.relabel.run(label, userId);
  if (p?.sessioId) q.relabelSession.run(label, p.sessioId);
}

// brings the series up to `now`: saves the blocks that have ended, goes through the breaks and
// starts the blocks that are due (several, if nobody looked for a while)
export const advance = db.transaction((userId: string, now = Date.now()) => {
  const done = q.popcornDone.get(userId, now);
  if (done) {
    q.close.run(done.targetMs, done.id);
    q.remember.run(userId, done.id, done.startedAt, done.targetMs, done.startedAt + done.pausedMs + done.targetMs);
  }
  for (let guard = 0; guard < 100; guard++) {
    const p = q.plan.get(userId);
    if (!p) return;
    const r = q.running.get(userId);
    if (r) {
      if (r.pausedAt !== null) return;   // paused: the block can't end
      if (r.overMs !== null) return;     // extended: it only ends when asked
      const end = r.startedAt + r.pausedMs + p.blockMs;   // on the clock, pauses included
      if (now < end) return;
      q.close.run(p.blockMs, r.id);
      q.remember.run(userId, r.id, r.startedAt, p.blockMs, end);
      const done = p.done + 1;
      if (done >= p.blocks) { q.remove.run(userId); return; }
      if (p.breakMs > 0) { q.progress.run(done, end + p.breakMs, r.label, userId); q.breakStart.run(p.sessioId, end, end + p.breakMs); }
      else { q.progress.run(done, null, r.label, userId); q.start.run(userId, r.label, p.food, end, p.sessioId); }
    } else if (p.breakEndsAt !== null) {
      if (now < p.breakEndsAt) return;
      q.forget.run(userId);
      q.start.run(userId, p.label, p.food, p.breakEndsAt, p.sessioId);
      q.progress.run(p.done, null, p.label, userId);
    } else {
      // the block was stopped or thrown away some other way: the series is over
      q.remove.run(userId);
      q.tidy.run(userId);
      return;
    }
  }
});

// for the lists that show everybody at once (admin panel)
export function advanceEveryone(now = Date.now()) {
  for (const { userId } of q.everyone.all()) advance(userId, now);
}

// ---- the sessions, as the "parent" dishes of the list ----
export type Step = { tipus: "bloc" | "descans"; startedAt: number; endedAt: number };
const steps = db.query<Step, [number, number, number, number]>(`
  SELECT 'bloc' AS tipus, startedAt, endedAt FROM timer WHERE sessioId = ?1 AND endedAt IS NOT NULL
  UNION ALL
  SELECT 'descans', startedAt, MIN(endedAt, ?2) FROM descans WHERE sessioId = ?3 AND startedAt < ?4
  ORDER BY startedAt`);
// its blocks and breaks, in order (a break going on, up to now)
export const stepsOf = (sessioId: number, now = Date.now()) => steps.all(sessioId, now, sessioId, now);
// the session that is going on, if any (it can't be deleted or edited from the list meanwhile)
export const activeSession = (userId: string) => q.plan.get(userId)?.sessioId ?? null;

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
