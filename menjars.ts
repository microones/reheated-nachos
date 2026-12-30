// Els plats que es poden escalfar. Els de sempre tenen cadascun la seva manera de comptar (natxos, cronòmetre; tomàquet,
// pomodoro; crispetes, temporitzador). Els de temporada només es poden començar uns dies de l'any (o sempre, si ja s'han desbloquejat: rebost.ts), i la
// manera es tria.
//
// Cada plat de temporada és d'una temporada, que té un nom i un o més períodes (dia d'inici i de final, cada any). Són a la
// base de dades i es canvien des del panell d'admin.
//
// Els dies els decideix sempre el rellotge del servidor, amb l'hora de Barcelona: el que digui el dispositiu (l'hora de les
// accions fetes sense connexió, per exemple) aquí no compta.
//
// Per afegir-ne un: una línia a DE_TEMPORADA, els dibuixos (logos/temporada.py), una entrada a MENJARS (public/js/menjar.js) i
// el nom a NOMS (aquí, a public/fora-linia.js i a public/sw.js).
import { db } from "./auth";
import { POMODORO_FOOD, POPCORN_FOOD } from "./pomodoro";

// des i fins: "mm-dd", tots dos dies inclosos; pot passar de l'any (del 31 de desembre a l'1 de gener)
export type Dies = { des: string; fins: string };
export type Temporada = { id: number; nom: string; dies: Dies[]; plats: string[] };

// amb quina temporada comença cada plat (només el primer cop: després, el que digui la base de dades)
const DE_TEMPORADA: Record<string, { nom: string; dies: Dies[] }> = {
  raim: { nom: "cap d'any", dies: [{ des: "12-31", fins: "01-01" }] },
  monster: { nom: "exàmens finals", dies: [{ des: "01-07", fins: "01-25" }, { des: "06-01", fins: "06-25" }] },
};
export const NOMS: Record<string, string> = { natxos: "natxos", [POMODORO_FOOD]: "tomàquet", [POPCORN_FOOD]: "crispetes", raim: "raïm", monster: "monster" };
export const FOODS = ["natxos", POMODORO_FOOD, POPCORN_FOOD, ...Object.keys(DE_TEMPORADA)];
// com se'n parla en un text ("el raïm només hi és", "les crispetes només hi són") i si s'ha amagat. El que no s'ha canviat des del
// panell d'admin és com diu FORMES (o masculí i singular)
export type Forma = { femeni: boolean; plural: boolean };
const FORMES: Record<string, Forma> = { natxos: { femeni: false, plural: true }, [POPCORN_FOOD]: { femeni: true, plural: true } };
// en quina zona de la nevera del rebost va cada plat (nevera.ts): les begudes, a la porta; els congelats, al congelador
export const LLOCS = ["prestatges", "porta", "congelador"] as const;
export type Lloc = (typeof LLOCS)[number];
const LLOC: Record<string, Lloc> = { monster: "porta" };
export const deTemporada = (food: string) => Object.hasOwn(DE_TEMPORADA, food);

