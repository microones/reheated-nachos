// El que es pot canviar des del panell d'admin sense tocar el codi: els límits, els interruptors, qui es pot registrar, l'avís
// per a tothom i les invitacions. Es desa a la base de dades; el que no s'ha canviat mai val el de sempre (`def`).
import { createHash, randomBytes } from "node:crypto";
import { db } from "./auth";

export const LIMITS = {
  correusDia: { nom: "correus al dia, en total", def: 400, max: 500 },      // (Gmail en deixa enviar uns 500)
  correusAdreca: { nom: "correus al dia a una mateixa adreça", def: 3, max: 50 },
  correusIp: { nom: "peticions de correu al dia per IP", def: 10, max: 1000 },
  amistats: { nom: "sol·licituds d'amistat al dia per persona", def: 30, max: 1000 },
  apiMinut: { nom: "peticions de l'API per minut i persona", def: 120, max: 10_000 },
  claus: { nom: "claus de l'API per persona", def: 10, max: 100 },
} as const;
export const INTERRUPTORS = {
  demo: { nom: "compte demo", def: true },
  api: { nom: "API", def: true },
  dibuixets: { nom: "dibuixets", def: true },
  cerca: { nom: "trobar gent pel nom", def: true },
  copies: { nom: "còpia de seguretat cada dia", def: false },
  manteniment: { nom: "manteniment", def: false },
} as const;
export const REGISTRE = ["obert", "invitacio", "tancat"] as const;
export type Limit = keyof typeof LIMITS;
export type Interruptor = keyof typeof INTERRUPTORS;
export type Avis = { id: string; text: string; fins: number; admins: boolean };

db.exec(`
  CREATE TABLE IF NOT EXISTS ajust (clau TEXT PRIMARY KEY, valor TEXT NOT NULL);   -- valor: JSON
  CREATE TABLE IF NOT EXISTS invitacio (
    hash      TEXT    PRIMARY KEY,        -- sha256 del codi de l'enllaç; cadascuna serveix un cop
    createdAt INTEGER NOT NULL,
    expiresAt INTEGER NOT NULL
  );
`);
const q = {
  tots: db.query<{ clau: string; valor: string }, []>("SELECT clau, valor FROM ajust"),
  posa: db.query<null, [string, string]>("INSERT INTO ajust (clau, valor) VALUES (?1, ?2) ON CONFLICT (clau) DO UPDATE SET valor = ?2"),
  treu: db.query<null, [string]>("DELETE FROM ajust WHERE clau = ?"),
  convida: db.query<null, [string, number, number]>("INSERT INTO invitacio (hash, createdAt, expiresAt) VALUES (?, ?, ?)"),
  val: db.query<{ hash: string }, [string, number]>("SELECT hash FROM invitacio WHERE hash = ? AND expiresAt > ?"),
  gasta: db.query<null, [string, number]>("DELETE FROM invitacio WHERE hash = ? OR expiresAt <= ?"),
  llista: db.query<{ at: number; until: number }, [number]>("SELECT createdAt AS at, expiresAt AS until FROM invitacio WHERE expiresAt > ?"),
  pendents: db.query<{ n: number }, [number]>("SELECT COUNT(*) AS n FROM invitacio WHERE expiresAt > ?"),
};
// (es miren a cada petició: a la memòria)
const desats = new Map<string, unknown>(q.tots.all().map((a) => [a.clau, JSON.parse(a.valor)]));
function posa(clau: string, valor: unknown) {
  if (valor === undefined) { desats.delete(clau); q.treu.run(clau); } else { desats.set(clau, valor); q.posa.run(clau, JSON.stringify(valor)); }
}

export const limit = (k: Limit) => (desats.get("limit " + k) as number | undefined) ?? LIMITS[k].def;
export const actiu = (k: Interruptor) => (desats.get("actiu " + k) as boolean | undefined) ?? INTERRUPTORS[k].def;
export const registre = () => (desats.get("registre") as (typeof REGISTRE)[number] | undefined) ?? "obert";

// ---- el panell: retornen el que falla, si falla alguna cosa ----
export function posaLimit(k: unknown, v: unknown): string | null {
  if (typeof k !== "string" || !Object.hasOwn(LIMITS, k)) return "Aquest límit no existeix";
  const { max, def } = LIMITS[k as Limit];
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > max) return `Ha de ser un número de l'1 al ${max}`;
  posa("limit " + k, v === def ? undefined : v);
  return null;
}
export function posaInterruptor(k: unknown, v: unknown): string | null {
  if (typeof k !== "string" || !Object.hasOwn(INTERRUPTORS, k) || typeof v !== "boolean") return "Aquest interruptor no existeix";
  posa("actiu " + k, v === INTERRUPTORS[k as Interruptor].def ? undefined : v);
  return null;
}
export function posaRegistre(v: unknown): string | null {
  if (!REGISTRE.includes(v as "obert")) return "No és vàlid";
  posa("registre", v === "obert" ? undefined : v);
  return null;
}

// una línia a dalt de l'app, fins a una hora (o fins que cadascú la tanca)
export function avisPer(admin: boolean, ara = Date.now()): Avis | null {
  const a = desats.get("avis") as Avis | undefined;
  return a && a.fins > ara && (admin || !a.admins) ? a : null;
}
export function posaAvis(body: Record<string, unknown>, ara = Date.now()): string | null {
  const text = typeof body.text === "string" ? body.text.trim().replace(/\s+/g, " ") : "";
  if (!text || text.length > 200) return "L'avís ha de tenir text (com a molt, 200 caràcters)";
  if (typeof body.fins !== "number" || !Number.isSafeInteger(body.fins) || body.fins <= ara || body.fins > ara + 366 * 86_400_000) return "Ha d'acabar més endavant, d'aquí a un any com a molt";
  posa("avis", { id: ara.toString(36), text, fins: body.fins, admins: body.admins === true });
  return null;
}
export const treuAvis = () => posa("avis", undefined);

// ---- invitacions: un enllaç per registrar-se quan només s'hi pot amb invitació ----
const INVITACIO_MS = 7 * 86_400_000;
const hashDe = (codi: string) => createHash("sha256").update("invitacio:" + codi).digest("hex");
export function novaInvitacio(ara = Date.now()): string {
  const codi = randomBytes(18).toString("base64url");
  q.convida.run(hashDe(codi), ara, ara + INVITACIO_MS);
  return codi;
}
export const invitacioVal = (codi: string | null, ara = Date.now()) => !!codi && !!q.val.get(hashDe(codi), ara);
export const gastaInvitacio = (codi: string, ara = Date.now()) => { q.gasta.run(hashDe(codi), ara); };
export const invitacions = (ara = Date.now()) => q.llista.all(ara);
export const invitacionsPendents = (ara = Date.now()) => q.pendents.get(ara)!.n;
