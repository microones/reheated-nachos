// Dos plats que es trepitgen: aquell temps compta dues vegades, i es pregunta què se'n vol fer. Passa de dues maneres (`motiu`):
// - xarxa: un plat fet sense connexió, mentre se n'escalfava un altre des d'un altre dispositiu. Es diu en sincronitzar
//   (`solapats`, a sincro.ts).
// - hores: s'han canviat les hores d'un plat a mà. Es diu abans de desar-les (`provaEdicio`) o, si es va fer sense connexió,
//   en sincronitzar. Només si ara coincideix més que abans.
// Es poden deixar tal com estan, o escurçar (`escurca`) o esborrar l'un o l'altre.
//
// En escurçar-lo es treu només el tros trepitjat. Si en queden dos trossos (l'altre era al mig), el plat passa a ser una
// sessió amb dues parts, com quan es continua; un bloc de pomodoro, amb la seva continuació.
import { db } from "./auth";
import { activeSession, stepsOf, unwrapSession, wrapDish } from "./pomodoro";

type Fins = { id: number; food: string; label: string; startedAt: number; endedAt: number };
type Part = { id: number; userId: string; sessioId: number | null; label: string; food: string; startedAt: number; endedAt: number; targetMs: number | null; overMs: number | null; previMs: number };
// un plat, per dibuixar-lo en el temps: els blocs (o sessions) i els descansos, en ordre. blocks: null un plat sol, 0 un de
// continuat, i si no, els del pomodoro
type Tros = { tipus: "bloc" | "descans"; startedAt: number; endedAt: number };
type Costat = { food: string; label: string; startedAt: number; endedAt: number | null; ms: number; blocks: number | null; trossos: Tros[] };
// (clau: null si encara s'escalfa: no es pot tocar fins que s'aturi. queden: el temps que en quedaria, 0 si no val la pena.
// coincideixen i quedenPlat: el que es trepitja amb aquest, i el que quedaria del primer traient-ho)
type Altre = Costat & { clau: string | null; queden: number; coincideixen: number; quedenPlat: number };
export type Motiu = "xarxa" | "hores";
export type Solapat = { clau: string; motiu: Motiu; ms: number; queden: number; plat: Costat; altres: Altre[] };

const MIN_MS = 10_000;            // menys d'això no val la pena preguntar-ho (ni, si és el que queda, desar-ho)
const SENSE_XARXA_MS = 15_000;    // una acció que arriba més tard que això es va fer sense connexió
const PART = "SELECT id, userId, sessioId, label, food, startedAt, endedAt, targetMs, overMs, previMs FROM timer WHERE userId = ? AND endedAt IS NOT NULL";
const q = {
  plat: db.query<Part, [string, number]>(`${PART} AND id = ?`),
  parts: db.query<Part, [string, number]>(`${PART} AND sessioId = ? ORDER BY startedAt, id`),
  // quan va arribar l'acció que el va començar (un plat sol que després ha passat a ser una sessió hi consta com a plat)
  // (la taula la crea sincro.ts, que es carrega després)
  arribada: () => db.query<{ at: number }, [string, string, number]>(`SELECT MIN(at) AS at FROM accio WHERE userId = ?1
    AND (clau = ?2 OR (substr(?2, 1, 1) = 's' AND clau IN (SELECT 't' || id FROM timer WHERE sessioId = ?3)))`),
  // els altres que hi coincideixen, també el que s'escalfa ara (fins ara mateix)
  altres: db.query<{ sessioId: number | null; id: number; food: string; label: string; startedAt: number; endedAt: number | null; fins: number }, [string, number, number, number, number, number]>(`
    SELECT sessioId, id, food, label, startedAt, endedAt, COALESCE(endedAt, pausedAt, ?2) AS fins FROM timer
    WHERE userId = ?1 AND startedAt < ?4 AND COALESCE(endedAt, pausedAt, ?2) > ?3 AND id <> ?5 AND COALESCE(sessioId, 0) <> ?6 ORDER BY startedAt`),
  enMarxa: db.query<Fins, [number, string, number, number]>("SELECT id, food, label, startedAt, COALESCE(pausedAt, ?1) AS endedAt FROM timer WHERE userId = ?2 AND endedAt IS NULL AND (sessioId = ?3 OR id = ?4)"),
  blocks: db.query<{ blocks: number }, [number]>("SELECT blocks FROM sessio WHERE id = ?"),
  temps: db.query<null, [number, number, number]>("UPDATE timer SET startedAt = ?, endedAt = ? WHERE id = ?"),
  treu: db.query<null, [number]>("DELETE FROM timer WHERE id = ?"),
  afegeix: db.query<null, [string, string, string, number, number, number, number | null, number | null, number]>(
    "INSERT INTO timer (userId, label, food, startedAt, endedAt, sessioId, targetMs, overMs, previMs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"),
};