db.exec(`
  CREATE TABLE IF NOT EXISTS temporada (
    id  INTEGER PRIMARY KEY AUTOINCREMENT,
    nom TEXT    NOT NULL UNIQUE CHECK (nom <> '')
  );
  CREATE TABLE IF NOT EXISTS temporada_dies (
    temporadaId INTEGER NOT NULL REFERENCES temporada(id) ON DELETE CASCADE,
    des         TEXT    NOT NULL,   -- "mm-dd", cada any
    fins        TEXT    NOT NULL
  );
  -- cada plat de temporada n'ha de tenir una (una temporada amb plats no es pot esborrar)
  CREATE TABLE IF NOT EXISTS temporada_plat (
    food        TEXT    PRIMARY KEY,
    temporadaId INTEGER NOT NULL REFERENCES temporada(id)
  );
  CREATE TABLE IF NOT EXISTS plat (
    food   TEXT    PRIMARY KEY,
    femeni INTEGER NOT NULL,
    plural INTEGER NOT NULL,
    amagat INTEGER NOT NULL DEFAULT 0   -- no es pot començar (els que ja s'han escalfat es queden)
  );
`);
// (lloc: null, el que diu LLOC)
if (!db.query<{ name: string }, []>("SELECT name FROM pragma_table_info('plat')").all().some((c) => c.name === "lloc")) db.exec("ALTER TABLE plat ADD COLUMN lloc TEXT");
const q = {
  totes: db.query<{ id: number; nom: string }, []>("SELECT id, nom FROM temporada ORDER BY id"),
  dies: db.query<Dies, [number]>("SELECT des, fins FROM temporada_dies WHERE temporadaId = ? ORDER BY des"),
  plats: db.query<{ food: string }, [number]>("SELECT food FROM temporada_plat WHERE temporadaId = ? ORDER BY food"),
  dePlat: db.query<{ temporadaId: number }, [string]>("SELECT temporadaId FROM temporada_plat WHERE food = ?"),
  perNom: db.query<{ id: number }, [string]>("SELECT id FROM temporada WHERE nom = ?"),
  crea: db.query<{ id: number }, [string]>("INSERT INTO temporada (nom) VALUES (?) RETURNING id"),
  nom: db.query<null, [string, number]>("UPDATE temporada SET nom = ? WHERE id = ?"),
  treuDies: db.query<null, [number]>("DELETE FROM temporada_dies WHERE temporadaId = ?"),
  posaDies: db.query<null, [number, string, string]>("INSERT INTO temporada_dies (temporadaId, des, fins) VALUES (?, ?, ?)"),
  posaPlat: db.query<null, [string, number]>("INSERT INTO temporada_plat (food, temporadaId) VALUES (?1, ?2) ON CONFLICT (food) DO UPDATE SET temporadaId = ?2"),
  esborra: db.query<null, [number]>("DELETE FROM temporada WHERE id = ?"),
  formes: db.query<{ food: string; femeni: number; plural: number; amagat: number; lloc: Lloc | null }, []>("SELECT food, femeni, plural, amagat, lloc FROM plat"),
  posaForma: db.query<null, [string, number, number, number, string]>("INSERT INTO plat (food, femeni, plural, amagat, lloc) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (food) DO UPDATE SET femeni = ?2, plural = ?3, amagat = ?4, lloc = ?5"),
};
db.transaction(() => {
  for (const [food, { nom, dies }] of Object.entries(DE_TEMPORADA)) {
    if (q.dePlat.get(food)) continue;
    let id = q.perNom.get(nom)?.id;
    if (id === undefined) { id = q.crea.get(nom)!.id; for (const d of dies) q.posaDies.run(id, d.des, d.fins); }
    q.posaPlat.run(food, id);
  }
})();

// es miren sovint i no canvien gairebé mai: a la memòria, fins que se'n desa una
let desades: Temporada[] | null = null;
export const temporades = () => desades ??= q.totes.all().map((t) => ({ ...t, dies: q.dies.all(t.id), plats: q.plats.all(t.id).map((p) => p.food).filter(deTemporada) }));
export const temporadaDe = (food: string) => temporades().find((t) => t.plats.includes(food)) ?? null;

type Plat = Forma & { amagat: boolean; temporada: boolean; lloc: Lloc };
let platsDesats: Record<string, Plat> | null = null;
export function plats(): Record<string, Plat> {
  if (platsDesats) return platsDesats;
  const files = new Map(q.formes.all().map((f) => [f.food, f]));
  return platsDesats = Object.fromEntries(FOODS.map((food) => {
    const f = files.get(food), d = FORMES[food] ?? { femeni: false, plural: false };
    return [food, { femeni: f ? !!f.femeni : d.femeni, plural: f ? !!f.plural : d.plural, amagat: !!f?.amagat && deTemporada(food), temporada: deTemporada(food), lloc: f?.lloc ?? LLOC[food] ?? "prestatges" }];
  }));
}

