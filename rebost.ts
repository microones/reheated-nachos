// The pantry ("el rebost"): which dishes each user has ever heated, and when for the first time.
import { db } from "./auth";
import { deTemporada, disponible, plats } from "./menjars";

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
// when each dish was heated for the first time: when that dish started or, if it was deleted, when it was unlocked
const unlockedOf = db.query<{ food: string; at: number }, [string]>(`SELECT food, MIN(unlockedAt, COALESCE(
    (SELECT MIN(startedAt) FROM timer t WHERE t.userId = u.userId AND t.food = u.food AND t.endedAt IS NOT NULL), unlockedAt)) AS at
  FROM unlocked_food u WHERE userId = ?`);
export const rebostDe = (userId: string): Record<string, number> => Object.fromEntries(unlockedOf.all(userId).map((u) => [u.food, u.at]));

// a seasonal dish can be started on its days and, once somebody has unlocked it, by them whenever they want (unless it's hidden)
const has = db.query<{ one: number }, [string, string]>("SELECT 1 AS one FROM unlocked_food WHERE userId = ? AND food = ?");
export const potEscalfar = (userId: string, food: string, now: number) =>
  disponible(food, now) || (deTemporada(food) && !plats()[food]!.amagat && !!has.get(userId, food));