// el plat de què parla una clau: la d'un que ja és part d'una sessió és la de la sessió
function llegeix(userId: string, clau: string) {
  const id = Number(clau.slice(1));
  const sol = clau[0] === "t" ? q.plat.get(userId, id) : null;
  if (sol && sol.sessioId === null) return { clau, sessio: 0, parts: [sol] };
  const sessio = sol?.sessioId ?? (clau[0] === "s" ? id : 0);
  const parts = sessio ? q.parts.all(userId, sessio) : [];
  // (el que encara s'escalfa, quan s'aturi)
  return parts.length && activeSession(userId) !== sessio ? { clau: "s" + sessio, sessio, parts } : null;
}
// (respecte: només compta el que coincideix amb aquest altre plat)
function calcula(userId: string, parts: Part[], sessio: number, now: number, respecte?: { id: number }[]) {
  const altres = q.altres.all(userId, now, Math.min(...parts.map((p) => p.startedAt)), Math.max(...parts.map((p) => p.endedAt)), sessio ? 0 : parts[0]!.id, sessio || -1).filter((a) => !respecte || respecte.some((p) => p.id === a.id));
  // el que queda de cada part, traient-ne els trossos que coincideixen
  const trossos = parts.map((p) => {
    let lliure: [number, number][] = [[p.startedAt, p.endedAt]];
    for (const a of altres) lliure = lliure.flatMap(([x, y]): [number, number][] => a.fins <= x || a.startedAt >= y ? [[x, y]] : [[x, a.startedAt], [a.fins, y]]);
    return lliure.filter(([x, y]) => y - x >= 1000);
  });
  const trepitjats = altres.filter((a) => parts.some((p) => a.startedAt < p.endedAt && a.fins > p.startedAt));
  const ms = parts.reduce((s, p) => s + p.endedAt - p.startedAt, 0), queden = trossos.flat().reduce((s, [x, y]) => s + y - x, 0);
  return { trossos, trepitjats, ms, queden };
}

// un plat (una sessió, si sessio no és 0) amb tots els seus trossos; el que encara s'escalfa, fins ara
function costat(userId: string, sessio: number, id: number, now: number): Costat & { ids: number[] } {
  const fets = sessio ? q.parts.all(userId, sessio) : [q.plat.get(userId, id)].filter((p) => !!p), ara = q.enMarxa.get(now, userId, sessio || -1, sessio ? -1 : id);
  const blocs = [...fets, ...(ara ? [ara] : [])], ultim = blocs.at(-1)!;
  const trossos: Tros[] = [...blocs.map((b): Tros => ({ tipus: "bloc", startedAt: b.startedAt, endedAt: b.endedAt })),
    ...(sessio ? stepsOf(sessio, now).filter((x) => x.tipus === "descans").map(({ tipus, startedAt, endedAt }) => ({ tipus, startedAt, endedAt })) : [])]
    .sort((a, b) => a.startedAt - b.startedAt);
  return { food: ultim.food, label: ultim.label, startedAt: blocs[0]!.startedAt, endedAt: ara || (sessio && activeSession(userId) === sessio) ? null : Math.max(...blocs.map((b) => b.endedAt)),
    ms: blocs.reduce((s, b) => s + b.endedAt - b.startedAt, 0), blocks: sessio ? q.blocks.get(sessio)?.blocks ?? 0 : null, trossos, ids: blocs.map((b) => b.id) };
}

