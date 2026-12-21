// Pomodoro: a dish ("pomodoro") heated in a series of blocks of a fixed length, with an optional
// break between them. Every block is an ordinary timer row, so it shows up everywhere like any other
// dish (lists, stats, friends). This table only holds the plan of the series that is going on.
//
// While a block runs there is a running timer row (endedAt NULL), and pauses work as usual.
// During a break there is no running row: breakEndsAt says when the next block starts.
// Nothing needs to be awake for the series to go on: advance() works out, from the clock, which
// blocks have ended (and saves them) and starts the next ones. It is called before anything reads
// or changes the running timer, so the state is always up to date.
import { db } from "./auth";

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

export const POMODORO_FOOD = "pomodoro";
// limits of a series (whole numbers)
export const LIMITS = { blocks: [1, 12], minutes: [1, 240], breakMinutes: [0, 60] } as const;

export type Plan = { blocks: number; blockMs: number; breakMs: number; done: number; label: string; food: string; breakEndsAt: number | null };
type Row = { id: number; label: string; startedAt: number; pausedAt: number | null; pausedMs: number };

const q = {
  plan: db.query<Plan, [string]>("SELECT blocks, blockMs, breakMs, done, label, food, breakEndsAt FROM pomodoro WHERE userId = ?"),
  create: db.query<null, [string, number, number, number, string, string]>(
    "INSERT OR REPLACE INTO pomodoro (userId, blocks, blockMs, breakMs, done, label, food, breakEndsAt) VALUES (?, ?, ?, ?, 0, ?, ?, NULL)"),
  remove: db.query<null, [string]>("DELETE FROM pomodoro WHERE userId = ?"),
  progress: db.query<null, [number, number | null, string, string]>("UPDATE pomodoro SET done = ?, breakEndsAt = ?, label = ? WHERE userId = ?"),
  relabel: db.query<null, [string, string]>("UPDATE pomodoro SET label = ? WHERE userId = ?"),
  running: db.query<Row, [string]>("SELECT id, label, startedAt, pausedAt, pausedMs FROM timer WHERE userId = ? AND endedAt IS NULL LIMIT 1"),
  // a block that reached its length ends exactly then (startedAt + its length; pauses don't count)
  close: db.query<null, [number, number]>("UPDATE timer SET endedAt = startedAt + ?, pausedAt = NULL, pausedMs = 0 WHERE id = ?"),
  start: db.query<null, [string, string, string, number]>("INSERT INTO timer (userId, label, food, startedAt) VALUES (?, ?, ?, ?)"),
  everyone: db.query<{ userId: string }, []>("SELECT userId FROM pomodoro"),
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

export function startSeries(userId: string, plan: { blocks: number; blockMs: number; breakMs: number }, label: string, food: string) {
  q.create.run(userId, plan.blocks, plan.blockMs, plan.breakMs, label, food);
}
export const endSeries = (userId: string) => q.remove.run(userId);
export const planOf = (userId: string) => q.plan.get(userId);
export const relabelSeries = (userId: string, label: string) => q.relabel.run(label, userId);

// brings the series up to `now`: saves the blocks that have ended, goes through the breaks and
// starts the blocks that are due (several, if nobody looked for a while)
export const advance = db.transaction((userId: string, now = Date.now()) => {
  for (let guard = 0; guard < 100; guard++) {
    const p = q.plan.get(userId);
    if (!p) return;
    const r = q.running.get(userId);
    if (r) {
      if (r.pausedAt !== null) return;   // paused: the block can't end
      const end = r.startedAt + r.pausedMs + p.blockMs;   // on the clock, pauses included
      if (now < end) return;
      q.close.run(p.blockMs, r.id);
      const done = p.done + 1;
      if (done >= p.blocks) { q.remove.run(userId); return; }
      if (p.breakMs > 0) q.progress.run(done, end + p.breakMs, r.label, userId);
      else { q.progress.run(done, null, r.label, userId); q.start.run(userId, r.label, p.food, end); }
    } else if (p.breakEndsAt !== null) {
      if (now < p.breakEndsAt) return;
      q.start.run(userId, p.label, p.food, p.breakEndsAt);
      q.progress.run(p.done, null, p.label, userId);
    } else {
      // the block was stopped or thrown away some other way: the series is over
      q.remove.run(userId);
      return;
    }
  }
});

// for the lists that show everybody at once (admin panel)
export function advanceEveryone(now = Date.now()) {
  for (const { userId } of q.everyone.all()) advance(userId, now);
}