// ---- el panell d'admin: retornen el que falla, si falla alguna cosa ----
const MAX_PERIODES = 10;
const diaValid = (v: unknown): v is string => {
  const m = typeof v === "string" ? /^(\d\d)-(\d\d)$/.exec(v) : null;
  // (el 29 de febrer val: els anys que no hi és, no hi és)
  return !!m && Number(m[1]) >= 1 && Number(m[1]) <= 12 && Number(m[2]) >= 1 && Number(m[2]) <= [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][Number(m[1]) - 1]!;
};
// id null: una de nova
export function desaTemporada(id: number | null, body: Record<string, unknown>): string | null {
  const nom = typeof body.nom === "string" ? body.nom.trim().replace(/\s+/g, " ") : "";
  if (!nom || nom.length > 50) return "La temporada ha de tenir un nom (com a molt, de 50 caràcters)";
  const { dies } = body;
  if (!Array.isArray(dies) || !dies.length || dies.length > MAX_PERIODES || !dies.every((d) => d && diaValid(d.des) && diaValid(d.fins))) return "Cada període ha de tenir el dia d'inici i el de final";
  if (id !== null && !temporades().some((t) => t.id === id)) return "Aquesta temporada no existeix";
  const altra = q.perNom.get(nom);
  if (altra && altra.id !== id) return "Ja n'hi ha una amb aquest nom";
  db.transaction(() => {
    if (id === null) id = q.crea.get(nom)!.id; else q.nom.run(nom, id);
    q.treuDies.run(id);
    for (const d of dies as Dies[]) q.posaDies.run(id, d.des, d.fins);
  })();
  desades = null;
  return null;
}
export function esborraTemporada(id: number): string | null {
  const t = temporades().find((x) => x.id === id);
  if (!t) return "Aquesta temporada no existeix";
  if (q.plats.all(id).length) return "Encara té plats: abans posa'ls a una altra temporada";
  q.esborra.run(id);
  desades = null;
  return null;
}
export function posaTemporada(food: unknown, id: unknown): string | null {
  if (typeof food !== "string" || !deTemporada(food)) return "Aquest plat no és de temporada";
  if (typeof id !== "number" || !temporades().some((t) => t.id === id)) return "Aquesta temporada no existeix";
  q.posaPlat.run(food, id);
  desades = null;
  return null;
}

// amagar-ne: només els de temporada. Els de sempre hi han de ser, un per a cada manera de comptar (vegeu platSubstitut)
export function desaPlat(food: unknown, { femeni, plural, amagat, lloc = plats()[String(food)]?.lloc }: Record<string, unknown>): string | null {
  if (typeof food !== "string" || !FOODS.includes(food)) return "Aquest plat no existeix";
  if (![femeni, plural, amagat].every((v) => typeof v === "boolean")) return "Falta com és el plat";
  if (!LLOCS.includes(lloc as Lloc)) return "Aquest lloc de la nevera no existeix";
  if (amagat && !deTemporada(food)) return "Els plats de sempre no es poden amagar";
  q.posaForma.run(food, +(femeni as boolean), +(plural as boolean), +(amagat as boolean), lloc as Lloc);
  platsDesats = null;
  return null;
}

// només per provar-los fora de temporada (bun run dev): plats que hi són sempre, separats per comes
const SEMPRE = (process.env.TEMPORADA_PROVA ?? "").split(",");

const rellotge = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", month: "2-digit", day: "2-digit" });
const diaDe = (ms: number) => rellotge.format(ms);   // "mm-dd"
const dins = (dia: string, { des, fins }: Dies) => des <= fins ? dia >= des && dia <= fins : dia >= des || dia <= fins;

export function disponible(food: string, ara: number): boolean {
  if (!deTemporada(food)) return FOODS.includes(food);
  if (plats()[food]!.amagat) return false;
  return SEMPRE.includes(food) || !!temporadaDe(food)?.dies.some((d) => dins(diaDe(ara), d));
}

// els de temporada que hi ha ara, quants ms falten per a la mitjanit de Barcelona (quan la llista pot canviar) i de quina
// temporada és cadascun; i de tots els plats, com se'n parla i a quina zona de la nevera van. amagats: els que no pot començar ningú
export function temporada(ara: number): { plats: string[]; queden: number; noms: Record<string, string>; formes: Record<string, Forma>; llocs: Record<string, Lloc>; amagats: string[] } {
  const HORA = 3_600_000, avui = diaDe(ara), seus = Object.keys(DE_TEMPORADA);
  let t = Math.floor(ara / HORA) * HORA + HORA;
  while (diaDe(t) === avui) t += HORA;
  return { plats: seus.filter((f) => disponible(f, ara)), queden: t - ara, noms: Object.fromEntries(seus.map((f) => [f, temporadaDe(f)?.nom ?? ""])),
    formes: Object.fromEntries(Object.entries(plats()).map(([f, { femeni, plural }]) => [f, { femeni, plural }])), llocs: Object.fromEntries(Object.entries(plats()).map(([f, { lloc }]) => [f, lloc])), amagats: seus.filter((f) => plats()[f]!.amagat) };
}

// el plat de sempre que compta igual: el que es desa quan un de temporada arriba (sense connexió) fora de temporada
export const platSubstitut = (body: Record<string, unknown>) =>
  body.pomodoro !== undefined ? POMODORO_FOOD : body.minutes !== undefined ? POPCORN_FOOD : "natxos";
