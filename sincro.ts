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
//   Si un plat acabat, fet sense connexió, coincideix amb un altre, la resposta ho diu (`solapats`; vegeu solapats.ts).
// - Els plats de temporada (menjars.ts): si avui, al servidor, no n'és, l'hora del dispositiu no serveix per demostrar que
//   llavors sí que ho era. Es desa com el plat de sempre que compta igual (i es diu: `canviat`), i no es perd el temps.
import { db } from "./auth";
import { enEditar, solapat, type Solapat } from "./solapats";
import { platSubstitut, FOODS } from "./menjars";
import { potEscalfar } from "./rebost";
import { advance, nextBlock, planOf, takeBreak, tidySessions } from "./pomodoro";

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
  start: (userId: string, body: Cos, now: number, today?: number) => Resposta;
  stop: (userId: string, label: string | undefined, now: number) => Resposta;
  pause: (userId: string, resume: boolean, now: number) => Resposta;
  label: (userId: string, label: unknown) => Resposta;
  item: (userId: string, path: string, body: Cos, now?: number) => Resposta | null;
};

const MAX_ACTIONS = 1000;
export const MAX_AGE = 60 * 86_400_000;
const UID = /^[\w-]{8,64}$/;
// (go-on: el d'abans, quan les crispetes s'acabaven soles; ara ja segueixen, i no fa res)
const KINDS = ["start", "stop", "pause", "resume", "label", "go-on", "break", "block", "item"];
type Accio = Cos & { uid: string; tipus: string; at: number };

type Fila = Record<string, string | number | null>;
const q = {
  seen: db.query<{ clau: string | null }, [string, string]>("SELECT clau FROM accio WHERE userId = ? AND uid = ?"),
  save: db.query<null, [string, string, string | null, number]>("INSERT INTO accio (userId, uid, clau, at) VALUES (?, ?, ?, ?)"),
  running: db.query<{ id: number; startedAt: number; pausedAt: number | null; pausedMs: number; previMs: number; targetMs: number | null; overMs: number | null }, [string]>("SELECT id, startedAt, pausedAt, pausedMs, previMs, targetMs, overMs FROM timer WHERE userId = ? AND endedAt IS NULL LIMIT 1"),
  notOver: db.query<null, [number]>("UPDATE timer SET overMs = NULL WHERE id = ?"),
};

// el plat que hi ha en marxa (o al descans), o null
export function clauActiva(userId: string): string | null {
  const s = planOf(userId)?.sessioId;
  if (s) return "s" + s;
  const r = q.running.get(userId);
  return r ? "t" + r.id : null;
}