export function solapat(userId: string, clauPlat: string, now = Date.now(), motiu: Motiu = "xarxa"): Solapat | null {
  const p = llegeix(userId, clauPlat);
  if (!p) return null;
  if (motiu === "xarxa") {
    const arribada = q.arribada().get(userId, p.clau, p.sessio)?.at;
    if (!arribada || arribada - p.parts[0]!.startedAt < SENSE_XARXA_MS) return null;
  }
  const { trepitjats, ms, queden } = calcula(userId, p.parts, p.sessio, now);
  const val = (x: number) => (x >= MIN_MS ? x : 0);
  // (d'una sessió, una sola línia)
  const altres = new Map<string, Altre>();
  for (const a of trepitjats) {
    const k = a.sessioId ? "s" + a.sessioId : "t" + a.id;
    if (altres.has(k)) continue;
    const { ids, ...c } = costat(userId, a.sessioId ?? 0, a.id, now), el = llegeix(userId, k);
    const quedenPlat = calcula(userId, p.parts, p.sessio, now, ids.map((id) => ({ id }))).queden;
    if (ms - quedenPlat < MIN_MS) continue;
    altres.set(k, { ...c, clau: el && el.clau, coincideixen: ms - quedenPlat, quedenPlat: val(quedenPlat), queden: el ? val(calcula(userId, el.parts, el.sessio, now, p.parts).queden) : 0 });
  }
  if (!altres.size) return null;
  const { ids: _, ...plat } = costat(userId, p.sessio, p.parts[0]!.id, now);
  return { clau: p.clau, motiu, ms: ms - queden, queden: val(queden), plat, altres: [...altres.values()] };
}

// Edita les hores d'un plat (`edita`) i retorna amb què coincideix ara i abans no, o menys. (nom d'un altre: quan comença
// i què és, perquè en editar pot canviar de clau)
export function enEditar(userId: string, clau: string, now: number, edita: () => void): Solapat | null {
  const nom = (a: Altre) => a.food + a.startedAt, abans = new Map(solapat(userId, clau, now, "hores")?.altres.map((a) => [nom(a), a.coincideixen]));
  edita();
  const s = solapat(userId, clau, now, "hores"), altres = s?.altres.filter((a) => a.coincideixen >= (abans.get(nom(a)) ?? 0) + 1000) ?? [];
  return s && altres.length ? { ...s, altres } : null;
}

// retorna el que falla, si falla alguna cosa
// (respecte: l'altre plat, si només se n'ha de treure el que coincideix amb aquell)
const deClau = (userId: string, clau: unknown) => typeof clau === "string" && /^[ts]\d{1,15}$/.test(clau) ? llegeix(userId, clau) : null;
export const escurca = db.transaction((userId: string, clau: unknown, now = Date.now(), respecte?: unknown): string | null => {
  const p = deClau(userId, clau), r = respecte === undefined ? null : deClau(userId, respecte);
  if (!p || (respecte !== undefined && !r)) return "No s'ha trobat el plat";
  const { trossos, queden } = calcula(userId, p.parts, p.sessio, now, r?.parts);
  if (queden < MIN_MS) return "No en quedaria res: es pot esborrar";
  let sessio = p.sessio;
  if (!sessio && trossos[0]!.length > 1) sessio = wrapDish(p.parts[0]!.id);
  p.parts.forEach((t, i) => {
    const [primer, ...resta] = trossos[i]!;
    if (!primer) { q.treu.run(t.id); return; }
    q.temps.run(primer[0], primer[1], t.id);
    let abans = t.previMs + primer[1] - primer[0];
    for (const [x, y] of resta) { q.afegeix.run(userId, t.label, t.food, x, y, sessio, t.targetMs, t.overMs, abans); abans += y - x; }
  });
  if (sessio) unwrapSession(userId, sessio);   // (si només n'ha quedat una part, torna a ser un plat sol)
  return null;
});
