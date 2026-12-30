// La nevera del rebost: una vitrina on cadascú posa els plats desbloquejats que vol ensenyar. Els altres són al calaix.
// Hi ha tres zones, i cada plat va a una de sola (`lloc` a menjars.ts; es canvia des del panell d'admin). A la base de dades
// es desa sencera, en JSON: { prestatges: [...], porta: [...], congelador: [...] }, amb un plat o null a cada lloc.
import { db } from "./auth";
import { FOODS, LLOCS, plats, type Lloc } from "./menjars";

export const QUANTS = 6;   // llocs a cada zona (com a public/js/rebost.js)
export type Nevera = Record<Lloc, (string | null)[]>;

db.exec(`CREATE TABLE IF NOT EXISTS nevera (
  userId TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  llocs  TEXT NOT NULL
)`);
const q = {
  de: db.query<{ llocs: string }, [string]>("SELECT llocs FROM nevera WHERE userId = ?"),
  desa: db.query<null, [string, string]>("INSERT INTO nevera (userId, llocs) VALUES (?1, ?2) ON CONFLICT (userId) DO UPDATE SET llocs = ?2"),
};
const buida = () => Object.fromEntries(LLOCS.map((z) => [z, Array(QUANTS).fill(null)])) as Nevera;

// `rebost`: els plats que té desbloquejats. Mentre no la toca, és buida: tots són al calaix
export function neveraDe(userId: string, rebost: Record<string, number>): Nevera {
  const desada = q.de.get(userId), n = buida(), info = plats();
  if (!desada) return n;
  // (si des del panell s'ha canviat on va un plat, torna al calaix)
  const d = JSON.parse(desada.llocs) as Partial<Nevera>;
  for (const z of LLOCS) n[z] = n[z].map((_, i) => { const f = d[z]?.[i]; return f && f in rebost && info[f]?.lloc === z ? f : null; });
  return n;
}

// retorna el que falla, si falla alguna cosa
export function desaNevera(userId: string, body: Record<string, unknown>, rebost: Record<string, number>): string | null {
  const info = plats(), vistos = new Set<string>(), n = buida();
  for (const z of LLOCS) {
    const l = body[z];
    if (!Array.isArray(l) || l.length !== QUANTS) return "La nevera no és vàlida";
    for (const [i, f] of l.entries()) {
      if (f === null) continue;
      if (typeof f !== "string" || !FOODS.includes(f) || !Object.hasOwn(rebost, f)) return "Aquest plat no és al rebost";
      if (info[f]!.lloc !== z) return "Aquest plat no va aquí";
      if (vistos.has(f)) return "Aquest plat ja és a la nevera";
      vistos.add(f);
      n[z][i] = f;
    }
  }
  q.desa.run(userId, JSON.stringify(n));
  return null;
}