// ---- tornar enrere: el servidor ja ha fet avançar el plat (l'han mirat) més enllà del moment de l'acció ----
// Per exemple: les crispetes es van posar en pausa sense connexió al minut 3 de 5 i, quan arriba, el servidor
// ja els compta temps de més. Es desfà el que s'ha fet sol després de `at`; mai el que ha fet algú.
function rewind(userId: string, clau: string, at: number) {
  const p = planOf(userId), r = q.running.get(userId);
  if (!r || clauActiva(userId) !== clau) return;
  const llargada = p ? p.blockMs : r.targetMs;
  // el bloc o les crispetes encara no havien arribat al seu temps
  if (r.startedAt <= at && r.overMs !== null && llargada !== null && at < r.startedAt + r.pausedMs - r.previMs + llargada) q.notOver.run(r.id);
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
  const sessioId = plan?.sessioId ?? timer?.sessioId;
  const session = sessioId ? one("SELECT * FROM sessio WHERE id = ?", sessioId) : null;
  db.query("DELETE FROM pomodoro WHERE userId = ?").run(userId);
  db.query("DELETE FROM timer WHERE userId = ? AND endedAt IS NULL").run(userId);
  return () => {
    if (session) insert("sessio", session, "OR IGNORE");
    if (timer) insert("timer", timer);
    if (plan) insert("pomodoro", plan);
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
    // plats amb les hores canviades a mà sense connexió: amb què coincideixen ara i abans no
    const editats = new Map<string, Set<string | null>>();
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
        const fes = () => ops.item(userId, own, (a.cos && typeof a.cos === "object" ? a.cos : {}) as Cos, now) ?? { status: 404, data: { error: "No trobat" } };
        const edita = now - real > 15_000 ? /^\/api\/(timers|sessions)\/(\d+)\/edit$/.exec(own) : null, k = edita && (edita[1] === "sessions" ? "s" : "t") + edita[2];
        r = { status: 404, data: null };
        const s = k ? enEditar(userId, k, now, () => { r = fes(); }) : (r = fes(), null);
        if (k) editats.set(k, new Set([...(editats.get(k) ?? []), ...(s?.altres ?? []).map((x) => x.clau)]));
      } else if (real < now - MAX_AGE) {
        r = { status: 400, data: { error: "Fa massa temps d'aquest canvi" } };
      } else {
        let at = Math.max(Math.min(real, now), previous);
        previous = at;
        if (a.tipus === "start") {
          advance(userId, at);
          // n'hi ha un altre en marxa: si és ara mateix, es diu; si és de quan no hi havia connexió, s'aparta
          if (clauActiva(userId) && !restore && now - at > 15_000) restore = park(userId);
          const fora = typeof a.food === "string" && FOODS.includes(a.food) && !potEscalfar(userId, a.food, now);
          r = ops.start(userId, fora ? { ...a, food: platSubstitut(a) } : a, at, now);
          if (r.status < 300) {
            clau = clauActiva(userId);
            if (fora) r = { ...r, data: { ...(r.data as object), canviat: a.food } };
          }
        } else {
          const target = typeof a.clau === "string" && a.clau[0] === "u" ? q.seen.get(userId, a.clau.slice(1))?.clau ?? null : (a.clau as string | undefined) ?? null;
          if (target) rewind(userId, target, at);
          advance(userId, at);
          if (target && clauActiva(userId) !== target) r = { status: 409, data: { error: "Aquest plat ja no està en marxa" } };
          else {
            // (els rellotges no són mai exactes: res no pot passar abans que comenci el plat)
            const run = q.running.get(userId);
            if (run) at = Math.max(at, run.startedAt + run.pausedMs, run.pausedAt ?? 0);
            // (el descans, igual)
            const p = planOf(userId);
            if (!run && p?.breakEndsAt) at = Math.max(at, p.breakEndsAt - p.breakMs);
            const label = typeof a.label === "string" ? a.label : undefined;
            r = a.tipus === "stop" ? ops.stop(userId, label, at)
              : a.tipus === "label" ? ops.label(userId, label)
              : a.tipus === "go-on" ? { status: 200, data: {} }
              : a.tipus === "break" ? (takeBreak(userId, at) ? { status: 200, data: {} } : { status: 409, data: { error: "Ara no toca cap descans" } })
              : a.tipus === "block" ? (nextBlock(userId, at) ? { status: 200, data: {} } : { status: 409, data: { error: "Ara no hi ha cap descans" } })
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
    // (també de les repetides: potser la resposta d'abans es va perdre)
    const claus = new Set((accions as Accio[]).map((a) => a.tipus === "start" ? "u" + a.uid : a.tipus === "stop" ? a.clau : null)
      .map((c) => typeof c !== "string" ? null : c[0] === "u" ? q.seen.get(userId, c.slice(1))?.clau : c).filter((c) => !!c)) as Set<string>;
    const solapats = new Map([...claus].map((c) => solapat(userId, c, now)).filter((s): s is Solapat => !!s).map((s) => [s.clau, s]));
    for (const [k, amb] of editats) {
      const s = amb.size && !solapats.has(k) ? solapat(userId, k, now, "hores") : null, altres = s?.altres.filter((x) => amb.has(x.clau)) ?? [];
      if (s && altres.length) solapats.set(k, { ...s, altres });
    }
    return { status: 200, data: { resultats, desats, solapats: [...solapats.values()] } };
  })();
}
