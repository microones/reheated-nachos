// Sincronització: el que s'ha fet en un dispositiu (amb connexió o sense) arriba aquí com una llista
// d'accions en ordre, cadascuna amb l'hora en què es va fer. Es repeteixen una per una, com si haguessin
// arribat llavors: les mateixes funcions que fan servir les rutes de sempre (start, pause, stop...) i
// advance() de pomodoro.ts reben l'hora de l'acció en lloc de la d'ara. Així les pauses, les crispetes i
// els blocs i descansos del pomodoro surten igual que si hi hagués hagut connexió.
//
// - Cap duplicat: cada acció porta un identificador únic (uid) que es desa a la taula `accio`; si la
//   connexió es talla i el dispositiu la torna a enviar, no es repeteix. Tota la tanda és una transacció.
// - El rellotge del dispositiu: envia quina hora té ("ara") i totes les hores es corregeixen amb la diferència.
//   Cap acció no pot ser del futur, ni anterior a la que la precedeix, ni de fa més de MAX_AGE.
// - Cada acció diu a quin plat es refereix (clau): "t<id>" un plat, "s<id>" una sessió de pomodoro, i
//   "u<uid>" un que es va començar en aquell dispositiu i encara no sap quin id té. Si aquell plat ja no és
//   en marxa (l'han aturat des d'un altre lloc), l'acció no fa res: el seu temps ja està desat.
// - Dos plats alhora: si n'hi ha un en marxa aquí i el dispositiu n'havia començat un altre sense connexió,
//   el d'aquí continua i el del dispositiu es desa amb el temps que porta. No es perd temps de cap dels dos.
import { db } from "./auth";
import { advance, activeSession, canGoOn, goOn, planOf, takeBreak, tidySessions } from "./pomodoro";

db.exec(`
  CREATE TABLE IF NOT EXISTS accio (
    userId TEXT    NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    uid    TEXT    NOT NULL,
    clau   TEXT,               -- el plat que va començar (només les de començar)
    at     INTEGER NOT NULL,   -- quan ha arribat
    PRIMARY KEY (userId, uid)
  )`);

export type Resposta = { status: number; data: unknown };
type Cos = Record<string, unknown>;
// les accions de les rutes de sempre, amb l'hora (server.ts)
export type Operacions = {
  start: (userId: string, body: Cos, now: number) => Resposta;
  stop: (userId: string, label: string | undefined, now: number) => Resposta;
  pause: (userId: string, resume: boolean, now: number) => Resposta;
  label: (userId: string, label: unknown) => Resposta;
  item: (userId: string, path: string, body: Cos) => Resposta | null;
};

const MAX_ACTIONS = 1000;
export const MAX_AGE = 60 * 86_400_000;
const UID = /^[\w-]{8,64}$/;
const KINDS = ["start", "stop", "pause", "resume", "label", "go-on", "break", "item"];
type Accio = Cos & { uid: string; tipus: string; at: number };

type Fila = Record<string, string | number | null>;
const q = {
  seen: db.query<{ clau: string | null }, [string, string]>("SELECT clau FROM accio WHERE userId = ? AND uid = ?"),
  save: db.query<null, [string, string, string | null, number]>("INSERT INTO accio (userId, uid, clau, at) VALUES (?, ?, ?, ?)"),
  running: db.query<{ id: number; startedAt: number; pausedAt: number | null; pausedMs: number }, [string]>("SELECT id, startedAt, pausedAt, pausedMs FROM timer WHERE userId = ? AND endedAt IS NULL LIMIT 1"),
  ended: db.query<{ timerId: number; startedAt: number; lengthMs: number; at: number; sessioId: number | null }, [string]>(
    "SELECT a.timerId, a.startedAt, a.lengthMs, a.at, t.sessioId FROM acabat a JOIN timer t ON t.id = a.timerId AND t.startedAt = a.startedAt AND t.endedAt = a.startedAt + a.lengthMs WHERE a.userId = ?"),
  reopen: db.query<null, [number, number]>("UPDATE timer SET endedAt = NULL, pausedAt = NULL, pausedMs = ?, overMs = NULL WHERE id = ?"),
  forget: db.query<null, [string]>("DELETE FROM acabat WHERE userId = ?"),
};

// el plat que hi ha en marxa (o al descans), o null
export function clauActiva(userId: string): string | null {
  const s = activeSession(userId);
  if (s !== null) return "s" + s;
  const r = q.running.get(userId);
  return r ? "t" + r.id : null;
}

