// Les còpies de seguretat de la base de dades: a mà des del panell d'admin o, si s'activa, una cada dia. Són a copies/, al
// costat de la base de dades, i cadascuna és una base de dades sencera (per recuperar-la: s'atura el servidor, es posa al
// lloc de l'altra, sense els fitxers -wal i -shm, i es torna a engegar).
// També hi ha les dades dels comptes que després s'han eliminat: per això cap no dura més de MAX_DIES. El contingut dels
// correus no hi és mai (si hi fos, duraria més dels 30 dies: correu.ts).
import { chmodSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync } from "node:fs";
import { Database } from "bun:sqlite";
import { basename, dirname, join } from "node:path";
import { actiu } from "./ajustos";
import { db } from "./auth";

const MAX_DIES = 30, MAX_COPIES = 10, DIA = 86_400_000;
const enMemoria = !db.filename || db.filename === ":memory:";
const LLOC = enMemoria ? "" : join(dirname(db.filename), "copies");
// (el nom de la base de dades al davant: si n'hi ha més d'una a la carpeta, cadascuna té les seves)
const PREFIX = enMemoria ? "" : basename(db.filename).replace(/\.db$/, "") + "-";
const NOM = /^\d{4}-\d\d-\d\d-\d{6}\.db$/;

export type Copia = { nom: string; at: number; mida: number };
export function copies(): Copia[] {
  if (enMemoria) return [];
  try {
    return readdirSync(LLOC).filter((f) => f.startsWith(PREFIX) && NOM.test(f.slice(PREFIX.length)))
      .map((nom) => { const s = statSync(join(LLOC, nom)); return { nom, at: s.mtimeMs, mida: s.size }; }).sort((a, b) => b.at - a.at);
  } catch { return []; }
}
export const fitxerCopia = (nom: unknown) => { const c = copies().find((x) => x.nom === nom); return c ? Bun.file(join(LLOC, c.nom)) : null; };
function poda(ara = Date.now()) {
  copies().forEach((c, i) => { if (i >= MAX_COPIES || ara - c.at > MAX_DIES * DIA) unlinkSync(join(LLOC, c.nom)); });
}
export function fesCopia(ara = Date.now()): Copia {
  if (enMemoria) throw new Error("La base de dades és a la memòria: no se'n pot fer cap còpia");
  mkdirSync(LLOC, { recursive: true, mode: 0o700 });
  const nom = PREFIX + new Date(ara).toISOString().slice(0, 19).replace("T", "-").replaceAll(":", "") + ".db";
  // (a mig fer té un altre nom: el que hi ha a la llista sempre és sencer)
  const mig = join(LLOC, nom + ".mig");
  db.query("VACUUM INTO ?").run(mig);
  chmodSync(mig, 0o600);
  const c = new Database(mig);
  try { c.exec("PRAGMA journal_mode = DELETE; UPDATE mail_log SET html = NULL, text = NULL; VACUUM;"); } catch (e) { c.close(); unlinkSync(mig); throw e; }
  c.close();
  renameSync(mig, join(LLOC, nom));
  poda(ara);
  return copies().find((c) => c.nom === nom)!;
}
export const mida = () => (enMemoria ? 0 : ["", "-wal"].reduce((s, x) => { try { return s + statSync(db.filename + x).size; } catch { return s; } }, 0));
// null si tot és correcte
export function comprova(): string | null {
  const mal = db.query<{ quick_check: string }, []>("PRAGMA quick_check").all().map((r) => r.quick_check).filter((r) => r !== "ok");
  const orfes = db.query("PRAGMA foreign_key_check").all().length;
  return [...mal.slice(0, 5), ...(orfes ? [`${orfes} files que apunten a una altra que no hi és`] : [])].join("; ") || null;
}

// un cop cada hora: la còpia del dia, si toca, i treure les massa velles
if (!enMemoria) setInterval(() => {
  try {
    if (actiu("copies") && Date.now() - (copies()[0]?.at ?? 0) > DIA - 1_800_000) fesCopia(); else poda();
  } catch (e) { console.error("còpies:", e); }
}, 3_600_000).unref();