// ---- tornar enrere: el servidor ja ha fet avançar el plat (l'han mirat) més enllà del moment de l'acció ----
// Per exemple: es va posar en pausa sense connexió al minut 10 d'un bloc de 25 i, quan arriba, el servidor
// ja l'ha donat per acabat. Es desfà el que s'ha fet sol després de `at`; mai el que ha aturat algú.
function rewind(userId: string, clau: string, at: number) {
  const id = Number(clau.slice(1)), e = q.ended.get(userId);
  if (clau[0] === "t") {
    if (e && e.sessioId === null && e.timerId === id && at < e.at) {
      q.reopen.run(e.at - e.startedAt - e.lengthMs, id);
      q.forget.run(userId);
    }
    return;
  }
  const p = planOf(userId);
  if (p ? p.sessioId !== id : e?.sessioId !== id) return;
  type Pas = { id: number; startedAt: number; endedAt: number | null };
  const last = db.query<Pas, [number]>("SELECT id, startedAt, endedAt FROM timer WHERE sessioId = ? ORDER BY startedAt DESC LIMIT 1").get(id);
  const lastBreak = db.query<Pas, [number]>("SELECT id, startedAt, endedAt FROM descans WHERE sessioId = ? ORDER BY startedAt DESC LIMIT 1").get(id);
  // ja és on toca: res del que hi ha no ha començat ni acabat després de l'acció
  const endOfLast = last && last.endedAt !== null ? (lastBreak && lastBreak.startedAt >= last.startedAt ? lastBreak.startedAt : e?.timerId === last.id ? e.at : null) : null;
  if ((!last || last.startedAt <= at) && (endOfLast === null || endOfLast <= at)) return;
  const s = db.query<Fila, [number]>("SELECT * FROM sessio WHERE id = ?").get(id)!;
  // quan s'acaba cada bloc al rellotge: on comença el descans o el bloc següent
  const blocs = db.query<Pas, [number]>("SELECT id, startedAt, endedAt FROM timer WHERE sessioId = ? ORDER BY startedAt").all(id);
  const breaks = db.query<Pas, [number]>("SELECT id, startedAt, endedAt FROM descans WHERE sessioId = ? ORDER BY startedAt").all(id);
  const keep = blocs.filter((b, i) => i === 0 || b.startedAt <= at), current = keep.at(-1)!;
  const next = blocs[keep.length];
  const clockEnd = breaks.find((b) => b.startedAt >= current.startedAt)?.startedAt ?? next?.startedAt ?? (e?.timerId === current.id ? e.at : null);
  for (const b of blocs.slice(keep.length)) db.query("DELETE FROM timer WHERE id = ?").run(b.id);
  let done = keep.length - 1, breakEndsAt: number | null = null;
  if (current.endedAt !== null && clockEnd !== null && at < clockEnd) {
    q.reopen.run(Math.max(0, clockEnd - current.startedAt - (current.endedAt - current.startedAt)), current.id);
    db.query("DELETE FROM descans WHERE sessioId = ? AND startedAt >= ?").run(id, clockEnd);
    q.forget.run(userId);
  } else if (current.endedAt !== null) {
    // al descans que ve després d'aquest bloc
    done = keep.length;
    breakEndsAt = breaks.find((b) => b.startedAt >= current.startedAt)?.endedAt ?? null;
    db.query("DELETE FROM descans WHERE sessioId = ? AND startedAt > ?").run(id, at);
    if (clockEnd !== null) db.query("INSERT OR REPLACE INTO acabat (userId, timerId, startedAt, lengthMs, at) VALUES (?, ?, ?, ?, ?)")
      .run(userId, current.id, current.startedAt, current.endedAt - current.startedAt, clockEnd);
  }
  db.query("INSERT OR REPLACE INTO pomodoro (userId, blocks, blockMs, breakMs, done, label, food, breakEndsAt, sessioId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(userId, s.blocks!, s.blockMs!, s.breakMs!, done, s.label!, s.food!, breakEndsAt, id);
}

// ---- un plat en marxa d'un altre dispositiu s'aparta mentre es repeteixen les accions, i després torna on era ----
function insert(table: string, row: Fila, or = "") {
  const cols = Object.keys(row);
  db.query(`INSERT ${or} INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...(Object.values(row) as (string | number | null)[]));
}
function park(userId: string): () => void {
  const one = (sql: string, v: string | number) => db.query<Fila, [string | number]>(sql).get(v);
  const plan = one("SELECT * FROM pomodoro WHERE userId = ?", userId);
  const timer = one("SELECT * FROM timer WHERE userId = ? AND endedAt IS NULL", userId);
  const ended = one("SELECT * FROM acabat WHERE userId = ?", userId);
  const session = plan ? one("SELECT * FROM sessio WHERE id = ?", plan.sessioId!) : null;
  db.query("DELETE FROM pomodoro WHERE userId = ?").run(userId);
  db.query("DELETE FROM timer WHERE userId = ? AND endedAt IS NULL").run(userId);
  q.forget.run(userId);
  return () => {
    if (session) insert("sessio", session, "OR IGNORE");
    if (timer) insert("timer", timer);
    if (plan) insert("pomodoro", plan);
    q.forget.run(userId);
    if (ended) insert("acabat", ended);
  };
}

function valid(v: unknown): v is Accio {
  if (!v || typeof v !== "object") return false;
  const a = v as Cos;
  return typeof a.uid === "string" && UID.test(a.uid) && typeof a.tipus === "string" && KINDS.includes(a.tipus)
    && typeof a.at === "number" && Number.isSafeInteger(a.at) && a.at > 0
    && (a.clau === undefined || (typeof a.clau === "string" && /^([ts]\d{1,15}|u[\w-]{8,64})$/.test(a.clau)));
}

export type Resultat = { uid: string; ok: boolean; error?: string; repetida?: true; data?: unknown };
export function sincronitza(userId: string, body: Cos, ops: Operacions, now = Date.now()): Resposta {
  const { de, ara, accions } = body;
  // les accions són d'un compte: si al dispositiu ara n'hi ha un altre d'obert, no s'hi barregen
  if (de !== userId) return { status: 409, data: { error: "Aquests canvis són d'un altre compte" } };
  if (typeof ara !== "number" || !Number.isSafeInteger(ara)) return { status: 400, data: { error: "Falta l'hora del dispositiu" } };
  if (!Array.isArray(accions) || accions.length > MAX_ACTIONS || !accions.every(valid)) return { status: 400, data: { error: "Accions no vàlides" } };
  return db.transaction((): Resposta => {
    const resultats: Resultat[] = [];
    let restore: (() => void) | null = null, previous = 0, desats = 0;
    // el plat apartat torna; el del dispositiu, si encara és en marxa, es desa amb el temps que porta
    const settle = () => {
      if (!restore) return;
      advance(userId, now);
      if (clauActiva(userId)) { ops.stop(userId, undefined, now); desats++; }
      tidySessions(userId);
      restore();
      restore = null;
    };
    for (const a of accions as Accio[]) {
      const seen = q.seen.get(userId, a.uid);
      if (seen) { resultats.push({ uid: a.uid, ok: true, repetida: true }); continue; }
      const real = a.at + (now - ara);
      let clau: string | null = null, r: Resposta;
      if (a.tipus === "item") {
        const path = typeof a.ruta === "string" ? a.ruta : "";
        // un plat que es va començar sense connexió: ara ja se sap quin és
        const own = path.replace(/^\/api\/timers\/u([\w-]{8,64})\//, (_, uid) => {
          const c = q.seen.get(userId, uid)?.clau;
          return c ? `/api/${c[0] === "s" ? "sessions" : "timers"}/${c.slice(1)}/` : "/";
        });
        r = ops.item(userId, own, (a.cos && typeof a.cos === "object" ? a.cos : {}) as Cos) ?? { status: 404, data: { error: "No trobat" } };
      } else if (real < now - MAX_AGE) {
        r = { status: 400, data: { error: "Fa massa temps d'aquest canvi" } };
      } else {
        let at = Math.max(Math.min(real, now), previous);
        previous = at;
        if (a.tipus === "start") {
          advance(userId, at);
          // n'hi ha un altre en marxa: si és ara mateix, es diu; si és de quan no hi havia connexió, s'aparta
          if (clauActiva(userId) && !restore && now - at > 15_000) restore = park(userId);
          r = ops.start(userId, a, at);
          if (r.status < 300) clau = clauActiva(userId);
        } else {
          const target = typeof a.clau === "string" && a.clau[0] === "u" ? q.seen.get(userId, a.clau.slice(1))?.clau ?? null : (a.clau as string | undefined) ?? null;
          if (target) rewind(userId, target, at);
          advance(userId, at);
          const goes = a.tipus === "go-on" ? canGoOn(userId, at)?.clau : clauActiva(userId);
          if (target && goes !== target) r = { status: 409, data: { error: "Aquest plat ja no està en marxa" } };
          else {
            // (els rellotges no són mai exactes: res no pot passar abans que comenci el plat)
            const run = q.running.get(userId);
            if (run) at = Math.max(at, run.startedAt + run.pausedMs, run.pausedAt ?? 0);
            const label = typeof a.label === "string" ? a.label : undefined;
            r = a.tipus === "stop" ? ops.stop(userId, label, at)
              : a.tipus === "label" ? ops.label(userId, label)
              : a.tipus === "go-on" ? (goOn(userId, at) ? { status: 200, data: {} } : { status: 409, data: { error: "Aquest plat ja no es pot continuar" } })
              : a.tipus === "break" ? (takeBreak(userId, at) ? { status: 200, data: {} } : { status: 409, data: { error: "Ara no toca cap descans" } })
              : ops.pause(userId, a.tipus === "resume", at);
          }
        }
      }
      q.save.run(userId, a.uid, clau, now);
      const ok = r.status < 300;
      resultats.push({ uid: a.uid, ok, data: ok ? r.data : undefined, error: ok ? undefined : (r.data as { error?: string }).error });
    }
    settle();
    advance(userId, now);
    return { status: 200, data: { resultats, desats } };
  })();
}
